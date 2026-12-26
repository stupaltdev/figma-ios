/**
 * Page-side entry point, injected by the app at document start in the main frame.
 *
 * On editor pages it intercepts touch and Pencil input before the page sees it, runs it through
 * the gesture engine and re-sends it as mouse, wheel and keyboard input. Everywhere else (file
 * browser, sign-in) it stays out of the way so normal touch scrolling and tapping work.
 */
import { DomDispatcher, installPagePatches, type DispatchConfig, type Modifiers } from './dispatcher';
import { GestureEngine } from './engine';
import { KeyboardControl, describeElement, focusState, textEntryOf, type FocusState, type KeyboardPolicy } from './keyboard';
import { hideTouchSupport, isFigmaPage } from './platform';
import type { Action, CommandName, EngineConfig, InputSample, PointerKind, SamplePhase } from './types';

export interface BridgeConfig {
  enabled: boolean;
  diagnostics: boolean;
  /** Pretend there's no touch screen (navigator.maxTouchPoints = 0) so the page takes its Mac code paths. */
  hideTouchSupport: boolean;
  /** Let WebKit handle touches that start on text fields, so the keyboard comes up normally. */
  passthroughTextEntry: boolean;
  /** When the on-screen keyboard comes up for inputs the page focuses itself (see keyboard.ts). */
  keyboard: KeyboardPolicy;
  /** Pages (by path) where input is translated. */
  editorPathPattern: string;
  engine: Partial<EngineConfig>;
  dispatch: Partial<DispatchConfig>;
}

export interface FigPadApi {
  version: string;
  setConfig(config: Partial<BridgeConfig>): void;
  setModifiers(modifiers: Partial<Modifiers>): void;
  command(name: CommandName): void;
  startTrace(): void;
  stopTrace(): number;
  feed(samples: InputSample[]): void;
  state(): { active: boolean; config: BridgeConfig };
  /** Bring up the keyboard for the focused text input. False if none is focused. */
  showKeyboard(): boolean;
  /** Put the keyboard away, keeping focus. False if no text input is focused. */
  hideKeyboard(): boolean;
}

interface MessageHandler {
  postMessage(message: unknown): void;
}

declare global {
  interface Window {
    __figpad?: FigPadApi;
    __figpadConfig?: Partial<BridgeConfig>;
    __figpadMessages?: unknown[];
    webkit?: { messageHandlers?: Record<string, MessageHandler | undefined> };
  }
}

const VERSION = '0.1.0';
/** Trusted mouse events this soon after touch or Pencil input are WebKit's compatibility events: drop them. */
const COMPAT_WINDOW_MS = 120;
const STATS_INTERVAL_MS = 500;

const defaultConfig: BridgeConfig = {
  enabled: true,
  diagnostics: true,
  hideTouchSupport: true,
  passthroughTextEntry: true,
  keyboard: 'auto',
  editorPathPattern: '^/(design|file|board|slides|make|buzz|site)/',
  engine: {},
  dispatch: {},
};


const STYLE = `
html:not(.figpad-active) { touch-action: manipulation; }
html.figpad-active, html.figpad-active body {
  touch-action: none !important;
  -webkit-touch-callout: none !important;
  overscroll-behavior: none !important;
}
html.figpad-active canvas { -webkit-user-select: none !important; user-select: none !important; }
html.figpad-active * { -webkit-tap-highlight-color: transparent !important; }
`;

function mergeConfig(base: BridgeConfig, patch: Partial<BridgeConfig> | undefined): BridgeConfig {
  if (!patch) return base;
  return {
    ...base,
    ...patch,
    engine: { ...base.engine, ...patch.engine },
    dispatch: { ...base.dispatch, ...patch.dispatch },
  };
}

function isTextEntry(target: EventTarget | null): boolean {
  return textEntryOf(target) !== null;
}

function eventTime(e: Event): number {
  const now = performance.now();
  const t = e.timeStamp;
  return Number.isFinite(t) && t > 0 && Math.abs(now - t) < 10_000 ? t : now;
}

function describe(a: Action): string {
  switch (a.type) {
    case 'command':
      return `command ${a.name}`;
    case 'contextMenu':
      return `right-click (${a.source}) at ${Math.round(a.x)},${Math.round(a.y)}`;
    case 'modifier':
      return `shift ${a.down ? 'down' : 'up'} (resting finger)`;
    default:
      return a.type;
  }
}

function start(): void {
  if (window.__figpad) return;

  let config = mergeConfig(defaultConfig, window.__figpadConfig);
  const post = (message: Record<string, unknown>): void => {
    const handler = window.webkit?.messageHandlers?.figpad;
    if (handler) {
      try {
        handler.postMessage(message);
      } catch {
        // The app went away; nothing to do.
      }
      return;
    }
    // Outside the app (tests, desktop browsers): keep messages for inspection.
    const log = (window.__figpadMessages ??= []);
    log.push(message);
    if (log.length > 500) log.splice(0, log.length - 500);
  };
  const logError = (where: string, err: unknown): void => {
    post({ type: 'log', level: 'error', message: `${where}: ${err instanceof Error ? err.message : String(err)}` });
  };

  // Only Figma's own pages: sign-in pages from other sites keep their touch support.
  if (config.hideTouchSupport && isFigmaPage(location)) hideTouchSupport();

  const engine = new GestureEngine(config.engine);
  // x/y are CSS px; vw (the page's width in CSS px) lets the app convert them to points.
  const dispatcher = new DomDispatcher(config.dispatch, (name, x, y) => post({ type: 'command', name, x, y, vw: innerWidth }));
  installPagePatches(dispatcher);
  const keyboard = new KeyboardControl(() => config.keyboard);

  // MARK: Diagnostics

  const stats = {
    samples: 0,
    hover: 0,
    moves: 0,
    coalesced: 0,
    actions: 0,
    maxHandlerMs: 0,
    lastWidth: 0,
    lastHeight: 0,
    lastPressure: 0,
    lastKind: '',
  };
  let statsTimer = 0;
  const flushStats = (): void => {
    if (stats.samples === 0 && stats.actions === 0) return;
    post({ type: 'stats', ...stats, intervalMs: STATS_INTERVAL_MS });
    stats.samples = 0;
    stats.hover = 0;
    stats.moves = 0;
    stats.coalesced = 0;
    stats.actions = 0;
    stats.maxHandlerMs = 0;
  };
  const updateStatsTimer = (): void => {
    const want = config.diagnostics && active;
    if (want && !statsTimer) statsTimer = window.setInterval(flushStats, STATS_INTERVAL_MS);
    if (!want && statsTimer) {
      window.clearInterval(statsTimer);
      statsTimer = 0;
    }
  };

  let tracing = false;
  let trace: InputSample[] = [];

  // MARK: Engine plumbing

  // A double tap may start text editing. What the focused input looked like before its second
  // press is compared with how it looks once the page has handled the tap.
  let beforeDoubleTap: FocusState | null = null;
  const checkTextEditing = (before: FocusState, x: number, y: number): void => {
    const after = focusState(x, y);
    if (!after.el) return;
    const sign = keyboard.afterDoubleClick(before, after);
    if (sign) {
      post({ type: 'log', message: `Double tap started text editing (${sign}): keyboard allowed` });
      // The app checks the keyboard came up, and brings it up itself if WebKit didn't.
      post({ type: 'keyboardWanted' });
      postKeyboardState();
    } else if (config.diagnostics && config.keyboard === 'auto') {
      post({ type: 'log', message: `Double tap: no sign of text editing in ${describeElement(after.el)}; keyboard stays down` });
    }
  };

  const run = (actions: Action[]): void => {
    for (const a of actions) {
      stats.actions++;
      if (a.type === 'press' && a.button === 0 && a.clickCount >= 2) beforeDoubleTap = focusState(a.x, a.y);
      try {
        dispatcher.apply(a);
      } catch (err) {
        logError(a.type, err);
      }
      if (a.type === 'release' && a.button === 0 && a.clickCount >= 2 && beforeDoubleTap) {
        const before = beforeDoubleTap;
        beforeDoubleTap = null;
        const { x, y } = a;
        // Editors update their DOM in their next frame or two.
        requestAnimationFrame(() => requestAnimationFrame(() => checkTextEditing(before, x, y)));
      }
      if (a.type === 'feedback') {
        post({ type: 'feedback', kind: a.kind, x: a.x, y: a.y, vw: innerWidth, source: a.source, duration: a.duration });
      } else if (config.diagnostics && (a.type === 'contextMenu' || a.type === 'command' || a.type === 'modifier')) {
        post({ type: 'log', message: describe(a) });
      }
    }
  };

  let timer = 0;
  let frame = 0;
  const schedule = (): void => {
    if (timer) window.clearTimeout(timer);
    if (frame) window.cancelAnimationFrame(frame);
    timer = 0;
    frame = 0;
    const deadline = engine.nextDeadline();
    if (deadline === null) return;
    const fire = (): void => {
      timer = 0;
      frame = 0;
      run(engine.tick(performance.now()));
      schedule();
    };
    const delay = deadline - performance.now();
    if (delay <= 20) frame = window.requestAnimationFrame(fire);
    else timer = window.setTimeout(fire, delay);
  };

  const feed = (s: InputSample): void => {
    if (tracing) trace.push(s);
    stats.samples++;
    if (s.phase === 'hover') stats.hover++;
    if (s.kind === 'touch' && s.phase === 'down') {
      stats.lastWidth = s.width ?? 0;
      stats.lastHeight = s.height ?? 0;
    }
    if (s.pressure !== undefined && s.phase !== 'hover') stats.lastPressure = s.pressure;
    stats.lastKind = s.kind;
    run(engine.handle(s));
  };

  const resetAll = (): void => {
    run(engine.reset(performance.now()));
    dispatcher.clear();
    schedule();
  };

  // MARK: Where to translate

  let active = false;
  const computeActive = (): boolean => {
    if (!config.enabled) return false;
    if (!isFigmaPage(location)) return false;
    if (location.protocol === 'file:') return true;
    try {
      return new RegExp(config.editorPathPattern).test(location.pathname);
    } catch {
      return false;
    }
  };
  const refreshActive = (): void => {
    const next = computeActive();
    if (next === active) return;
    active = next;
    if (!active) {
      resetAll();
      keyboard.restoreAll();
    }
    document.documentElement?.classList.toggle('figpad-active', active);
    updateStatsTimer();
    post({ type: 'active', active, path: location.pathname, vw: innerWidth });
  };

  // Single-page app navigation doesn't reload the page, so watch the URL.
  for (const method of ['pushState', 'replaceState'] as const) {
    const original = history[method];
    history[method] = function (this: History, ...args: Parameters<History['pushState']>) {
      const result = original.apply(this, args);
      refreshActive();
      return result;
    };
  }
  window.addEventListener('popstate', refreshActive);
  window.addEventListener('hashchange', refreshActive);
  window.setInterval(refreshActive, 1000);

  // MARK: Interception

  const passthrough = new Set<number>();
  let compatUntil = 0;
  let passthroughCompatUntil = 0;

  const onPointer = (e: PointerEvent): void => {
    if (!e.isTrusted || !active) return;
    if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
    if (e.type === 'pointerdown' && config.passthroughTextEntry && isTextEntry(e.target)) passthrough.add(e.pointerId);
    if (passthrough.has(e.pointerId)) {
      if (e.type === 'pointerup' || e.type === 'pointercancel') {
        passthrough.delete(e.pointerId);
        passthroughCompatUntil = performance.now() + 600;
      }
      return;
    }
    e.stopImmediatePropagation();
    if (e.cancelable) e.preventDefault();
    const started = performance.now();
    compatUntil = started + COMPAT_WINDOW_MS;
    const kind: PointerKind = e.pointerType === 'pen' ? 'pen' : 'touch';
    const sample = (src: PointerEvent, phase: SamplePhase): InputSample => ({
      id: e.pointerId,
      kind,
      phase,
      x: src.clientX,
      y: src.clientY,
      t: eventTime(src),
      pressure: src.pressure,
      tiltX: src.tiltX,
      tiltY: src.tiltY,
      width: src.width,
      height: src.height,
    });
    try {
      switch (e.type) {
        case 'pointerdown':
          feed(sample(e, 'down'));
          break;
        case 'pointermove': {
          const phase: SamplePhase = kind === 'pen' && e.buttons === 0 ? 'hover' : 'move';
          const coalesced = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
          stats.moves++;
          if (coalesced.length > 1) {
            stats.coalesced += coalesced.length;
            for (const c of coalesced) feed(sample(c, phase));
          } else {
            stats.coalesced += 1;
            feed(sample(e, phase));
          }
          break;
        }
        case 'pointerup':
          feed(sample(e, 'up'));
          break;
        case 'pointercancel':
          feed(sample(e, 'cancel'));
          break;
      }
    } catch (err) {
      logError(e.type, err);
    }
    schedule();
    const handlerMs = performance.now() - started;
    stats.maxHandlerMs = Math.max(stats.maxHandlerMs, handlerMs);
    if (e.type === 'pointerdown' && config.diagnostics) {
      post({
        type: 'down',
        kind,
        epoch: performance.timeOrigin + started,
        eventEpoch: performance.timeOrigin + eventTime(e),
        handlerMs,
        width: e.width,
        height: e.height,
        pressure: e.pressure,
      });
    }
  };

  // Boundary and capture events for touch/Pencil pointers would confuse the page: hide them.
  const swallowPointer = (e: PointerEvent): void => {
    if (!e.isTrusted || !active) return;
    if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
    if (passthrough.has(e.pointerId)) return;
    e.stopImmediatePropagation();
  };

  const onTouch = (e: TouchEvent): void => {
    if (!e.isTrusted || !active) return;
    if (config.passthroughTextEntry && Array.from(e.changedTouches).every((t) => isTextEntry(t.target))) return;
    e.stopImmediatePropagation();
    // Stops WebKit's scrolling, zooming, text selection, callouts and the mouse events it would synthesize.
    if (e.cancelable) e.preventDefault();
    compatUntil = performance.now() + COMPAT_WINDOW_MS;
  };

  const onGesture = (e: Event): void => {
    if (!e.isTrusted || !active) return;
    e.stopImmediatePropagation();
    if (e.cancelable) e.preventDefault();
  };

  const onCompatMouse = (e: MouseEvent): void => {
    if (!e.isTrusted || !active) return;
    const now = performance.now();
    if (passthrough.size > 0 || now < passthroughCompatUntil) return;
    const pointerType = (e as PointerEvent).pointerType;
    if (pointerType === 'touch' || pointerType === 'pen' || now < compatUntil) {
      e.stopImmediatePropagation();
      if (e.cancelable) e.preventDefault();
    }
  };

  const listen = (types: string[], fn: (e: never) => void, passive: boolean): void => {
    for (const type of types) window.addEventListener(type, fn as EventListener, { capture: true, passive });
  };
  listen(['pointerdown', 'pointermove', 'pointerup', 'pointercancel'], onPointer, false);
  listen(['pointerover', 'pointerout', 'pointerenter', 'pointerleave', 'gotpointercapture', 'lostpointercapture'], swallowPointer, true);
  listen(['touchstart', 'touchmove', 'touchend', 'touchcancel'], onTouch, false);
  listen(['gesturestart', 'gesturechange', 'gestureend'], onGesture, false);
  listen(
    ['mousedown', 'mouseup', 'mousemove', 'mouseover', 'mouseout', 'mouseenter', 'mouseleave', 'click', 'dblclick', 'contextmenu', 'auxclick'],
    onCompatMouse,
    false,
  );
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') resetAll();
  });

  // MARK: Focus and the keyboard

  let keyboardStateQueued = false;
  const postKeyboardState = (): void => {
    // Coalesce blur-then-focus pairs into one message.
    if (keyboardStateQueued) return;
    keyboardStateQueued = true;
    queueMicrotask(() => {
      keyboardStateQueued = false;
      const el = textEntryOf(document.activeElement);
      post({ type: 'keyboardTarget', focused: el !== null, suppressed: el ? keyboard.isSuppressed(el) : false });
    });
  };

  document.addEventListener(
    'focusin',
    (e) => {
      const el = textEntryOf(e.target);
      if (!el) return;
      let note = '';
      if (active && dispatcher.isDispatching()) {
        note = keyboard.focusedBySyntheticInput(el) ? ' (hidden, keyboard kept down)' : ' (during a tap)';
      }
      if (config.diagnostics) post({ type: 'log', message: `Focus: ${describeElement(el)}${note}` });
      postKeyboardState();
    },
    true,
  );
  document.addEventListener(
    'focusout',
    (e) => {
      const el = textEntryOf(e.target);
      if (!el) return;
      keyboard.blurred(el);
      postKeyboardState();
    },
    true,
  );

  // Page errors help tell a broken page from a bridge problem. A few per minute is plenty.
  let errorBudget = 10;
  window.setInterval(() => (errorBudget = 10), 60_000);
  const reportPageError = (message: string): void => {
    if (!config.diagnostics || errorBudget <= 0) return;
    errorBudget--;
    post({ type: 'log', level: 'error', message: `Page error: ${message.slice(0, 300)}` });
  };
  window.addEventListener('error', (e) => {
    const where = e.filename ? ` (${e.filename.split('/').pop()}:${e.lineno})` : '';
    reportPageError(`${e.message}${where}`);
  });
  window.addEventListener('unhandledrejection', (e) => {
    const reason: unknown = e.reason;
    reportPageError(`unhandled rejection: ${reason instanceof Error ? reason.message : String(reason)}`);
  });

  // What the page's own scripts see, for checking the Mac emulation on the device.
  document.addEventListener(
    'DOMContentLoaded',
    () => {
      if (!config.diagnostics || !isFigmaPage(location)) return;
      const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0 || 'TouchEvent' in window;
      const fine = window.matchMedia?.('(pointer: fine)').matches ?? false;
      post({ type: 'log', message: `Page sees ${touch ? 'a touch screen' : 'no touch screen'}, ${fine ? 'a mouse' : 'no mouse'}` });
    },
    { once: true },
  );

  // MARK: Styles

  const installStyle = (): void => {
    const root = document.documentElement;
    if (!root) return;
    const style = document.createElement('style');
    style.id = 'figpad-style';
    style.textContent = STYLE;
    (document.head ?? root).appendChild(style);
    root.classList.toggle('figpad-active', active);
  };
  if (document.documentElement) installStyle();
  else document.addEventListener('DOMContentLoaded', installStyle, { once: true });

  // MARK: API for the app and tests

  window.__figpad = {
    version: VERSION,
    setConfig(patch) {
      config = mergeConfig(config, patch);
      engine.setConfig(config.engine);
      dispatcher.cfg = { ...dispatcher.cfg, ...config.dispatch };
      refreshActive();
      updateStatsTimer();
    },
    setModifiers(modifiers) {
      dispatcher.setNativeModifiers(modifiers);
    },
    command(name) {
      dispatcher.runCommand(name);
    },
    startTrace() {
      trace = [];
      tracing = true;
    },
    stopTrace() {
      tracing = false;
      const count = trace.length;
      post({
        type: 'trace',
        json: JSON.stringify({
          version: 1,
          createdAt: new Date().toISOString(),
          userAgent: navigator.userAgent,
          viewport: { width: innerWidth, height: innerHeight, devicePixelRatio },
          engine: engine.config,
          samples: trace,
        }),
      });
      trace = [];
      return count;
    },
    feed(samples) {
      for (const s of samples) feed(s);
      schedule();
    },
    state() {
      return { active, config };
    },
    showKeyboard() {
      const ok = keyboard.show();
      postKeyboardState();
      return ok;
    },
    hideKeyboard() {
      const ok = keyboard.hide();
      postKeyboardState();
      return ok;
    },
  };

  refreshActive();
  post({ type: 'ready', version: VERSION, url: location.href, active, vw: innerWidth });
}

start();
