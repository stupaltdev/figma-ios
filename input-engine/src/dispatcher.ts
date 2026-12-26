import { commandShortcuts, modifierKeys, modifierOrder, type KeySpec, type ModifierName } from './keys';
import type { Action, Button, CommandName, PanPhase, PenData, ZoomPhase } from './types';

export interface DispatchConfig {
  /** pointerType of the synthetic pointer events. 'mouse' looks like a Mac; 'pen' passes pressure through. */
  pointerType: 'mouse' | 'pen';
  pointerEvents: boolean;
  mouseEvents: boolean;
  /** How pinch zoom reaches the page: ctrl+wheel (Chrome trackpad style) or Safari gesture events. */
  zoomMode: 'ctrlWheel' | 'gesture';
  /** ctrl+wheel deltaY sent per unit of ln(scale). */
  wheelZoomFactor: number;
  /** Multiplier for pan wheel deltas, in case the page scales them. */
  panScale: number;
  /** Move keyboard focus on press the way a real mousedown does. */
  emulateFocus: boolean;
  /** Send keydown/keyup for held modifiers (resting finger, side bar buttons). */
  modifierKeyEvents: boolean;
  /**
   * Synthetic wheel events have no default action. When the page doesn't handle one, scroll the
   * nearest scrollable element the way a real wheel would, so ordinary scrolling panels still move.
   */
  scrollFallback: boolean;
}

export const defaultDispatchConfig: DispatchConfig = {
  pointerType: 'mouse',
  pointerEvents: true,
  mouseEvents: true,
  zoomMode: 'ctrlWheel',
  wheelZoomFactor: 100,
  panScale: 1,
  emulateFocus: true,
  modifierKeyEvents: true,
  scrollFallback: true,
};

export type Modifiers = Record<ModifierName, boolean>;

/** The synthetic pointer uses the mouse's pointer id. */
export const SYNTHETIC_POINTER_ID = 1;

/** Every event the dispatcher sends, so page patches can tell them from the browser's own. */
const syntheticEvents = new WeakSet<Event>();

export function isSyntheticEvent(e: Event): boolean {
  return syntheticEvents.has(e);
}

const NON_BUBBLING = new Set(['pointerenter', 'pointerleave', 'mouseenter', 'mouseleave']);
const NOT_CANCELABLE = new Set(['pointerenter', 'pointerleave', 'mouseenter', 'mouseleave', 'pointercancel', 'gotpointercapture', 'lostpointercapture']);
const FOCUSABLE =
  'input, textarea, select, button, a[href], [tabindex], [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]';

function buttonBit(button: Button): number {
  return button === 2 ? 2 : 1;
}

/** Ancestors of `a` (inclusive) that do not contain `b`, nearest first. */
function exclusiveAncestors(a: Element, b: Element | null): Element[] {
  const out: Element[] = [];
  for (let el: Element | null = a; el; el = el.parentElement) {
    if (b && el.contains(b)) break;
    out.push(el);
  }
  return out;
}

function commonAncestor(a: Element, b: Element): Element | null {
  if (a === b) return a;
  for (let el: Element | null = a; el; el = el.parentElement) if (el.contains(b)) return el;
  return null;
}

function emulateFocus(target: Element): void {
  const el = target.closest(FOCUSABLE) as HTMLElement | null;
  const active = document.activeElement as HTMLElement | null;
  if (el) {
    if (el !== active && typeof el.focus === 'function') el.focus({ preventScroll: true });
    return;
  }
  if (active && active !== document.body && typeof active.blur === 'function') active.blur();
}

const SCROLLABLE_OVERFLOW = new Set(['auto', 'scroll', 'overlay']);

/** Whether `el` can scroll further by `delta` along `axis`. */
function canScroll(el: Element, axis: 'x' | 'y', delta: number): boolean {
  const isViewport = el === document.scrollingElement;
  if (isViewport) {
    for (const root of [document.documentElement, document.body]) {
      if (!root) continue;
      const style = getComputedStyle(root);
      if ((axis === 'y' ? style.overflowY : style.overflowX) === 'hidden') return false;
    }
  } else {
    const style = getComputedStyle(el);
    if (!SCROLLABLE_OVERFLOW.has(axis === 'y' ? style.overflowY : style.overflowX)) return false;
  }
  const max = axis === 'y' ? el.scrollHeight - el.clientHeight : el.scrollWidth - el.clientWidth;
  if (max <= 0) return false;
  const pos = axis === 'y' ? el.scrollTop : el.scrollLeft;
  return delta > 0 ? pos < max - 0.5 : pos > 0.5;
}

/** Scroll the nearest element under `start` that can still move, each axis on its own, like a wheel. */
function scrollNearest(start: Element, dx: number, dy: number): void {
  const axes: ['x' | 'y', number][] = [
    ['x', dx],
    ['y', dy],
  ];
  for (const [axis, delta] of axes) {
    if (delta === 0) continue;
    for (let el: Element | null = start; el; el = el.parentElement) {
      if (!canScroll(el, axis, delta)) continue;
      const options: ScrollToOptions = axis === 'x' ? { left: delta } : { top: delta };
      try {
        el.scrollBy({ ...options, behavior: 'instant' });
      } catch {
        if (axis === 'x') el.scrollLeft += delta;
        else el.scrollTop += delta;
      }
      break;
    }
  }
}

function keyTarget(): Element {
  const active = document.activeElement;
  if (active && active !== document.documentElement) return active;
  return document.body ?? document.documentElement;
}

/**
 * Turns engine actions into the event sequences a Mac browser would produce for a mouse,
 * trackpad and keyboard: pointer events, compatibility mouse events, click/dblclick,
 * contextmenu, wheel (or Safari gesture events), and keyboard shortcuts.
 */
export class DomDispatcher {
  cfg: DispatchConfig;
  private buttons = 0;
  private hoverTarget: Element | null = null;
  private pressTarget: Element | null = null;
  private capture: Element | null = null;
  /** undefined: no change requested; null: release requested. */
  private pendingCapture: Element | null | undefined = undefined;
  private suppressMouse = false;
  private lastX = 0;
  private lastY = 0;
  private wheelTarget: Element | null = null;
  /** Element the page locked the pointer to (emulated pointer lock), or null. */
  private lock: Element | null = null;
  /** Nesting depth of dispatchEvent calls in progress. */
  private depth = 0;
  private gestureScale = 1;
  private engineShift = false;
  private readonly native: Modifiers = { shift: false, alt: false, meta: false, ctrl: false };
  private readonly sent: Modifiers = { shift: false, alt: false, meta: false, ctrl: false };

  constructor(
    cfg: Partial<DispatchConfig> = {},
    private readonly onCommand: (name: CommandName, x: number, y: number) => void = () => {},
  ) {
    this.cfg = { ...defaultDispatchConfig, ...cfg };
  }

  apply(a: Action): void {
    switch (a.type) {
      case 'hover':
        this.hover(a.x, a.y);
        return;
      case 'press':
        this.press(a.button, a.x, a.y, a.clickCount, a);
        return;
      case 'drag':
        this.drag(a.x, a.y, a);
        return;
      case 'release':
        this.release(a.button, a.x, a.y, a.clickCount);
        return;
      case 'contextMenu':
        this.contextMenu(a.x, a.y);
        return;
      case 'pan':
        this.pan(a.phase, a.x, a.y, a.dx, a.dy);
        return;
      case 'zoom':
        this.zoom(a.phase, a.x, a.y, a.scale);
        return;
      case 'command':
        this.onCommand(a.name, a.x, a.y);
        this.runCommand(a.name);
        return;
      case 'modifier':
        this.engineShift = a.down;
        this.syncModifierKeys();
        return;
      case 'feedback':
        return;
    }
  }

  /** Send a command's keyboard shortcut to the focused element. */
  runCommand(name: CommandName): void {
    const spec = commandShortcuts[name];
    if (spec) this.sendShortcut(spec);
  }

  /** Modifiers held from the native side bar. */
  setNativeModifiers(m: Partial<Modifiers>): void {
    Object.assign(this.native, m);
    this.syncModifierKeys();
  }

  /** Forget capture and gesture state (after a page change or reset). */
  clear(): void {
    this.unlockPointer();
    this.buttons = 0;
    this.capture = null;
    this.pendingCapture = undefined;
    this.pressTarget = null;
    this.suppressMouse = false;
    this.wheelTarget = null;
  }

  // Pointer capture requests from the page (see installPointerCapturePatch).
  isPressActive(): boolean {
    return this.buttons !== 0;
  }
  requestCapture(el: Element): void {
    this.pendingCapture = el;
  }
  requestRelease(el: Element): void {
    if (this.capture === el || this.pendingCapture === el) this.pendingCapture = null;
  }
  hasCapture(el: Element): boolean {
    const current = this.pendingCapture !== undefined ? this.pendingCapture : this.capture;
    return current === el;
  }

  /** True while one of the dispatcher's events is being handled by the page. */
  isDispatching(): boolean {
    return this.depth > 0;
  }

  // Pointer lock requests from the page during synthetic input (see installPagePatches).
  lockPointer(el: Element): void {
    this.lock = el;
    this.notifyPointerLock();
  }
  unlockPointer(): void {
    if (!this.lock) return;
    this.lock = null;
    this.notifyPointerLock();
  }
  lockedElement(): Element | null {
    return this.lock && this.lock.isConnected ? this.lock : null;
  }
  private notifyPointerLock(): void {
    // Browsers announce lock changes asynchronously, after the handler that asked returns.
    queueMicrotask(() => document.dispatchEvent(new Event('pointerlockchange', { bubbles: true })));
  }

  // MARK: Pointer

  private hover(x: number, y: number): void {
    if (this.buttons !== 0) {
      this.drag(x, y, {});
      return;
    }
    const locked = this.lockedElement();
    const target = locked ?? this.hit(x, y);
    if (!locked) this.moveHover(target, x, y);
    this.pointerEvent('pointermove', target, x, y, -1, 0);
    this.mouseEvent('mousemove', target, x, y, 0, 0);
    this.lastX = x;
    this.lastY = y;
  }

  private press(button: Button, x: number, y: number, clickCount: number, pen: PenData): void {
    // A lock the page never released must not swallow the next press.
    this.unlockPointer();
    const target = this.hit(x, y);
    this.moveHover(target, x, y);
    this.buttons |= buttonBit(button);
    this.pressTarget = target;
    const pointerOk = this.pointerEvent('pointerdown', target, x, y, button, clickCount, pen);
    // A cancelled pointerdown suppresses the compatibility mouse events (but not click).
    this.suppressMouse = !pointerOk;
    let focusOk = true;
    if (!this.suppressMouse) focusOk = this.mouseEvent('mousedown', target, x, y, button, clickCount);
    if (focusOk && this.cfg.emulateFocus) emulateFocus(target);
    this.lastX = x;
    this.lastY = y;
  }

  private drag(x: number, y: number, pen: PenData): void {
    if (this.buttons === 0) {
      this.hover(x, y);
      return;
    }
    this.applyPendingCapture();
    const locked = this.lockedElement();
    const target = locked ?? this.capture ?? this.hit(x, y);
    if (!locked && !this.capture) this.moveHover(target, x, y);
    this.pointerEvent('pointermove', target, x, y, -1, 0, pen);
    if (!this.suppressMouse) this.mouseEvent('mousemove', target, x, y, 0, 0);
    this.lastX = x;
    this.lastY = y;
  }

  private release(button: Button, x: number, y: number, clickCount: number): void {
    this.applyPendingCapture();
    const target = this.lockedElement() ?? this.capture ?? this.hit(x, y);
    this.buttons &= ~buttonBit(button);
    this.pointerEvent('pointerup', target, x, y, button, clickCount);
    if (!this.suppressMouse) this.mouseEvent('mouseup', target, x, y, button, clickCount);
    this.releaseCaptureAfterUp(x, y);
    const pressTarget = this.pressTarget;
    if (button === 0 && pressTarget && pressTarget.isConnected) {
      const clickTarget = commonAncestor(pressTarget, target);
      if (clickTarget) {
        this.mouseEvent('click', clickTarget, x, y, 0, clickCount, true);
        if (clickCount === 2) this.mouseEvent('dblclick', clickTarget, x, y, 0, 2, true);
      }
    }
    this.pressTarget = null;
    this.suppressMouse = false;
    this.lastX = x;
    this.lastY = y;
    if (!this.lockedElement()) this.moveHover(this.hit(x, y), x, y);
  }

  private contextMenu(x: number, y: number): void {
    this.unlockPointer();
    const target = this.hit(x, y);
    this.moveHover(target, x, y);
    this.buttons |= 2;
    const pointerOk = this.pointerEvent('pointerdown', target, x, y, 2, 1);
    let focusOk = true;
    if (pointerOk) focusOk = this.mouseEvent('mousedown', target, x, y, 2, 1);
    if (focusOk && this.cfg.emulateFocus) emulateFocus(target);
    this.mouseEvent('contextmenu', target, x, y, 2, 1, true);
    this.buttons &= ~2;
    this.applyPendingCapture();
    const upTarget = this.capture ?? target;
    this.pointerEvent('pointerup', upTarget, x, y, 2, 1);
    if (pointerOk) this.mouseEvent('mouseup', upTarget, x, y, 2, 1);
    this.releaseCaptureAfterUp(x, y);
    this.lastX = x;
    this.lastY = y;
  }

  private applyPendingCapture(): void {
    if (this.pendingCapture === undefined) return;
    const next = this.pendingCapture;
    this.pendingCapture = undefined;
    if (next === this.capture) return;
    const old = this.capture;
    this.capture = next;
    if (old) this.pointerEvent('lostpointercapture', old, this.lastX, this.lastY, -1, 0);
    if (next) this.pointerEvent('gotpointercapture', next, this.lastX, this.lastY, -1, 0);
  }

  private releaseCaptureAfterUp(x: number, y: number): void {
    const old = this.capture;
    this.capture = null;
    this.pendingCapture = undefined;
    if (old) this.pointerEvent('lostpointercapture', old, x, y, -1, 0);
  }

  private moveHover(target: Element, x: number, y: number): void {
    const old = this.hoverTarget && this.hoverTarget.isConnected ? this.hoverTarget : null;
    if (old === target) return;
    this.hoverTarget = target;
    if (old) {
      this.boundary('pointerout', 'mouseout', old, target, x, y);
      for (const el of exclusiveAncestors(old, target)) this.boundary('pointerleave', 'mouseleave', el, target, x, y);
    }
    this.boundary('pointerover', 'mouseover', target, old, x, y);
    for (const el of exclusiveAncestors(target, old).reverse()) this.boundary('pointerenter', 'mouseenter', el, old, x, y);
  }

  private boundary(pointerType: string, mouseType: string, el: Element, related: Element | null, x: number, y: number): void {
    if (this.cfg.pointerEvents) {
      this.fire(
        el,
        new PointerEvent(pointerType, {
          ...this.baseInit(pointerType, x, y, -1, 0),
          relatedTarget: related,
          pointerId: SYNTHETIC_POINTER_ID,
          pointerType: this.cfg.pointerType,
          isPrimary: true,
        }),
      );
    }
    if (this.cfg.mouseEvents && !(this.buttons !== 0 && this.suppressMouse)) {
      this.fire(el, new MouseEvent(mouseType, { ...this.baseInit(mouseType, x, y, 0, 0), relatedTarget: related }));
    }
  }

  // MARK: Wheel and zoom

  private pan(phase: PanPhase, x: number, y: number, dx: number, dy: number): void {
    if (phase === 'begin') {
      this.wheelTarget = this.hit(x, y);
      return;
    }
    if (phase === 'end' || phase === 'momentumEnd') return;
    if (dx === 0 && dy === 0) return;
    // Content follows the finger, so the wheel scrolls the opposite way (natural scrolling).
    this.wheel(this.latchedWheelTarget(x, y), x, y, -dx * this.cfg.panScale, -dy * this.cfg.panScale, false);
  }

  private zoom(phase: ZoomPhase, x: number, y: number, scale: number): void {
    const target = this.latchedWheelTarget(x, y);
    if (this.cfg.zoomMode === 'ctrlWheel') {
      if (phase === 'change' && scale > 0 && scale !== 1) {
        this.wheel(target, x, y, 0, -Math.log(scale) * this.cfg.wheelZoomFactor, true);
      }
      return;
    }
    if (phase === 'begin') {
      this.gestureScale = 1;
      this.gestureEvent('gesturestart', target, x, y);
    } else if (phase === 'change') {
      this.gestureScale *= scale;
      this.gestureEvent('gesturechange', target, x, y);
    } else {
      this.gestureEvent('gestureend', target, x, y);
    }
  }

  private latchedWheelTarget(x: number, y: number): Element {
    return this.wheelTarget && this.wheelTarget.isConnected ? this.wheelTarget : this.hit(x, y);
  }

  private wheel(target: Element, x: number, y: number, dx: number, dy: number, ctrl: boolean): void {
    const init: WheelEventInit = { ...this.baseInit('wheel', x, y, 0, 0), deltaX: dx, deltaY: dy, deltaZ: 0, deltaMode: 0 };
    if (ctrl) init.ctrlKey = true;
    const unhandled = this.fire(target, new WheelEvent('wheel', init));
    if (unhandled && !ctrl && this.cfg.scrollFallback) scrollNearest(target, dx, dy);
  }

  private gestureEvent(type: string, target: Element, x: number, y: number): void {
    const m = this.effectiveModifiers();
    const ev = new UIEvent(type, { bubbles: true, cancelable: true, view: window, detail: 0 });
    Object.defineProperties(ev, {
      scale: { value: this.gestureScale },
      rotation: { value: 0 },
      clientX: { value: x },
      clientY: { value: y },
      screenX: { value: x },
      screenY: { value: y },
      shiftKey: { value: m.shift },
      altKey: { value: m.alt },
      metaKey: { value: m.meta },
      ctrlKey: { value: m.ctrl },
    });
    this.fire(target, ev);
  }

  // MARK: Keyboard

  private sendShortcut(spec: KeySpec): void {
    const target = keyTarget();
    const want: Modifiers = { meta: !!spec.meta, ctrl: !!spec.ctrl, alt: !!spec.alt, shift: !!spec.shift };
    const extra = modifierOrder.filter((k) => want[k] && !this.sent[k]);
    const state: Modifiers = { shift: false, alt: false, meta: false, ctrl: false };
    for (const k of modifierOrder) state[k] = this.sent[k] && want[k];
    for (const k of extra) {
      state[k] = true;
      this.keyEvent('keydown', target, modifierKeys[k], state);
    }
    this.keyEvent('keydown', target, spec, want);
    this.keyEvent('keyup', target, spec, want);
    for (const k of [...extra].reverse()) {
      state[k] = false;
      this.keyEvent('keyup', target, modifierKeys[k], state);
    }
  }

  private syncModifierKeys(): void {
    const want = this.effectiveModifiers();
    const target = keyTarget();
    for (const k of modifierOrder) {
      if (want[k] === this.sent[k]) continue;
      this.sent[k] = want[k];
      if (this.cfg.modifierKeyEvents) this.keyEvent(want[k] ? 'keydown' : 'keyup', target, modifierKeys[k], { ...this.sent });
    }
  }

  private keyEvent(type: 'keydown' | 'keyup', target: Element, k: KeySpec, mods: Modifiers): void {
    const ev = new KeyboardEvent(type, {
      key: k.key,
      code: k.code,
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      shiftKey: mods.shift,
      altKey: mods.alt,
      metaKey: mods.meta,
      ctrlKey: mods.ctrl,
      location: 0,
      repeat: false,
    });
    Object.defineProperty(ev, 'keyCode', { get: () => k.keyCode });
    Object.defineProperty(ev, 'which', { get: () => k.keyCode });
    this.fire(target, ev);
  }

  // MARK: Event construction

  private effectiveModifiers(): Modifiers {
    return {
      shift: this.engineShift || this.native.shift,
      alt: this.native.alt,
      meta: this.native.meta,
      ctrl: this.native.ctrl,
    };
  }

  private baseInit(type: string, x: number, y: number, button: number, detail: number): MouseEventInit {
    const m = this.effectiveModifiers();
    return {
      bubbles: !NON_BUBBLING.has(type),
      cancelable: !NOT_CANCELABLE.has(type),
      composed: true,
      view: window,
      detail,
      screenX: x,
      screenY: y,
      clientX: x,
      clientY: y,
      button,
      buttons: this.buttons,
      movementX: x - this.lastX,
      movementY: y - this.lastY,
      shiftKey: m.shift,
      altKey: m.alt,
      metaKey: m.meta,
      ctrlKey: m.ctrl,
      relatedTarget: null,
    };
  }

  private pointerEvent(type: string, target: Element, x: number, y: number, button: number, detail: number, pen?: PenData): boolean {
    if (!this.cfg.pointerEvents) return true;
    const pressed = this.buttons !== 0;
    const pressure = pressed ? (this.cfg.pointerType === 'pen' && pen?.pressure ? pen.pressure : 0.5) : 0;
    const init: PointerEventInit = {
      ...this.baseInit(type, x, y, button, detail),
      pointerId: SYNTHETIC_POINTER_ID,
      pointerType: this.cfg.pointerType,
      isPrimary: true,
      width: 1,
      height: 1,
      pressure,
      tiltX: pen?.tiltX ?? 0,
      tiltY: pen?.tiltY ?? 0,
    };
    return this.fire(target, new PointerEvent(type, init));
  }

  /** `always`: click, dblclick and contextmenu are sent even when compatibility mouse events are off. */
  private mouseEvent(type: string, target: Element, x: number, y: number, button: number, detail: number, always = false): boolean {
    if (!this.cfg.mouseEvents && !always) return true;
    return this.fire(target, new MouseEvent(type, this.baseInit(type, x, y, button, detail)));
  }

  /** Dispatches a synthetic event; false if the page cancelled it. */
  private fire(target: EventTarget, event: Event): boolean {
    syntheticEvents.add(event);
    this.depth++;
    try {
      return target.dispatchEvent(event);
    } finally {
      this.depth--;
    }
  }

  private hit(x: number, y: number): Element {
    return document.elementFromPoint(x, y) ?? document.documentElement;
  }
}

/** Everything the page needs patched so synthetic input behaves like a real mouse. */
export function installPagePatches(d: DomDispatcher): void {
  patchPointerCapture(d);
  patchCoalescedEvents();
  patchPointerLock(d);
}

/**
 * The page may call setPointerCapture with the synthetic pointer's id. The browser doesn't know
 * that pointer (and could throw), so capture is tracked by the dispatcher instead.
 */
function patchPointerCapture(d: DomDispatcher): void {
  const proto = Element.prototype;
  const set = proto.setPointerCapture;
  const release = proto.releasePointerCapture;
  const has = proto.hasPointerCapture;
  proto.setPointerCapture = function (this: Element, pointerId: number): void {
    if (pointerId === SYNTHETIC_POINTER_ID && d.isPressActive()) {
      d.requestCapture(this);
      return;
    }
    set.call(this, pointerId);
  };
  proto.releasePointerCapture = function (this: Element, pointerId: number): void {
    if (pointerId === SYNTHETIC_POINTER_ID && d.isPressActive()) {
      d.requestRelease(this);
      return;
    }
    try {
      release.call(this, pointerId);
    } catch {
      // Releasing a pointer the browser doesn't know about is harmless.
    }
  };
  proto.hasPointerCapture = function (this: Element, pointerId: number): boolean {
    if (pointerId === SYNTHETIC_POINTER_ID && d.isPressActive()) return d.hasCapture(this);
    return has.call(this, pointerId);
  };
}

/**
 * Drawing code often reads every sample of a move with getCoalescedEvents(). Browsers return an
 * empty list for constructed events, which would drop every synthetic move. The bridge already
 * sends each coalesced sample as its own event, so each one stands for itself.
 */
function patchCoalescedEvents(): void {
  if (typeof PointerEvent === 'undefined') return;
  const proto = PointerEvent.prototype;
  const coalesced = proto.getCoalescedEvents as PointerEvent['getCoalescedEvents'] | undefined;
  const predicted = proto.getPredictedEvents as PointerEvent['getPredictedEvents'] | undefined;
  proto.getCoalescedEvents = function (this: PointerEvent): PointerEvent[] {
    if (syntheticEvents.has(this) || !coalesced) return this.type === 'pointermove' ? [this] : [];
    return coalesced.call(this);
  };
  proto.getPredictedEvents = function (this: PointerEvent): PointerEvent[] {
    if (syntheticEvents.has(this) || !predicted) return [];
    return predicted.call(this);
  };
}

/**
 * Number fields that change when you drag their label lock the pointer and read movementX.
 * The browser won't lock for synthetic input, so during it the lock is emulated: events go to the
 * locked element and pointerLockElement reports it until the page exits (or the next press).
 */
function patchPointerLock(d: DomDispatcher): void {
  const elementProto = Element.prototype;
  const request = elementProto.requestPointerLock as Element['requestPointerLock'] | undefined;
  if (typeof request !== 'function') return;
  elementProto.requestPointerLock = function (this: Element, ...args: Parameters<Element['requestPointerLock']>) {
    if (d.isDispatching() || d.isPressActive()) {
      d.lockPointer(this);
      return Promise.resolve();
    }
    return request.apply(this, args);
  };
  const docProto = Document.prototype;
  const exit = docProto.exitPointerLock as Document['exitPointerLock'] | undefined;
  docProto.exitPointerLock = function (this: Document): void {
    if (d.lockedElement()) {
      d.unlockPointer();
      return;
    }
    exit?.call(this);
  };
  const descriptor = Object.getOwnPropertyDescriptor(docProto, 'pointerLockElement');
  Object.defineProperty(docProto, 'pointerLockElement', {
    configurable: true,
    enumerable: descriptor?.enumerable ?? true,
    get(this: Document): Element | null {
      return d.lockedElement() ?? ((descriptor?.get?.call(this) as Element | null | undefined) ?? null);
    },
  });
}
