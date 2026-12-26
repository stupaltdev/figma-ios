import { centroid, dist, mean } from './geometry';
import {
  defaultEngineConfig,
  type Action,
  type CommandName,
  type EngineConfig,
  type InputSample,
  type PenData,
} from './types';

/**
 * The gesture engine: a pure state machine from timestamped input samples to actions.
 *
 * Rules (see PLAN.md):
 * - The Pencil never waits: its press is sent on contact.
 * - A single finger waits until the gesture is clear (slop, second finger, hold timer or lift),
 *   then replays from where it started.
 * - Double taps never delay the first tap.
 * - While the Pencil is down, new fingers can only act as modifiers (Shift).
 *
 * Time only moves forward through `handle` and `tick`, so recorded traces replay exactly.
 */

interface Track {
  id: number;
  startX: number;
  startY: number;
  startT: number;
  x: number;
  y: number;
  t: number;
  /** nav: part of a finger gesture. modifier: resting finger acting as Shift. ignored: palm or leftover. */
  role: 'nav' | 'modifier' | 'ignored';
}

interface SingleMode {
  kind: 'single';
  id: number;
  state: 'pending' | 'pan' | 'drag' | 'held';
  holdShown: boolean;
  buffer: InputSample[];
  lastX: number;
  lastY: number;
}

interface MultiMode {
  kind: 'multi';
  ids: number[];
  count: number;
  startT: number;
  state: 'pending' | 'panzoom' | 'repeat' | 'done';
  repeatAt: number | null;
  lastCx: number;
  lastCy: number;
  lastDist: number;
  zoomStartDist: number;
  panzoomStartT: number;
}

type Mode = { kind: 'idle' } | SingleMode | MultiMode;

interface PenState {
  id: number;
  startX: number;
  startY: number;
  startT: number;
  x: number;
  y: number;
  moved: boolean;
  hold: 'pending' | 'shown' | 'fired' | 'off';
  clickCount: number;
}

interface TapRecord {
  t: number;
  x: number;
  y: number;
  count: number;
}

interface Momentum {
  vx: number;
  vy: number;
  t: number;
  x: number;
  y: number;
}

const FRAME_MS = 16;
const VELOCITY_WINDOW_MS = 100;
/** A finger that stopped this long before lifting gets no momentum. */
const VELOCITY_STALE_MS = 50;
const MAX_MOMENTUM_SPEED = 6;
const MOMENTUM_STOP_SPEED = 0.02;

function penData(s: InputSample): PenData {
  const d: PenData = {};
  if (s.pressure !== undefined) d.pressure = s.pressure;
  if (s.tiltX !== undefined) d.tiltX = s.tiltX;
  if (s.tiltY !== undefined) d.tiltY = s.tiltY;
  return d;
}

export class GestureEngine {
  private cfg: EngineConfig;
  private readonly tracks = new Map<number, Track>();
  private mode: Mode = { kind: 'idle' };
  private pen: PenState | null = null;
  private lastTap: TapRecord | null = null;
  private lastPenTap: TapRecord | null = null;
  private shiftDown = false;
  private momentum: Momentum | null = null;
  private panActive = false;
  private panX = 0;
  private panY = 0;
  private panOffsetX = 0;
  private panOffsetY = 0;
  private panSamples: { t: number; x: number; y: number }[] = [];
  private zoomActive = false;

  constructor(config: Partial<EngineConfig> = {}) {
    this.cfg = { ...defaultEngineConfig, ...config };
  }

  get config(): Readonly<EngineConfig> {
    return this.cfg;
  }

  setConfig(config: Partial<EngineConfig>): void {
    this.cfg = { ...this.cfg, ...config };
  }

  /** Feed one input sample. Timers due before the sample run first. */
  handle(s: InputSample): Action[] {
    const out: Action[] = [];
    this.runTimers(s.t, out);
    if (s.kind === 'pen') this.handlePen(s, out);
    else this.handleTouch(s, out);
    return out;
  }

  /** Advance the clock: fires hold timers, undo/redo repeats and momentum frames. */
  tick(now: number): Action[] {
    const out: Action[] = [];
    this.runTimers(now, out);
    return out;
  }

  /** When `tick` next needs to run, or null when nothing is pending. */
  nextDeadline(): number | null {
    const deadlines: number[] = [];
    const m = this.mode;
    const feedbackFirst = (delay: number) => this.cfg.holdFeedbackDelay < delay;
    if (m.kind === 'single' && m.state === 'pending') {
      const tr = this.tracks.get(m.id);
      if (tr) {
        if (!m.holdShown && feedbackFirst(this.cfg.holdDelay)) deadlines.push(tr.startT + this.cfg.holdFeedbackDelay);
        deadlines.push(tr.startT + this.cfg.holdDelay);
      }
    }
    if (m.kind === 'multi' && (m.state === 'pending' || m.state === 'repeat') && m.repeatAt !== null && this.repeatCommand(m.count)) {
      deadlines.push(m.repeatAt);
    }
    const p = this.pen;
    if (p) {
      if (p.hold === 'pending' && feedbackFirst(this.cfg.penHoldDelay)) deadlines.push(p.startT + this.cfg.holdFeedbackDelay);
      if (p.hold === 'pending' || p.hold === 'shown') deadlines.push(p.startT + this.cfg.penHoldDelay);
    }
    if (this.momentum) deadlines.push(this.momentum.t + FRAME_MS);
    return deadlines.length ? Math.min(...deadlines) : null;
  }

  /** End everything in progress cleanly (page hidden, bridge turned off). */
  reset(t: number): Action[] {
    const out: Action[] = [];
    const p = this.pen;
    if (p) {
      this.pen = null;
      if (p.hold === 'shown') out.push(this.feedback('holdCancel', p.startX, p.startY, t, 'pen'));
      if (p.hold !== 'fired') out.push({ type: 'release', button: 0, x: p.x, y: p.y, t, clickCount: p.clickCount, source: 'pen' });
    }
    const m = this.mode;
    if (m.kind === 'single') {
      const tr = this.tracks.get(m.id);
      if (m.state === 'pending') this.cancelHoldFeedback(m, t, out);
      if (m.state === 'drag' && tr) out.push({ type: 'release', button: 0, x: tr.x, y: tr.y, t, clickCount: 1, source: 'touch' });
    }
    if (m.kind === 'multi') this.endZoom(m, t, out, false);
    this.endPan(t, out, false);
    this.stopMomentum(t, out);
    this.tracks.clear();
    this.mode = { kind: 'idle' };
    this.syncShift(t, out);
    return out;
  }

  // MARK: Timers

  private runTimers(now: number, out: Action[]): void {
    const m = this.mode;
    if (m.kind === 'single' && m.state === 'pending') {
      const tr = this.tracks.get(m.id);
      if (tr) {
        const fireAt = tr.startT + this.cfg.holdDelay;
        const showAt = tr.startT + this.cfg.holdFeedbackDelay;
        if (!m.holdShown && showAt < fireAt && now >= showAt && now < fireAt) {
          m.holdShown = true;
          out.push(this.feedback('holdStart', tr.startX, tr.startY, now, 'touch', fireAt - now));
        }
        if (now >= fireAt) {
          m.state = 'held';
          out.push(this.feedback('holdFire', tr.startX, tr.startY, now, 'touch'));
          out.push({ type: 'contextMenu', x: tr.startX, y: tr.startY, t: now, source: 'touch' });
        }
      }
    }

    if (m.kind === 'multi' && (m.state === 'pending' || m.state === 'repeat') && m.repeatAt !== null && now >= m.repeatAt) {
      const name = this.repeatCommand(m.count);
      if (name) {
        const c = centroid(this.navTracks());
        out.push({ type: 'command', name, x: c.x, y: c.y, t: now });
        m.state = 'repeat';
        m.repeatAt = now + this.cfg.repeatInterval;
      } else {
        m.repeatAt = null;
      }
    }

    const p = this.pen;
    if (p && (p.hold === 'pending' || p.hold === 'shown')) {
      const fireAt = p.startT + this.cfg.penHoldDelay;
      const showAt = p.startT + this.cfg.holdFeedbackDelay;
      if (p.hold === 'pending' && showAt < fireAt && now >= showAt && now < fireAt) {
        p.hold = 'shown';
        out.push(this.feedback('holdStart', p.startX, p.startY, now, 'pen', fireAt - now));
      }
      if (now >= fireAt) {
        p.hold = 'fired';
        out.push(this.feedback('holdFire', p.startX, p.startY, now, 'pen'));
        // The press already went out on contact, so finish it here as a click
        // (selecting what's under the Pencil, as a real right-click does), then open the menu.
        out.push({ type: 'release', button: 0, x: p.x, y: p.y, t: now, clickCount: p.clickCount, source: 'pen' });
        out.push({ type: 'contextMenu', x: p.x, y: p.y, t: now, source: 'pen' });
      }
    }

    if (this.momentum) this.stepMomentum(now, out);
  }

  private stepMomentum(now: number, out: Action[]): void {
    const mo = this.momentum;
    if (!mo) return;
    const dt = now - mo.t;
    if (dt <= 0) return;
    const tau = this.cfg.momentumTimeConstant;
    const decay = Math.exp(-dt / tau);
    // Distance covered while the velocity decays exponentially over dt.
    const dx = mo.vx * tau * (1 - decay);
    const dy = mo.vy * tau * (1 - decay);
    mo.vx *= decay;
    mo.vy *= decay;
    mo.t = now;
    if (Math.abs(dx) >= 0.01 || Math.abs(dy) >= 0.01) {
      out.push({ type: 'pan', phase: 'momentum', x: mo.x, y: mo.y, dx, dy, t: now });
    }
    if (Math.hypot(mo.vx, mo.vy) < MOMENTUM_STOP_SPEED) {
      out.push({ type: 'pan', phase: 'momentumEnd', x: mo.x, y: mo.y, dx: 0, dy: 0, t: now });
      this.momentum = null;
    }
  }

  private stopMomentum(t: number, out: Action[]): void {
    const mo = this.momentum;
    if (!mo) return;
    this.momentum = null;
    out.push({ type: 'pan', phase: 'momentumEnd', x: mo.x, y: mo.y, dx: 0, dy: 0, t });
  }

  // MARK: Fingers

  private handleTouch(s: InputSample, out: Action[]): void {
    switch (s.phase) {
      case 'down':
        this.touchDown(s, out);
        break;
      case 'move':
        this.touchMove(s, out);
        break;
      case 'up':
        this.touchEnd(s, out, false);
        break;
      case 'cancel':
        this.touchEnd(s, out, true);
        break;
      case 'hover':
        break;
    }
  }

  private touchDown(s: InputSample, out: Action[]): void {
    if (this.tracks.has(s.id)) {
      this.touchMove(s, out);
      return;
    }
    this.stopMomentum(s.t, out);
    const tr: Track = { id: s.id, startX: s.x, startY: s.y, startT: s.t, x: s.x, y: s.y, t: s.t, role: 'nav' };
    this.tracks.set(s.id, tr);

    if (this.isPalm(s)) {
      tr.role = 'ignored';
      return;
    }
    if (this.pen) {
      // The Pencil has priority: a finger landing now can only hold Shift.
      tr.role = this.cfg.restingFingerShift ? 'modifier' : 'ignored';
      this.syncShift(s.t, out);
      return;
    }

    const m = this.mode;
    switch (m.kind) {
      case 'idle':
        this.mode = { kind: 'single', id: s.id, state: 'pending', holdShown: false, buffer: [], lastX: s.x, lastY: s.y };
        return;
      case 'single':
        if (m.state === 'pending') {
          this.cancelHoldFeedback(m, s.t, out);
          this.mode = this.newMulti(s.t, 'pending');
          return;
        }
        if (m.state === 'pan') {
          // A second finger joins a pan: keep panning and allow zooming, without a jump.
          this.mode = this.newMulti(s.t, 'panzoom');
          return;
        }
        tr.role = 'ignored';
        return;
      case 'multi':
        if (m.state === 'pending') {
          m.ids.push(s.id);
          m.count = Math.max(m.count, m.ids.length);
          m.repeatAt = this.repeatCommand(m.count) ? s.t + this.cfg.repeatDelay : null;
          return;
        }
        tr.role = 'ignored';
        return;
    }
  }

  private newMulti(t: number, state: 'pending' | 'panzoom'): MultiMode {
    const navs = this.navTracks();
    const ids = navs.map((n) => n.id);
    const c = centroid(navs);
    const a = navs[0];
    const b = navs[1];
    const d = a && b ? dist(a.x, a.y, b.x, b.y) : 0;
    return {
      kind: 'multi',
      ids,
      count: ids.length,
      startT: Math.min(...navs.map((n) => n.startT)),
      state,
      repeatAt: state === 'pending' && this.repeatCommand(ids.length) ? t + this.cfg.repeatDelay : null,
      lastCx: c.x,
      lastCy: c.y,
      lastDist: d,
      zoomStartDist: d,
      panzoomStartT: t,
    };
  }

  private touchMove(s: InputSample, out: Action[]): void {
    const tr = this.tracks.get(s.id);
    if (!tr) return;
    tr.x = s.x;
    tr.y = s.y;
    tr.t = s.t;
    if (tr.role !== 'nav') return;
    const m = this.mode;
    if (m.kind === 'single' && m.id === s.id) this.singleMove(m, tr, s, out);
    else if (m.kind === 'multi') this.multiMove(m, s.t, out);
  }

  private singleMove(m: SingleMode, tr: Track, s: InputSample, out: Action[]): void {
    switch (m.state) {
      case 'pending': {
        m.buffer.push(s);
        if (dist(tr.startX, tr.startY, s.x, s.y) <= this.cfg.slop) return;
        this.cancelHoldFeedback(m, s.t, out);
        if (this.cfg.touchEdits) {
          m.state = 'drag';
          out.push({ type: 'press', button: 0, x: tr.startX, y: tr.startY, t: s.t, clickCount: 1, source: 'touch' });
          for (const b of m.buffer) out.push({ type: 'drag', x: b.x, y: b.y, t: b.t, source: 'touch' });
        } else {
          m.state = 'pan';
          this.beginPan(tr.startX, tr.startY, s.t, out, tr.startT);
          this.panBy(s.x - tr.startX, s.y - tr.startY, s.x, s.y, s.t, out);
        }
        m.buffer = [];
        m.lastX = s.x;
        m.lastY = s.y;
        return;
      }
      case 'pan': {
        const dx = s.x - m.lastX;
        const dy = s.y - m.lastY;
        m.lastX = s.x;
        m.lastY = s.y;
        this.panBy(dx, dy, s.x, s.y, s.t, out);
        return;
      }
      case 'drag':
        out.push({ type: 'drag', x: s.x, y: s.y, t: s.t, source: 'touch' });
        return;
      case 'held':
        return;
    }
  }

  private multiMove(m: MultiMode, t: number, out: Action[]): void {
    const navs = this.navTracks();
    if (m.state === 'pending') {
      const moved = navs.some((n) => dist(n.startX, n.startY, n.x, n.y) > this.cfg.slop);
      const a = navs[0];
      const b = navs[1];
      if (m.count === 2 && navs.length === 2 && a && b) {
        const d0 = dist(a.startX, a.startY, b.startX, b.startY);
        const d1 = dist(a.x, a.y, b.x, b.y);
        if (!moved && Math.abs(d1 - d0) <= this.cfg.pinchSlop) return;
        // Start panning (and zooming) from where the fingers first landed.
        const c0 = { x: (a.startX + b.startX) / 2, y: (a.startY + b.startY) / 2 };
        const c1 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        m.state = 'panzoom';
        m.repeatAt = null;
        m.panzoomStartT = t;
        m.zoomStartDist = d0;
        m.lastDist = d0;
        this.beginPan(c0.x, c0.y, t, out, Math.max(a.startT, b.startT));
        this.panBy(c1.x - c0.x, c1.y - c0.y, c1.x, c1.y, t, out);
        m.lastCx = c1.x;
        m.lastCy = c1.y;
        this.zoomTo(m, d1, c1.x, c1.y, t, out);
        return;
      }
      if (m.count === 3 && navs.length === 3) {
        const dx = mean(navs.map((n) => n.x - n.startX));
        const dy = mean(navs.map((n) => n.y - n.startY));
        if (dy >= this.cfg.swipeDistance && Math.abs(dx) <= dy * 0.6) {
          const c = centroid(navs);
          out.push({ type: 'command', name: 'editMenu', x: c.x, y: c.y, t });
          m.state = 'done';
          m.repeatAt = null;
          return;
        }
        if (moved && !(dy > 0 && Math.abs(dx) <= dy)) {
          m.state = 'done';
          m.repeatAt = null;
        }
        return;
      }
      if (moved) {
        m.state = 'done';
        m.repeatAt = null;
      }
      return;
    }

    if (m.state === 'panzoom') {
      const a = navs[0];
      const b = navs[1];
      if (!a || !b) return;
      const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const dx = c.x - m.lastCx;
      const dy = c.y - m.lastCy;
      m.lastCx = c.x;
      m.lastCy = c.y;
      if (dx !== 0 || dy !== 0) this.panBy(dx, dy, c.x, c.y, t, out);
      this.zoomTo(m, dist(a.x, a.y, b.x, b.y), c.x, c.y, t, out);
      return;
    }

    if (m.state === 'repeat' && navs.some((n) => dist(n.startX, n.startY, n.x, n.y) > this.cfg.slop * 2)) {
      m.state = 'done';
      m.repeatAt = null;
    }
  }

  private zoomTo(m: MultiMode, d: number, x: number, y: number, t: number, out: Action[]): void {
    if (d <= 0) return;
    if (!this.zoomActive) {
      if (Math.abs(d - m.zoomStartDist) <= this.cfg.pinchSlop || m.zoomStartDist <= 0) return;
      this.zoomActive = true;
      m.lastDist = m.zoomStartDist;
      out.push({ type: 'zoom', phase: 'begin', x, y, scale: 1, t });
    }
    if (d === m.lastDist || m.lastDist <= 0) return;
    out.push({ type: 'zoom', phase: 'change', x, y, scale: d / m.lastDist, t });
    m.lastDist = d;
  }

  private endZoom(m: MultiMode, t: number, out: Action[], allowQuickPinch: boolean): void {
    if (!this.zoomActive) return;
    this.zoomActive = false;
    out.push({ type: 'zoom', phase: 'end', x: m.lastCx, y: m.lastCy, scale: 1, t });
    const total = m.zoomStartDist > 0 ? m.lastDist / m.zoomStartDist : 1;
    if (allowQuickPinch && this.cfg.quickPinch && t - m.panzoomStartT <= this.cfg.quickPinchTime && total <= this.cfg.quickPinchScale) {
      out.push({ type: 'command', name: 'zoomToFit', x: m.lastCx, y: m.lastCy, t });
    }
  }

  private touchEnd(s: InputSample, out: Action[], cancelled: boolean): void {
    const tr = this.tracks.get(s.id);
    if (!tr) return;
    tr.x = s.x;
    tr.y = s.y;
    tr.t = s.t;

    if (tr.role !== 'nav') {
      this.tracks.delete(s.id);
      if (tr.role === 'modifier') this.syncShift(s.t, out);
      return;
    }

    const m = this.mode;
    if (m.kind === 'single' && m.id === s.id) {
      this.tracks.delete(s.id);
      switch (m.state) {
        case 'pending':
          this.cancelHoldFeedback(m, s.t, out);
          if (!cancelled) this.emitTap(tr, s.t, out);
          break;
        case 'pan':
          this.endPan(s.t, out, !cancelled);
          break;
        case 'drag':
          out.push({ type: 'release', button: 0, x: s.x, y: s.y, t: s.t, clickCount: 1, source: 'touch' });
          break;
        case 'held':
          break;
      }
      this.toIdle();
      return;
    }

    if (m.kind === 'multi') {
      this.multiEnd(m, tr, s.t, out, cancelled);
      return;
    }
    this.tracks.delete(s.id);
  }

  private multiEnd(m: MultiMode, tr: Track, t: number, out: Action[], cancelled: boolean): void {
    if (m.state === 'pending') {
      const navs = this.navTracks();
      const moved = navs.some((n) => dist(n.startX, n.startY, n.x, n.y) > this.cfg.slop);
      if (!cancelled && !moved && t - m.startT <= this.cfg.multiTapTime) {
        const c = centroid(navs);
        const name: CommandName = m.count === 2 ? 'undo' : m.count === 3 ? 'redo' : 'toggleUI';
        out.push({ type: 'command', name, x: c.x, y: c.y, t });
      }
      this.tracks.delete(tr.id);
      this.toIdle();
      return;
    }

    if (m.state === 'panzoom') {
      this.tracks.delete(tr.id);
      this.endZoom(m, t, out, !cancelled);
      const rest = this.navTracks();
      const r = rest[0];
      if (rest.length === 1 && r && !cancelled) {
        // One finger left: carry on panning with it.
        this.mode = { kind: 'single', id: r.id, state: 'pan', holdShown: false, buffer: [], lastX: r.x, lastY: r.y };
        return;
      }
      this.endPan(t, out, !cancelled && rest.length === 0);
      this.toIdle();
      return;
    }

    this.tracks.delete(tr.id);
    this.toIdle();
  }

  /** Back to idle. Fingers still down stop taking part (they can't start a new gesture by accident). */
  private toIdle(): void {
    for (const tr of this.tracks.values()) if (tr.role === 'nav') tr.role = 'ignored';
    this.mode = { kind: 'idle' };
  }

  private emitTap(tr: Track, t: number, out: Action[]): void {
    const clickCount = this.nextClickCount(this.lastTap, tr.startX, tr.startY, tr.startT);
    out.push({ type: 'press', button: 0, x: tr.startX, y: tr.startY, t, clickCount, source: 'touch' });
    out.push({ type: 'release', button: 0, x: tr.startX, y: tr.startY, t, clickCount, source: 'touch' });
    this.lastTap = { t, x: tr.startX, y: tr.startY, count: clickCount };
  }

  private cancelHoldFeedback(m: SingleMode, t: number, out: Action[]): void {
    if (!m.holdShown) return;
    m.holdShown = false;
    const tr = this.tracks.get(m.id);
    out.push(this.feedback('holdCancel', tr?.startX ?? 0, tr?.startY ?? 0, t, 'touch'));
  }

  // MARK: Pan

  /** `startT` is when the fingers first landed, so catching up the slop doesn't look like a fast flick. */
  private beginPan(x: number, y: number, t: number, out: Action[], startT = t): void {
    if (this.panActive) return;
    this.panActive = true;
    this.panX = x;
    this.panY = y;
    this.panOffsetX = 0;
    this.panOffsetY = 0;
    this.panSamples = [{ t: Math.min(startT, t), x: 0, y: 0 }];
    out.push({ type: 'pan', phase: 'begin', x, y, dx: 0, dy: 0, t });
  }

  private panBy(dx: number, dy: number, x: number, y: number, t: number, out: Action[]): void {
    if (!this.panActive) this.beginPan(x, y, t, out);
    this.panOffsetX += dx;
    this.panOffsetY += dy;
    this.panX = x;
    this.panY = y;
    this.panSamples.push({ t, x: this.panOffsetX, y: this.panOffsetY });
    while (this.panSamples.length > 2 && t - (this.panSamples[0]?.t ?? t) > VELOCITY_WINDOW_MS) this.panSamples.shift();
    if (dx !== 0 || dy !== 0) out.push({ type: 'pan', phase: 'change', x, y, dx, dy, t });
  }

  private endPan(t: number, out: Action[], allowMomentum: boolean): void {
    if (!this.panActive) return;
    this.panActive = false;
    out.push({ type: 'pan', phase: 'end', x: this.panX, y: this.panY, dx: 0, dy: 0, t });
    if (allowMomentum && this.cfg.momentum) {
      const v = this.panVelocity(t);
      const speed = Math.hypot(v.x, v.y);
      if (speed >= this.cfg.momentumMinSpeed) {
        const k = Math.min(1, MAX_MOMENTUM_SPEED / speed);
        this.momentum = { vx: v.x * k, vy: v.y * k, t, x: this.panX, y: this.panY };
      }
    }
    this.panSamples = [];
  }

  private panVelocity(t: number): { x: number; y: number } {
    const recent = this.panSamples.filter((p) => t - p.t <= VELOCITY_WINDOW_MS);
    const first = recent[0];
    const last = recent[recent.length - 1];
    if (!first || !last || recent.length < 2) return { x: 0, y: 0 };
    if (t - last.t > VELOCITY_STALE_MS) return { x: 0, y: 0 };
    const dt = last.t - first.t;
    if (dt <= 0) return { x: 0, y: 0 };
    return { x: (last.x - first.x) / dt, y: (last.y - first.y) / dt };
  }

  // MARK: Pencil

  private handlePen(s: InputSample, out: Action[]): void {
    switch (s.phase) {
      case 'hover':
        if (!this.pen) out.push({ type: 'hover', x: s.x, y: s.y, t: s.t, source: 'pen' });
        return;
      case 'down':
        this.penDown(s, out);
        return;
      case 'move':
        if (!this.pen) {
          out.push({ type: 'hover', x: s.x, y: s.y, t: s.t, source: 'pen' });
          return;
        }
        this.penMove(this.pen, s, out);
        return;
      case 'up':
        this.penEnd(s, out, false);
        return;
      case 'cancel':
        this.penEnd(s, out, true);
        return;
    }
  }

  private penDown(s: InputSample, out: Action[]): void {
    if (this.pen) this.penEnd(s, out, true);
    this.stopMomentum(s.t, out);
    this.yieldToPen(s.t, out);
    const clickCount = this.nextClickCount(this.lastPenTap, s.x, s.y, s.t);
    this.pen = {
      id: s.id,
      startX: s.x,
      startY: s.y,
      startT: s.t,
      x: s.x,
      y: s.y,
      moved: false,
      hold: this.cfg.penHoldDelay > 0 ? 'pending' : 'off',
      clickCount,
    };
    out.push({ type: 'press', button: 0, x: s.x, y: s.y, t: s.t, clickCount, source: 'pen', ...penData(s) });
  }

  private penMove(p: PenState, s: InputSample, out: Action[]): void {
    p.x = s.x;
    p.y = s.y;
    if (p.hold === 'fired') return;
    if (!p.moved && dist(p.startX, p.startY, s.x, s.y) > this.cfg.penHoldSlop) {
      p.moved = true;
      if (p.hold === 'shown') out.push(this.feedback('holdCancel', p.startX, p.startY, s.t, 'pen'));
      p.hold = 'off';
    }
    out.push({ type: 'drag', x: s.x, y: s.y, t: s.t, source: 'pen', ...penData(s) });
  }

  private penEnd(s: InputSample, out: Action[], cancelled: boolean): void {
    const p = this.pen;
    if (!p) return;
    this.pen = null;
    if (p.hold === 'shown') out.push(this.feedback('holdCancel', p.startX, p.startY, s.t, 'pen'));
    if (p.hold === 'fired') {
      this.lastPenTap = null;
      return;
    }
    out.push({ type: 'release', button: 0, x: s.x, y: s.y, t: s.t, clickCount: p.clickCount, source: 'pen' });
    this.lastPenTap = !cancelled && !p.moved ? { t: s.t, x: p.startX, y: p.startY, count: p.clickCount } : null;
  }

  /** The Pencil touched down: finger gestures in progress stop, a finger waiting to be classified becomes Shift. */
  private yieldToPen(t: number, out: Action[]): void {
    const m = this.mode;
    if (m.kind === 'single') {
      const tr = this.tracks.get(m.id);
      switch (m.state) {
        case 'pending':
          this.cancelHoldFeedback(m, t, out);
          if (tr) tr.role = this.cfg.restingFingerShift ? 'modifier' : 'ignored';
          break;
        case 'pan':
          this.endPan(t, out, false);
          break;
        case 'drag':
          if (tr) out.push({ type: 'release', button: 0, x: tr.x, y: tr.y, t, clickCount: 1, source: 'touch' });
          break;
        case 'held':
          break;
      }
    } else if (m.kind === 'multi' && m.state === 'panzoom') {
      this.endZoom(m, t, out, false);
      this.endPan(t, out, false);
    }
    this.toIdle();
    this.syncShift(t, out);
  }

  // MARK: Helpers

  private navTracks(): Track[] {
    const out: Track[] = [];
    for (const tr of this.tracks.values()) if (tr.role === 'nav') out.push(tr);
    return out;
  }

  private isPalm(s: InputSample): boolean {
    return this.cfg.palmSize > 0 && Math.max(s.width ?? 0, s.height ?? 0) > this.cfg.palmSize;
  }

  private repeatCommand(count: number): CommandName | null {
    if (count === 2) return 'undo';
    if (count === 3) return 'redo';
    return null;
  }

  private nextClickCount(last: TapRecord | null, x: number, y: number, t: number): number {
    if (last && t - last.t <= this.cfg.doubleTapTime && dist(last.x, last.y, x, y) <= this.cfg.doubleTapDistance) {
      return Math.min(last.count + 1, 3);
    }
    return 1;
  }

  private syncShift(t: number, out: Action[]): void {
    let want = false;
    if (this.cfg.restingFingerShift) {
      for (const tr of this.tracks.values()) {
        if (tr.role === 'modifier') {
          want = true;
          break;
        }
      }
    }
    if (want !== this.shiftDown) {
      this.shiftDown = want;
      out.push({ type: 'modifier', key: 'shift', down: want, t });
    }
  }

  private feedback(
    kind: 'holdStart' | 'holdCancel' | 'holdFire',
    x: number,
    y: number,
    t: number,
    source: 'pen' | 'touch',
    duration = 0,
  ): Action {
    return { type: 'feedback', kind, x, y, t, source, duration };
  }
}
