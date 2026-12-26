/* FigPad input bridge. Generated from input-engine/src by 'npm run build'; do not edit. */
"use strict";
(() => {
  // src/keys.ts
  var commandShortcuts = {
    undo: { key: "z", code: "KeyZ", keyCode: 90, meta: true },
    redo: { key: "z", code: "KeyZ", keyCode: 90, meta: true, shift: true },
    zoomToFit: { key: "!", code: "Digit1", keyCode: 49, shift: true },
    toggleUI: { key: "\\", code: "Backslash", keyCode: 220, meta: true },
    // Shown by the native app; nothing to send to the page.
    editMenu: null
  };
  var modifierKeys = {
    shift: { key: "Shift", code: "ShiftLeft", keyCode: 16 },
    alt: { key: "Alt", code: "AltLeft", keyCode: 18 },
    meta: { key: "Meta", code: "MetaLeft", keyCode: 91 },
    ctrl: { key: "Control", code: "ControlLeft", keyCode: 17 }
  };
  var modifierOrder = ["meta", "ctrl", "alt", "shift"];

  // src/dispatcher.ts
  var defaultDispatchConfig = {
    pointerType: "mouse",
    pointerEvents: true,
    mouseEvents: true,
    zoomMode: "ctrlWheel",
    wheelZoomFactor: 100,
    panScale: 1,
    emulateFocus: true,
    modifierKeyEvents: true,
    scrollFallback: true
  };
  var SYNTHETIC_POINTER_ID = 1;
  var syntheticEvents = /* @__PURE__ */ new WeakSet();
  var NON_BUBBLING = /* @__PURE__ */ new Set(["pointerenter", "pointerleave", "mouseenter", "mouseleave"]);
  var NOT_CANCELABLE = /* @__PURE__ */ new Set(["pointerenter", "pointerleave", "mouseenter", "mouseleave", "pointercancel", "gotpointercapture", "lostpointercapture"]);
  var FOCUSABLE = 'input, textarea, select, button, a[href], [tabindex], [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]';
  function buttonBit(button) {
    return button === 2 ? 2 : 1;
  }
  function exclusiveAncestors(a, b) {
    const out = [];
    for (let el = a; el; el = el.parentElement) {
      if (b && el.contains(b)) break;
      out.push(el);
    }
    return out;
  }
  function commonAncestor(a, b) {
    if (a === b) return a;
    for (let el = a; el; el = el.parentElement) if (el.contains(b)) return el;
    return null;
  }
  function emulateFocus(target) {
    const el = target.closest(FOCUSABLE);
    const active = document.activeElement;
    if (el) {
      if (el !== active && typeof el.focus === "function") el.focus({ preventScroll: true });
      return;
    }
    if (active && active !== document.body && typeof active.blur === "function") active.blur();
  }
  var SCROLLABLE_OVERFLOW = /* @__PURE__ */ new Set(["auto", "scroll", "overlay"]);
  function canScroll(el, axis, delta) {
    const isViewport = el === document.scrollingElement;
    if (isViewport) {
      for (const root of [document.documentElement, document.body]) {
        if (!root) continue;
        const style = getComputedStyle(root);
        if ((axis === "y" ? style.overflowY : style.overflowX) === "hidden") return false;
      }
    } else {
      const style = getComputedStyle(el);
      if (!SCROLLABLE_OVERFLOW.has(axis === "y" ? style.overflowY : style.overflowX)) return false;
    }
    const max = axis === "y" ? el.scrollHeight - el.clientHeight : el.scrollWidth - el.clientWidth;
    if (max <= 0) return false;
    const pos = axis === "y" ? el.scrollTop : el.scrollLeft;
    return delta > 0 ? pos < max - 0.5 : pos > 0.5;
  }
  function scrollNearest(start2, dx, dy) {
    const axes = [
      ["x", dx],
      ["y", dy]
    ];
    for (const [axis, delta] of axes) {
      if (delta === 0) continue;
      for (let el = start2; el; el = el.parentElement) {
        if (!canScroll(el, axis, delta)) continue;
        const options = axis === "x" ? { left: delta } : { top: delta };
        try {
          el.scrollBy({ ...options, behavior: "instant" });
        } catch {
          if (axis === "x") el.scrollLeft += delta;
          else el.scrollTop += delta;
        }
        break;
      }
    }
  }
  function keyTarget() {
    const active = document.activeElement;
    if (active && active !== document.documentElement) return active;
    return document.body ?? document.documentElement;
  }
  var DomDispatcher = class {
    constructor(cfg = {}, onCommand = () => {
    }) {
      this.onCommand = onCommand;
      this.cfg = { ...defaultDispatchConfig, ...cfg };
    }
    onCommand;
    cfg;
    buttons = 0;
    hoverTarget = null;
    pressTarget = null;
    capture = null;
    /** undefined: no change requested; null: release requested. */
    pendingCapture = void 0;
    suppressMouse = false;
    lastX = 0;
    lastY = 0;
    wheelTarget = null;
    /** Element the page locked the pointer to (emulated pointer lock), or null. */
    lock = null;
    /** Nesting depth of dispatchEvent calls in progress. */
    depth = 0;
    gestureScale = 1;
    engineShift = false;
    native = { shift: false, alt: false, meta: false, ctrl: false };
    sent = { shift: false, alt: false, meta: false, ctrl: false };
    apply(a) {
      switch (a.type) {
        case "hover":
          this.hover(a.x, a.y);
          return;
        case "press":
          this.press(a.button, a.x, a.y, a.clickCount, a);
          return;
        case "drag":
          this.drag(a.x, a.y, a);
          return;
        case "release":
          this.release(a.button, a.x, a.y, a.clickCount);
          return;
        case "contextMenu":
          this.contextMenu(a.x, a.y);
          return;
        case "pan":
          this.pan(a.phase, a.x, a.y, a.dx, a.dy);
          return;
        case "zoom":
          this.zoom(a.phase, a.x, a.y, a.scale);
          return;
        case "command":
          this.onCommand(a.name, a.x, a.y);
          this.runCommand(a.name);
          return;
        case "modifier":
          this.engineShift = a.down;
          this.syncModifierKeys();
          return;
        case "feedback":
          return;
      }
    }
    /** Send a command's keyboard shortcut to the focused element. */
    runCommand(name) {
      const spec = commandShortcuts[name];
      if (spec) this.sendShortcut(spec);
    }
    /** Modifiers held from the native side bar. */
    setNativeModifiers(m) {
      Object.assign(this.native, m);
      this.syncModifierKeys();
    }
    /** Forget capture and gesture state (after a page change or reset). */
    clear() {
      this.unlockPointer();
      this.buttons = 0;
      this.capture = null;
      this.pendingCapture = void 0;
      this.pressTarget = null;
      this.suppressMouse = false;
      this.wheelTarget = null;
    }
    // Pointer capture requests from the page (see installPointerCapturePatch).
    isPressActive() {
      return this.buttons !== 0;
    }
    requestCapture(el) {
      this.pendingCapture = el;
    }
    requestRelease(el) {
      if (this.capture === el || this.pendingCapture === el) this.pendingCapture = null;
    }
    hasCapture(el) {
      const current = this.pendingCapture !== void 0 ? this.pendingCapture : this.capture;
      return current === el;
    }
    /** True while one of the dispatcher's events is being handled by the page. */
    isDispatching() {
      return this.depth > 0;
    }
    // Pointer lock requests from the page during synthetic input (see installPagePatches).
    lockPointer(el) {
      this.lock = el;
      this.notifyPointerLock();
    }
    unlockPointer() {
      if (!this.lock) return;
      this.lock = null;
      this.notifyPointerLock();
    }
    lockedElement() {
      return this.lock && this.lock.isConnected ? this.lock : null;
    }
    notifyPointerLock() {
      queueMicrotask(() => document.dispatchEvent(new Event("pointerlockchange", { bubbles: true })));
    }
    // MARK: Pointer
    hover(x, y) {
      if (this.buttons !== 0) {
        this.drag(x, y, {});
        return;
      }
      const locked = this.lockedElement();
      const target = locked ?? this.hit(x, y);
      if (!locked) this.moveHover(target, x, y);
      this.pointerEvent("pointermove", target, x, y, -1, 0);
      this.mouseEvent("mousemove", target, x, y, 0, 0);
      this.lastX = x;
      this.lastY = y;
    }
    press(button, x, y, clickCount, pen) {
      this.unlockPointer();
      const target = this.hit(x, y);
      this.moveHover(target, x, y);
      this.buttons |= buttonBit(button);
      this.pressTarget = target;
      const pointerOk = this.pointerEvent("pointerdown", target, x, y, button, clickCount, pen);
      this.suppressMouse = !pointerOk;
      let focusOk = true;
      if (!this.suppressMouse) focusOk = this.mouseEvent("mousedown", target, x, y, button, clickCount);
      if (focusOk && this.cfg.emulateFocus) emulateFocus(target);
      this.lastX = x;
      this.lastY = y;
    }
    drag(x, y, pen) {
      if (this.buttons === 0) {
        this.hover(x, y);
        return;
      }
      this.applyPendingCapture();
      const locked = this.lockedElement();
      const target = locked ?? this.capture ?? this.hit(x, y);
      if (!locked && !this.capture) this.moveHover(target, x, y);
      this.pointerEvent("pointermove", target, x, y, -1, 0, pen);
      if (!this.suppressMouse) this.mouseEvent("mousemove", target, x, y, 0, 0);
      this.lastX = x;
      this.lastY = y;
    }
    release(button, x, y, clickCount) {
      this.applyPendingCapture();
      const target = this.lockedElement() ?? this.capture ?? this.hit(x, y);
      this.buttons &= ~buttonBit(button);
      this.pointerEvent("pointerup", target, x, y, button, clickCount);
      if (!this.suppressMouse) this.mouseEvent("mouseup", target, x, y, button, clickCount);
      this.releaseCaptureAfterUp(x, y);
      const pressTarget = this.pressTarget;
      if (button === 0 && pressTarget && pressTarget.isConnected) {
        const clickTarget = commonAncestor(pressTarget, target);
        if (clickTarget) {
          this.mouseEvent("click", clickTarget, x, y, 0, clickCount, true);
          if (clickCount === 2) this.mouseEvent("dblclick", clickTarget, x, y, 0, 2, true);
        }
      }
      this.pressTarget = null;
      this.suppressMouse = false;
      this.lastX = x;
      this.lastY = y;
      if (!this.lockedElement()) this.moveHover(this.hit(x, y), x, y);
    }
    contextMenu(x, y) {
      this.unlockPointer();
      const target = this.hit(x, y);
      this.moveHover(target, x, y);
      this.buttons |= 2;
      const pointerOk = this.pointerEvent("pointerdown", target, x, y, 2, 1);
      let focusOk = true;
      if (pointerOk) focusOk = this.mouseEvent("mousedown", target, x, y, 2, 1);
      if (focusOk && this.cfg.emulateFocus) emulateFocus(target);
      this.mouseEvent("contextmenu", target, x, y, 2, 1, true);
      this.buttons &= ~2;
      this.applyPendingCapture();
      const upTarget = this.capture ?? target;
      this.pointerEvent("pointerup", upTarget, x, y, 2, 1);
      if (pointerOk) this.mouseEvent("mouseup", upTarget, x, y, 2, 1);
      this.releaseCaptureAfterUp(x, y);
      this.lastX = x;
      this.lastY = y;
    }
    applyPendingCapture() {
      if (this.pendingCapture === void 0) return;
      const next = this.pendingCapture;
      this.pendingCapture = void 0;
      if (next === this.capture) return;
      const old = this.capture;
      this.capture = next;
      if (old) this.pointerEvent("lostpointercapture", old, this.lastX, this.lastY, -1, 0);
      if (next) this.pointerEvent("gotpointercapture", next, this.lastX, this.lastY, -1, 0);
    }
    releaseCaptureAfterUp(x, y) {
      const old = this.capture;
      this.capture = null;
      this.pendingCapture = void 0;
      if (old) this.pointerEvent("lostpointercapture", old, x, y, -1, 0);
    }
    moveHover(target, x, y) {
      const old = this.hoverTarget && this.hoverTarget.isConnected ? this.hoverTarget : null;
      if (old === target) return;
      this.hoverTarget = target;
      if (old) {
        this.boundary("pointerout", "mouseout", old, target, x, y);
        for (const el of exclusiveAncestors(old, target)) this.boundary("pointerleave", "mouseleave", el, target, x, y);
      }
      this.boundary("pointerover", "mouseover", target, old, x, y);
      for (const el of exclusiveAncestors(target, old).reverse()) this.boundary("pointerenter", "mouseenter", el, old, x, y);
    }
    boundary(pointerType, mouseType, el, related, x, y) {
      if (this.cfg.pointerEvents) {
        this.fire(
          el,
          new PointerEvent(pointerType, {
            ...this.baseInit(pointerType, x, y, -1, 0),
            relatedTarget: related,
            pointerId: SYNTHETIC_POINTER_ID,
            pointerType: this.cfg.pointerType,
            isPrimary: true
          })
        );
      }
      if (this.cfg.mouseEvents && !(this.buttons !== 0 && this.suppressMouse)) {
        this.fire(el, new MouseEvent(mouseType, { ...this.baseInit(mouseType, x, y, 0, 0), relatedTarget: related }));
      }
    }
    // MARK: Wheel and zoom
    pan(phase, x, y, dx, dy) {
      if (phase === "begin") {
        this.wheelTarget = this.hit(x, y);
        return;
      }
      if (phase === "end" || phase === "momentumEnd") return;
      if (dx === 0 && dy === 0) return;
      this.wheel(this.latchedWheelTarget(x, y), x, y, -dx * this.cfg.panScale, -dy * this.cfg.panScale, false);
    }
    zoom(phase, x, y, scale) {
      const target = this.latchedWheelTarget(x, y);
      if (this.cfg.zoomMode === "ctrlWheel") {
        if (phase === "change" && scale > 0 && scale !== 1) {
          this.wheel(target, x, y, 0, -Math.log(scale) * this.cfg.wheelZoomFactor, true);
        }
        return;
      }
      if (phase === "begin") {
        this.gestureScale = 1;
        this.gestureEvent("gesturestart", target, x, y);
      } else if (phase === "change") {
        this.gestureScale *= scale;
        this.gestureEvent("gesturechange", target, x, y);
      } else {
        this.gestureEvent("gestureend", target, x, y);
      }
    }
    latchedWheelTarget(x, y) {
      return this.wheelTarget && this.wheelTarget.isConnected ? this.wheelTarget : this.hit(x, y);
    }
    wheel(target, x, y, dx, dy, ctrl) {
      const init = { ...this.baseInit("wheel", x, y, 0, 0), deltaX: dx, deltaY: dy, deltaZ: 0, deltaMode: 0 };
      if (ctrl) init.ctrlKey = true;
      const unhandled = this.fire(target, new WheelEvent("wheel", init));
      if (unhandled && !ctrl && this.cfg.scrollFallback) scrollNearest(target, dx, dy);
    }
    gestureEvent(type, target, x, y) {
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
        ctrlKey: { value: m.ctrl }
      });
      this.fire(target, ev);
    }
    // MARK: Keyboard
    sendShortcut(spec) {
      const target = keyTarget();
      const want = { meta: !!spec.meta, ctrl: !!spec.ctrl, alt: !!spec.alt, shift: !!spec.shift };
      const extra = modifierOrder.filter((k) => want[k] && !this.sent[k]);
      const state = { shift: false, alt: false, meta: false, ctrl: false };
      for (const k of modifierOrder) state[k] = this.sent[k] && want[k];
      for (const k of extra) {
        state[k] = true;
        this.keyEvent("keydown", target, modifierKeys[k], state);
      }
      this.keyEvent("keydown", target, spec, want);
      this.keyEvent("keyup", target, spec, want);
      for (const k of [...extra].reverse()) {
        state[k] = false;
        this.keyEvent("keyup", target, modifierKeys[k], state);
      }
    }
    syncModifierKeys() {
      const want = this.effectiveModifiers();
      const target = keyTarget();
      for (const k of modifierOrder) {
        if (want[k] === this.sent[k]) continue;
        this.sent[k] = want[k];
        if (this.cfg.modifierKeyEvents) this.keyEvent(want[k] ? "keydown" : "keyup", target, modifierKeys[k], { ...this.sent });
      }
    }
    keyEvent(type, target, k, mods) {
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
        repeat: false
      });
      Object.defineProperty(ev, "keyCode", { get: () => k.keyCode });
      Object.defineProperty(ev, "which", { get: () => k.keyCode });
      this.fire(target, ev);
    }
    // MARK: Event construction
    effectiveModifiers() {
      return {
        shift: this.engineShift || this.native.shift,
        alt: this.native.alt,
        meta: this.native.meta,
        ctrl: this.native.ctrl
      };
    }
    baseInit(type, x, y, button, detail) {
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
        relatedTarget: null
      };
    }
    pointerEvent(type, target, x, y, button, detail, pen) {
      if (!this.cfg.pointerEvents) return true;
      const pressed = this.buttons !== 0;
      const pressure = pressed ? this.cfg.pointerType === "pen" && pen?.pressure ? pen.pressure : 0.5 : 0;
      const init = {
        ...this.baseInit(type, x, y, button, detail),
        pointerId: SYNTHETIC_POINTER_ID,
        pointerType: this.cfg.pointerType,
        isPrimary: true,
        width: 1,
        height: 1,
        pressure,
        tiltX: pen?.tiltX ?? 0,
        tiltY: pen?.tiltY ?? 0
      };
      return this.fire(target, new PointerEvent(type, init));
    }
    /** `always`: click, dblclick and contextmenu are sent even when compatibility mouse events are off. */
    mouseEvent(type, target, x, y, button, detail, always = false) {
      if (!this.cfg.mouseEvents && !always) return true;
      return this.fire(target, new MouseEvent(type, this.baseInit(type, x, y, button, detail)));
    }
    /** Dispatches a synthetic event; false if the page cancelled it. */
    fire(target, event) {
      syntheticEvents.add(event);
      this.depth++;
      try {
        return target.dispatchEvent(event);
      } finally {
        this.depth--;
      }
    }
    hit(x, y) {
      return document.elementFromPoint(x, y) ?? document.documentElement;
    }
  };
  function installPagePatches(d) {
    patchPointerCapture(d);
    patchCoalescedEvents();
    patchPointerLock(d);
  }
  function patchPointerCapture(d) {
    const proto = Element.prototype;
    const set = proto.setPointerCapture;
    const release = proto.releasePointerCapture;
    const has = proto.hasPointerCapture;
    proto.setPointerCapture = function(pointerId) {
      if (pointerId === SYNTHETIC_POINTER_ID && d.isPressActive()) {
        d.requestCapture(this);
        return;
      }
      set.call(this, pointerId);
    };
    proto.releasePointerCapture = function(pointerId) {
      if (pointerId === SYNTHETIC_POINTER_ID && d.isPressActive()) {
        d.requestRelease(this);
        return;
      }
      try {
        release.call(this, pointerId);
      } catch {
      }
    };
    proto.hasPointerCapture = function(pointerId) {
      if (pointerId === SYNTHETIC_POINTER_ID && d.isPressActive()) return d.hasCapture(this);
      return has.call(this, pointerId);
    };
  }
  function patchCoalescedEvents() {
    if (typeof PointerEvent === "undefined") return;
    const proto = PointerEvent.prototype;
    const coalesced = proto.getCoalescedEvents;
    const predicted = proto.getPredictedEvents;
    proto.getCoalescedEvents = function() {
      if (syntheticEvents.has(this) || !coalesced) return this.type === "pointermove" ? [this] : [];
      return coalesced.call(this);
    };
    proto.getPredictedEvents = function() {
      if (syntheticEvents.has(this) || !predicted) return [];
      return predicted.call(this);
    };
  }
  function patchPointerLock(d) {
    const elementProto = Element.prototype;
    const request = elementProto.requestPointerLock;
    if (typeof request !== "function") return;
    elementProto.requestPointerLock = function(...args) {
      if (d.isDispatching() || d.isPressActive()) {
        d.lockPointer(this);
        return Promise.resolve();
      }
      return request.apply(this, args);
    };
    const docProto = Document.prototype;
    const exit = docProto.exitPointerLock;
    docProto.exitPointerLock = function() {
      if (d.lockedElement()) {
        d.unlockPointer();
        return;
      }
      exit?.call(this);
    };
    const descriptor = Object.getOwnPropertyDescriptor(docProto, "pointerLockElement");
    Object.defineProperty(docProto, "pointerLockElement", {
      configurable: true,
      enumerable: descriptor?.enumerable ?? true,
      get() {
        return d.lockedElement() ?? (descriptor?.get?.call(this) ?? null);
      }
    });
  }

  // src/geometry.ts
  function dist(ax, ay, bx, by) {
    return Math.hypot(bx - ax, by - ay);
  }
  function centroid(points) {
    if (points.length === 0) return { x: 0, y: 0 };
    let x = 0;
    let y = 0;
    for (const p of points) {
      x += p.x;
      y += p.y;
    }
    return { x: x / points.length, y: y / points.length };
  }
  function mean(values) {
    if (values.length === 0) return 0;
    let sum = 0;
    for (const v of values) sum += v;
    return sum / values.length;
  }

  // src/types.ts
  var defaultEngineConfig = {
    touchEdits: false,
    slop: 10,
    penHoldSlop: 6,
    holdDelay: 500,
    penHoldDelay: 500,
    holdFeedbackDelay: 180,
    doubleTapTime: 350,
    doubleTapDistance: 30,
    multiTapTime: 350,
    repeatDelay: 600,
    repeatInterval: 180,
    pinchSlop: 12,
    swipeDistance: 60,
    palmSize: 80,
    restingFingerShift: true,
    momentum: true,
    momentumTimeConstant: 400,
    momentumMinSpeed: 0.25,
    quickPinch: true,
    quickPinchTime: 300,
    quickPinchScale: 0.6
  };

  // src/engine.ts
  var FRAME_MS = 16;
  var VELOCITY_WINDOW_MS = 100;
  var VELOCITY_STALE_MS = 50;
  var MAX_MOMENTUM_SPEED = 6;
  var MOMENTUM_STOP_SPEED = 0.02;
  function penData(s) {
    const d = {};
    if (s.pressure !== void 0) d.pressure = s.pressure;
    if (s.tiltX !== void 0) d.tiltX = s.tiltX;
    if (s.tiltY !== void 0) d.tiltY = s.tiltY;
    return d;
  }
  var GestureEngine = class {
    cfg;
    tracks = /* @__PURE__ */ new Map();
    mode = { kind: "idle" };
    pen = null;
    lastTap = null;
    lastPenTap = null;
    shiftDown = false;
    momentum = null;
    panActive = false;
    panX = 0;
    panY = 0;
    panOffsetX = 0;
    panOffsetY = 0;
    panSamples = [];
    zoomActive = false;
    constructor(config = {}) {
      this.cfg = { ...defaultEngineConfig, ...config };
    }
    get config() {
      return this.cfg;
    }
    setConfig(config) {
      this.cfg = { ...this.cfg, ...config };
    }
    /** Feed one input sample. Timers due before the sample run first. */
    handle(s) {
      const out = [];
      this.runTimers(s.t, out);
      if (s.kind === "pen") this.handlePen(s, out);
      else this.handleTouch(s, out);
      return out;
    }
    /** Advance the clock: fires hold timers, undo/redo repeats and momentum frames. */
    tick(now) {
      const out = [];
      this.runTimers(now, out);
      return out;
    }
    /** When `tick` next needs to run, or null when nothing is pending. */
    nextDeadline() {
      const deadlines = [];
      const m = this.mode;
      const feedbackFirst = (delay) => this.cfg.holdFeedbackDelay < delay;
      if (m.kind === "single" && m.state === "pending") {
        const tr = this.tracks.get(m.id);
        if (tr) {
          if (!m.holdShown && feedbackFirst(this.cfg.holdDelay)) deadlines.push(tr.startT + this.cfg.holdFeedbackDelay);
          deadlines.push(tr.startT + this.cfg.holdDelay);
        }
      }
      if (m.kind === "multi" && (m.state === "pending" || m.state === "repeat") && m.repeatAt !== null && this.repeatCommand(m.count)) {
        deadlines.push(m.repeatAt);
      }
      const p = this.pen;
      if (p) {
        if (p.hold === "pending" && feedbackFirst(this.cfg.penHoldDelay)) deadlines.push(p.startT + this.cfg.holdFeedbackDelay);
        if (p.hold === "pending" || p.hold === "shown") deadlines.push(p.startT + this.cfg.penHoldDelay);
      }
      if (this.momentum) deadlines.push(this.momentum.t + FRAME_MS);
      return deadlines.length ? Math.min(...deadlines) : null;
    }
    /** End everything in progress cleanly (page hidden, bridge turned off). */
    reset(t) {
      const out = [];
      const p = this.pen;
      if (p) {
        this.pen = null;
        if (p.hold === "shown") out.push(this.feedback("holdCancel", p.startX, p.startY, t, "pen"));
        if (p.hold !== "fired") out.push({ type: "release", button: 0, x: p.x, y: p.y, t, clickCount: p.clickCount, source: "pen" });
      }
      const m = this.mode;
      if (m.kind === "single") {
        const tr = this.tracks.get(m.id);
        if (m.state === "pending") this.cancelHoldFeedback(m, t, out);
        if (m.state === "drag" && tr) out.push({ type: "release", button: 0, x: tr.x, y: tr.y, t, clickCount: 1, source: "touch" });
      }
      if (m.kind === "multi") this.endZoom(m, t, out, false);
      this.endPan(t, out, false);
      this.stopMomentum(t, out);
      this.tracks.clear();
      this.mode = { kind: "idle" };
      this.syncShift(t, out);
      return out;
    }
    // MARK: Timers
    runTimers(now, out) {
      const m = this.mode;
      if (m.kind === "single" && m.state === "pending") {
        const tr = this.tracks.get(m.id);
        if (tr) {
          const fireAt = tr.startT + this.cfg.holdDelay;
          const showAt = tr.startT + this.cfg.holdFeedbackDelay;
          if (!m.holdShown && showAt < fireAt && now >= showAt && now < fireAt) {
            m.holdShown = true;
            out.push(this.feedback("holdStart", tr.startX, tr.startY, now, "touch", fireAt - now));
          }
          if (now >= fireAt) {
            m.state = "held";
            out.push(this.feedback("holdFire", tr.startX, tr.startY, now, "touch"));
            out.push({ type: "contextMenu", x: tr.startX, y: tr.startY, t: now, source: "touch" });
          }
        }
      }
      if (m.kind === "multi" && (m.state === "pending" || m.state === "repeat") && m.repeatAt !== null && now >= m.repeatAt) {
        const name = this.repeatCommand(m.count);
        if (name) {
          const c = centroid(this.navTracks());
          out.push({ type: "command", name, x: c.x, y: c.y, t: now });
          m.state = "repeat";
          m.repeatAt = now + this.cfg.repeatInterval;
        } else {
          m.repeatAt = null;
        }
      }
      const p = this.pen;
      if (p && (p.hold === "pending" || p.hold === "shown")) {
        const fireAt = p.startT + this.cfg.penHoldDelay;
        const showAt = p.startT + this.cfg.holdFeedbackDelay;
        if (p.hold === "pending" && showAt < fireAt && now >= showAt && now < fireAt) {
          p.hold = "shown";
          out.push(this.feedback("holdStart", p.startX, p.startY, now, "pen", fireAt - now));
        }
        if (now >= fireAt) {
          p.hold = "fired";
          out.push(this.feedback("holdFire", p.startX, p.startY, now, "pen"));
          out.push({ type: "release", button: 0, x: p.x, y: p.y, t: now, clickCount: p.clickCount, source: "pen" });
          out.push({ type: "contextMenu", x: p.x, y: p.y, t: now, source: "pen" });
        }
      }
      if (this.momentum) this.stepMomentum(now, out);
    }
    stepMomentum(now, out) {
      const mo = this.momentum;
      if (!mo) return;
      const dt = now - mo.t;
      if (dt <= 0) return;
      const tau = this.cfg.momentumTimeConstant;
      const decay = Math.exp(-dt / tau);
      const dx = mo.vx * tau * (1 - decay);
      const dy = mo.vy * tau * (1 - decay);
      mo.vx *= decay;
      mo.vy *= decay;
      mo.t = now;
      if (Math.abs(dx) >= 0.01 || Math.abs(dy) >= 0.01) {
        out.push({ type: "pan", phase: "momentum", x: mo.x, y: mo.y, dx, dy, t: now });
      }
      if (Math.hypot(mo.vx, mo.vy) < MOMENTUM_STOP_SPEED) {
        out.push({ type: "pan", phase: "momentumEnd", x: mo.x, y: mo.y, dx: 0, dy: 0, t: now });
        this.momentum = null;
      }
    }
    stopMomentum(t, out) {
      const mo = this.momentum;
      if (!mo) return;
      this.momentum = null;
      out.push({ type: "pan", phase: "momentumEnd", x: mo.x, y: mo.y, dx: 0, dy: 0, t });
    }
    // MARK: Fingers
    handleTouch(s, out) {
      switch (s.phase) {
        case "down":
          this.touchDown(s, out);
          break;
        case "move":
          this.touchMove(s, out);
          break;
        case "up":
          this.touchEnd(s, out, false);
          break;
        case "cancel":
          this.touchEnd(s, out, true);
          break;
        case "hover":
          break;
      }
    }
    touchDown(s, out) {
      if (this.tracks.has(s.id)) {
        this.touchMove(s, out);
        return;
      }
      this.stopMomentum(s.t, out);
      const tr = { id: s.id, startX: s.x, startY: s.y, startT: s.t, x: s.x, y: s.y, t: s.t, role: "nav" };
      this.tracks.set(s.id, tr);
      if (this.isPalm(s)) {
        tr.role = "ignored";
        return;
      }
      if (this.pen) {
        tr.role = this.cfg.restingFingerShift ? "modifier" : "ignored";
        this.syncShift(s.t, out);
        return;
      }
      const m = this.mode;
      switch (m.kind) {
        case "idle":
          this.mode = { kind: "single", id: s.id, state: "pending", holdShown: false, buffer: [], lastX: s.x, lastY: s.y };
          return;
        case "single":
          if (m.state === "pending") {
            this.cancelHoldFeedback(m, s.t, out);
            this.mode = this.newMulti(s.t, "pending");
            return;
          }
          if (m.state === "pan") {
            this.mode = this.newMulti(s.t, "panzoom");
            return;
          }
          tr.role = "ignored";
          return;
        case "multi":
          if (m.state === "pending") {
            m.ids.push(s.id);
            m.count = Math.max(m.count, m.ids.length);
            m.repeatAt = this.repeatCommand(m.count) ? s.t + this.cfg.repeatDelay : null;
            return;
          }
          tr.role = "ignored";
          return;
      }
    }
    newMulti(t, state) {
      const navs = this.navTracks();
      const ids = navs.map((n) => n.id);
      const c = centroid(navs);
      const a = navs[0];
      const b = navs[1];
      const d = a && b ? dist(a.x, a.y, b.x, b.y) : 0;
      return {
        kind: "multi",
        ids,
        count: ids.length,
        startT: Math.min(...navs.map((n) => n.startT)),
        state,
        repeatAt: state === "pending" && this.repeatCommand(ids.length) ? t + this.cfg.repeatDelay : null,
        lastCx: c.x,
        lastCy: c.y,
        lastDist: d,
        zoomStartDist: d,
        panzoomStartT: t
      };
    }
    touchMove(s, out) {
      const tr = this.tracks.get(s.id);
      if (!tr) return;
      tr.x = s.x;
      tr.y = s.y;
      tr.t = s.t;
      if (tr.role !== "nav") return;
      const m = this.mode;
      if (m.kind === "single" && m.id === s.id) this.singleMove(m, tr, s, out);
      else if (m.kind === "multi") this.multiMove(m, s.t, out);
    }
    singleMove(m, tr, s, out) {
      switch (m.state) {
        case "pending": {
          m.buffer.push(s);
          if (dist(tr.startX, tr.startY, s.x, s.y) <= this.cfg.slop) return;
          this.cancelHoldFeedback(m, s.t, out);
          if (this.cfg.touchEdits) {
            m.state = "drag";
            out.push({ type: "press", button: 0, x: tr.startX, y: tr.startY, t: s.t, clickCount: 1, source: "touch" });
            for (const b of m.buffer) out.push({ type: "drag", x: b.x, y: b.y, t: b.t, source: "touch" });
          } else {
            m.state = "pan";
            this.beginPan(tr.startX, tr.startY, s.t, out, tr.startT);
            this.panBy(s.x - tr.startX, s.y - tr.startY, s.x, s.y, s.t, out);
          }
          m.buffer = [];
          m.lastX = s.x;
          m.lastY = s.y;
          return;
        }
        case "pan": {
          const dx = s.x - m.lastX;
          const dy = s.y - m.lastY;
          m.lastX = s.x;
          m.lastY = s.y;
          this.panBy(dx, dy, s.x, s.y, s.t, out);
          return;
        }
        case "drag":
          out.push({ type: "drag", x: s.x, y: s.y, t: s.t, source: "touch" });
          return;
        case "held":
          return;
      }
    }
    multiMove(m, t, out) {
      const navs = this.navTracks();
      if (m.state === "pending") {
        const moved = navs.some((n) => dist(n.startX, n.startY, n.x, n.y) > this.cfg.slop);
        const a = navs[0];
        const b = navs[1];
        if (m.count === 2 && navs.length === 2 && a && b) {
          const d0 = dist(a.startX, a.startY, b.startX, b.startY);
          const d1 = dist(a.x, a.y, b.x, b.y);
          if (!moved && Math.abs(d1 - d0) <= this.cfg.pinchSlop) return;
          const c0 = { x: (a.startX + b.startX) / 2, y: (a.startY + b.startY) / 2 };
          const c1 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          m.state = "panzoom";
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
            out.push({ type: "command", name: "editMenu", x: c.x, y: c.y, t });
            m.state = "done";
            m.repeatAt = null;
            return;
          }
          if (moved && !(dy > 0 && Math.abs(dx) <= dy)) {
            m.state = "done";
            m.repeatAt = null;
          }
          return;
        }
        if (moved) {
          m.state = "done";
          m.repeatAt = null;
        }
        return;
      }
      if (m.state === "panzoom") {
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
      if (m.state === "repeat" && navs.some((n) => dist(n.startX, n.startY, n.x, n.y) > this.cfg.slop * 2)) {
        m.state = "done";
        m.repeatAt = null;
      }
    }
    zoomTo(m, d, x, y, t, out) {
      if (d <= 0) return;
      if (!this.zoomActive) {
        if (Math.abs(d - m.zoomStartDist) <= this.cfg.pinchSlop || m.zoomStartDist <= 0) return;
        this.zoomActive = true;
        m.lastDist = m.zoomStartDist;
        out.push({ type: "zoom", phase: "begin", x, y, scale: 1, t });
      }
      if (d === m.lastDist || m.lastDist <= 0) return;
      out.push({ type: "zoom", phase: "change", x, y, scale: d / m.lastDist, t });
      m.lastDist = d;
    }
    endZoom(m, t, out, allowQuickPinch) {
      if (!this.zoomActive) return;
      this.zoomActive = false;
      out.push({ type: "zoom", phase: "end", x: m.lastCx, y: m.lastCy, scale: 1, t });
      const total = m.zoomStartDist > 0 ? m.lastDist / m.zoomStartDist : 1;
      if (allowQuickPinch && this.cfg.quickPinch && t - m.panzoomStartT <= this.cfg.quickPinchTime && total <= this.cfg.quickPinchScale) {
        out.push({ type: "command", name: "zoomToFit", x: m.lastCx, y: m.lastCy, t });
      }
    }
    touchEnd(s, out, cancelled) {
      const tr = this.tracks.get(s.id);
      if (!tr) return;
      tr.x = s.x;
      tr.y = s.y;
      tr.t = s.t;
      if (tr.role !== "nav") {
        this.tracks.delete(s.id);
        if (tr.role === "modifier") this.syncShift(s.t, out);
        return;
      }
      const m = this.mode;
      if (m.kind === "single" && m.id === s.id) {
        this.tracks.delete(s.id);
        switch (m.state) {
          case "pending":
            this.cancelHoldFeedback(m, s.t, out);
            if (!cancelled) this.emitTap(tr, s.t, out);
            break;
          case "pan":
            this.endPan(s.t, out, !cancelled);
            break;
          case "drag":
            out.push({ type: "release", button: 0, x: s.x, y: s.y, t: s.t, clickCount: 1, source: "touch" });
            break;
          case "held":
            break;
        }
        this.toIdle();
        return;
      }
      if (m.kind === "multi") {
        this.multiEnd(m, tr, s.t, out, cancelled);
        return;
      }
      this.tracks.delete(s.id);
    }
    multiEnd(m, tr, t, out, cancelled) {
      if (m.state === "pending") {
        const navs = this.navTracks();
        const moved = navs.some((n) => dist(n.startX, n.startY, n.x, n.y) > this.cfg.slop);
        if (!cancelled && !moved && t - m.startT <= this.cfg.multiTapTime) {
          const c = centroid(navs);
          const name = m.count === 2 ? "undo" : m.count === 3 ? "redo" : "toggleUI";
          out.push({ type: "command", name, x: c.x, y: c.y, t });
        }
        this.tracks.delete(tr.id);
        this.toIdle();
        return;
      }
      if (m.state === "panzoom") {
        this.tracks.delete(tr.id);
        this.endZoom(m, t, out, !cancelled);
        const rest = this.navTracks();
        const r = rest[0];
        if (rest.length === 1 && r && !cancelled) {
          this.mode = { kind: "single", id: r.id, state: "pan", holdShown: false, buffer: [], lastX: r.x, lastY: r.y };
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
    toIdle() {
      for (const tr of this.tracks.values()) if (tr.role === "nav") tr.role = "ignored";
      this.mode = { kind: "idle" };
    }
    emitTap(tr, t, out) {
      const clickCount = this.nextClickCount(this.lastTap, tr.startX, tr.startY, tr.startT);
      out.push({ type: "press", button: 0, x: tr.startX, y: tr.startY, t, clickCount, source: "touch" });
      out.push({ type: "release", button: 0, x: tr.startX, y: tr.startY, t, clickCount, source: "touch" });
      this.lastTap = { t, x: tr.startX, y: tr.startY, count: clickCount };
    }
    cancelHoldFeedback(m, t, out) {
      if (!m.holdShown) return;
      m.holdShown = false;
      const tr = this.tracks.get(m.id);
      out.push(this.feedback("holdCancel", tr?.startX ?? 0, tr?.startY ?? 0, t, "touch"));
    }
    // MARK: Pan
    /** `startT` is when the fingers first landed, so catching up the slop doesn't look like a fast flick. */
    beginPan(x, y, t, out, startT = t) {
      if (this.panActive) return;
      this.panActive = true;
      this.panX = x;
      this.panY = y;
      this.panOffsetX = 0;
      this.panOffsetY = 0;
      this.panSamples = [{ t: Math.min(startT, t), x: 0, y: 0 }];
      out.push({ type: "pan", phase: "begin", x, y, dx: 0, dy: 0, t });
    }
    panBy(dx, dy, x, y, t, out) {
      if (!this.panActive) this.beginPan(x, y, t, out);
      this.panOffsetX += dx;
      this.panOffsetY += dy;
      this.panX = x;
      this.panY = y;
      this.panSamples.push({ t, x: this.panOffsetX, y: this.panOffsetY });
      while (this.panSamples.length > 2 && t - (this.panSamples[0]?.t ?? t) > VELOCITY_WINDOW_MS) this.panSamples.shift();
      if (dx !== 0 || dy !== 0) out.push({ type: "pan", phase: "change", x, y, dx, dy, t });
    }
    endPan(t, out, allowMomentum) {
      if (!this.panActive) return;
      this.panActive = false;
      out.push({ type: "pan", phase: "end", x: this.panX, y: this.panY, dx: 0, dy: 0, t });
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
    panVelocity(t) {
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
    handlePen(s, out) {
      switch (s.phase) {
        case "hover":
          if (!this.pen) out.push({ type: "hover", x: s.x, y: s.y, t: s.t, source: "pen" });
          return;
        case "down":
          this.penDown(s, out);
          return;
        case "move":
          if (!this.pen) {
            out.push({ type: "hover", x: s.x, y: s.y, t: s.t, source: "pen" });
            return;
          }
          this.penMove(this.pen, s, out);
          return;
        case "up":
          this.penEnd(s, out, false);
          return;
        case "cancel":
          this.penEnd(s, out, true);
          return;
      }
    }
    penDown(s, out) {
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
        hold: this.cfg.penHoldDelay > 0 ? "pending" : "off",
        clickCount
      };
      out.push({ type: "press", button: 0, x: s.x, y: s.y, t: s.t, clickCount, source: "pen", ...penData(s) });
    }
    penMove(p, s, out) {
      p.x = s.x;
      p.y = s.y;
      if (p.hold === "fired") return;
      if (!p.moved && dist(p.startX, p.startY, s.x, s.y) > this.cfg.penHoldSlop) {
        p.moved = true;
        if (p.hold === "shown") out.push(this.feedback("holdCancel", p.startX, p.startY, s.t, "pen"));
        p.hold = "off";
      }
      out.push({ type: "drag", x: s.x, y: s.y, t: s.t, source: "pen", ...penData(s) });
    }
    penEnd(s, out, cancelled) {
      const p = this.pen;
      if (!p) return;
      this.pen = null;
      if (p.hold === "shown") out.push(this.feedback("holdCancel", p.startX, p.startY, s.t, "pen"));
      if (p.hold === "fired") {
        this.lastPenTap = null;
        return;
      }
      out.push({ type: "release", button: 0, x: s.x, y: s.y, t: s.t, clickCount: p.clickCount, source: "pen" });
      this.lastPenTap = !cancelled && !p.moved ? { t: s.t, x: p.startX, y: p.startY, count: p.clickCount } : null;
    }
    /** The Pencil touched down: finger gestures in progress stop, a finger waiting to be classified becomes Shift. */
    yieldToPen(t, out) {
      const m = this.mode;
      if (m.kind === "single") {
        const tr = this.tracks.get(m.id);
        switch (m.state) {
          case "pending":
            this.cancelHoldFeedback(m, t, out);
            if (tr) tr.role = this.cfg.restingFingerShift ? "modifier" : "ignored";
            break;
          case "pan":
            this.endPan(t, out, false);
            break;
          case "drag":
            if (tr) out.push({ type: "release", button: 0, x: tr.x, y: tr.y, t, clickCount: 1, source: "touch" });
            break;
          case "held":
            break;
        }
      } else if (m.kind === "multi" && m.state === "panzoom") {
        this.endZoom(m, t, out, false);
        this.endPan(t, out, false);
      }
      this.toIdle();
      this.syncShift(t, out);
    }
    // MARK: Helpers
    navTracks() {
      const out = [];
      for (const tr of this.tracks.values()) if (tr.role === "nav") out.push(tr);
      return out;
    }
    isPalm(s) {
      return this.cfg.palmSize > 0 && Math.max(s.width ?? 0, s.height ?? 0) > this.cfg.palmSize;
    }
    repeatCommand(count) {
      if (count === 2) return "undo";
      if (count === 3) return "redo";
      return null;
    }
    nextClickCount(last, x, y, t) {
      if (last && t - last.t <= this.cfg.doubleTapTime && dist(last.x, last.y, x, y) <= this.cfg.doubleTapDistance) {
        return Math.min(last.count + 1, 3);
      }
      return 1;
    }
    syncShift(t, out) {
      let want = false;
      if (this.cfg.restingFingerShift) {
        for (const tr of this.tracks.values()) {
          if (tr.role === "modifier") {
            want = true;
            break;
          }
        }
      }
      if (want !== this.shiftDown) {
        this.shiftDown = want;
        out.push({ type: "modifier", key: "shift", down: want, t });
      }
    }
    feedback(kind, x, y, t, source, duration = 0) {
      return { type: "feedback", kind, x, y, t, source, duration };
    }
  };

  // src/keyboard.ts
  var TEXT_ENTRY = 'input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]';
  var NON_TEXT_INPUTS = /* @__PURE__ */ new Set(["button", "checkbox", "radio", "range", "color", "file", "image", "reset", "submit", "hidden"]);
  function textEntryOf(target) {
    if (!(target instanceof Element)) return null;
    const el = target.closest(TEXT_ENTRY);
    if (!(el instanceof HTMLElement)) return null;
    if (el instanceof HTMLInputElement && NON_TEXT_INPUTS.has(el.type)) return null;
    return el;
  }
  function deepActiveElement() {
    let el = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    return el;
  }
  function looksHidden(el) {
    const r = el.getBoundingClientRect();
    if (r.width <= 2 || r.height <= 2) return true;
    if (r.right <= 0 || r.bottom <= 0 || r.left >= innerWidth || r.top >= innerHeight) return true;
    const style = getComputedStyle(el);
    if (style.visibility === "hidden" || style.display === "none") return true;
    return Number.parseFloat(style.opacity) < 0.05;
  }
  function describeElement(el) {
    const tag = el.tagName.toLowerCase();
    const id = el.id ? `#${el.id}` : "";
    const classes = typeof el.className === "string" ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 3) : [];
    const cls = classes.length ? `.${classes.join(".")}` : "";
    const type = el instanceof HTMLInputElement ? `[type=${el.type}]` : "";
    const mode = el.getAttribute("inputmode");
    const r = el.getBoundingClientRect();
    const where = `${Math.round(r.width)}×${Math.round(r.height)} at ${Math.round(r.left)},${Math.round(r.top)}`;
    return `${tag}${id}${cls}${type}${mode !== null ? `[inputmode=${mode}]` : ""} ${where}`;
  }
  function focusState(px, py) {
    const el = textEntryOf(deepActiveElement());
    const r = el?.getBoundingClientRect();
    let value = "";
    let selectionStart = null;
    let selectionEnd = null;
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      value = el.value;
      try {
        selectionStart = el.selectionStart;
        selectionEnd = el.selectionEnd;
      } catch {
      }
    } else if (el) {
      value = el.textContent ?? "";
    }
    const under = document.elementFromPoint(px, py);
    return {
      el,
      x: r?.left ?? 0,
      y: r?.top ?? 0,
      width: r?.width ?? 0,
      height: r?.height ?? 0,
      value,
      selectionStart,
      selectionEnd,
      cursor: under ? getComputedStyle(under).cursor : ""
    };
  }
  function textEditingSign(before, after) {
    if (!after.el) return null;
    if (after.el !== before.el) return "focus moved to a text input";
    const moved = Math.abs(after.x - before.x) > 2 || Math.abs(after.y - before.y) > 2;
    const resized = Math.abs(after.width - before.width) > 2 || Math.abs(after.height - before.height) > 2;
    if (moved || resized) return "the text input moved";
    if (after.value !== before.value) return "the text input changed";
    if (after.selectionStart !== before.selectionStart || after.selectionEnd !== before.selectionEnd) return "the selection changed";
    if (/\btext\b/.test(after.cursor) && !/\btext\b/.test(before.cursor)) return "a text cursor";
    return null;
  }
  var KeyboardControl = class {
    constructor(policy) {
      this.policy = policy;
    }
    policy;
    /** Inputs whose inputmode attribute was changed, with the original value (null: absent). */
    originals = /* @__PURE__ */ new Map();
    /** The page focused `el` while handling synthetic input. Returns true if the keyboard was kept down. */
    focusedBySyntheticInput(el) {
      if (this.policy() === "system" || !looksHidden(el)) return false;
      this.suppress(el);
      return true;
    }
    /** After a double tap: if it started text editing, let the keyboard come up. Returns the sign, or null. */
    afterDoubleClick(before, after) {
      if (this.policy() !== "auto" || !after.el) return null;
      const sign = textEditingSign(before, after);
      if (sign) this.restore(after.el);
      return sign;
    }
    /** Bring the keyboard up for the focused input. False if no text input is focused. */
    show() {
      const el = textEntryOf(deepActiveElement());
      if (!el) return false;
      const original = this.originals.has(el) ? this.originals.get(el) ?? null : el.getAttribute("inputmode");
      if (!this.originals.has(el)) this.originals.set(el, original);
      if (original === null || original === "none") el.removeAttribute("inputmode");
      else el.setAttribute("inputmode", original);
      el.focus({ preventScroll: true });
      return true;
    }
    /** Put the keyboard away without moving focus (shortcuts and the clipboard keep working). */
    hide() {
      const el = textEntryOf(deepActiveElement());
      if (!el) return false;
      this.suppress(el);
      return true;
    }
    /** Whether the focused input currently has its keyboard kept down by us. */
    isSuppressed(el) {
      return this.originals.has(el) && el.getAttribute("inputmode") === "none";
    }
    /** `el` lost focus: put its attribute back the way the page left it. */
    blurred(el) {
      this.restore(el);
    }
    /** Put every changed input back (the bridge was turned off or the page changed). */
    restoreAll() {
      for (const el of [...this.originals.keys()]) this.restore(el);
    }
    suppress(el) {
      if (!this.originals.has(el)) this.originals.set(el, el.getAttribute("inputmode"));
      if (el.getAttribute("inputmode") !== "none") el.setAttribute("inputmode", "none");
    }
    restore(el) {
      if (!this.originals.has(el)) return false;
      const original = this.originals.get(el) ?? null;
      this.originals.delete(el);
      if (original === null) el.removeAttribute("inputmode");
      else el.setAttribute("inputmode", original);
      return true;
    }
  };

  // src/platform.ts
  function isFigmaPage(loc) {
    if (loc.protocol === "file:") return true;
    return /(^|\.)figma\.com$/.test(loc.hostname);
  }
  var ALWAYS = "(min-width: 0px)";
  var NEVER = "(max-width: 0px)";
  var MAC_MEDIA = [
    [/\(\s*(?:any-)?pointer\s*:\s*fine\s*\)/gi, ALWAYS],
    [/\(\s*(?:any-)?pointer\s*:\s*(?:coarse|none)\s*\)/gi, NEVER],
    [/\(\s*(?:any-)?hover\s*:\s*hover\s*\)/gi, ALWAYS],
    [/\(\s*(?:any-)?hover\s*:\s*none\s*\)/gi, NEVER],
    [/\(\s*(?:any-)?(?:pointer|hover)\s*\)/gi, ALWAYS]
  ];
  function macMediaQuery(query) {
    let out = query;
    for (const [pattern, replacement] of MAC_MEDIA) out = out.replace(pattern, replacement);
    return out;
  }
  function hideTouchSupport() {
    try {
      Object.defineProperty(Navigator.prototype, "maxTouchPoints", { configurable: true, get: () => 0 });
    } catch {
    }
    const handlers = ["ontouchstart", "ontouchmove", "ontouchend", "ontouchcancel"];
    const holders = [window, Window.prototype, Document.prototype, HTMLElement.prototype, Element.prototype];
    for (const holder of holders) {
      for (const name of handlers) {
        try {
          delete holder[name];
        } catch {
        }
      }
    }
    for (const name of ["TouchEvent", "Touch", "TouchList"]) {
      try {
        delete window[name];
      } catch {
      }
    }
    const matchMedia = window.matchMedia;
    if (typeof matchMedia === "function") {
      window.matchMedia = (query) => matchMedia.call(window, macMediaQuery(String(query)));
    }
  }

  // src/runtime.ts
  var VERSION = "0.1.0";
  var COMPAT_WINDOW_MS = 120;
  var STATS_INTERVAL_MS = 500;
  var defaultConfig = {
    enabled: true,
    diagnostics: true,
    hideTouchSupport: true,
    passthroughTextEntry: true,
    keyboard: "auto",
    editorPathPattern: "^/(design|file|board|slides|make|buzz|site)/",
    engine: {},
    dispatch: {}
  };
  var STYLE = `
html:not(.figpad-active) { touch-action: manipulation; }
html.figpad-active, html.figpad-active body {
  touch-action: none !important;
  -webkit-touch-callout: none !important;
  overscroll-behavior: none !important;
}
html.figpad-active canvas { -webkit-user-select: none !important; user-select: none !important; }
html.figpad-active * { -webkit-tap-highlight-color: transparent !important; }
`;
  function mergeConfig(base, patch) {
    if (!patch) return base;
    return {
      ...base,
      ...patch,
      engine: { ...base.engine, ...patch.engine },
      dispatch: { ...base.dispatch, ...patch.dispatch }
    };
  }
  function isTextEntry(target) {
    return textEntryOf(target) !== null;
  }
  function eventTime(e) {
    const now = performance.now();
    const t = e.timeStamp;
    return Number.isFinite(t) && t > 0 && Math.abs(now - t) < 1e4 ? t : now;
  }
  function describe(a) {
    switch (a.type) {
      case "command":
        return `command ${a.name}`;
      case "contextMenu":
        return `right-click (${a.source}) at ${Math.round(a.x)},${Math.round(a.y)}`;
      case "modifier":
        return `shift ${a.down ? "down" : "up"} (resting finger)`;
      default:
        return a.type;
    }
  }
  function start() {
    if (window.__figpad) return;
    let config = mergeConfig(defaultConfig, window.__figpadConfig);
    const post = (message) => {
      const handler = window.webkit?.messageHandlers?.figpad;
      if (handler) {
        try {
          handler.postMessage(message);
        } catch {
        }
        return;
      }
      const log = window.__figpadMessages ??= [];
      log.push(message);
      if (log.length > 500) log.splice(0, log.length - 500);
    };
    const logError = (where, err) => {
      post({ type: "log", level: "error", message: `${where}: ${err instanceof Error ? err.message : String(err)}` });
    };
    if (config.hideTouchSupport && isFigmaPage(location)) hideTouchSupport();
    const engine = new GestureEngine(config.engine);
    const dispatcher = new DomDispatcher(config.dispatch, (name, x, y) => post({ type: "command", name, x, y, vw: innerWidth }));
    installPagePatches(dispatcher);
    const keyboard = new KeyboardControl(() => config.keyboard);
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
      lastKind: ""
    };
    let statsTimer = 0;
    const flushStats = () => {
      if (stats.samples === 0 && stats.actions === 0) return;
      post({ type: "stats", ...stats, intervalMs: STATS_INTERVAL_MS });
      stats.samples = 0;
      stats.hover = 0;
      stats.moves = 0;
      stats.coalesced = 0;
      stats.actions = 0;
      stats.maxHandlerMs = 0;
    };
    const updateStatsTimer = () => {
      const want = config.diagnostics && active;
      if (want && !statsTimer) statsTimer = window.setInterval(flushStats, STATS_INTERVAL_MS);
      if (!want && statsTimer) {
        window.clearInterval(statsTimer);
        statsTimer = 0;
      }
    };
    let tracing = false;
    let trace = [];
    let beforeDoubleTap = null;
    const checkTextEditing = (before, x, y) => {
      const after = focusState(x, y);
      if (!after.el) return;
      const sign = keyboard.afterDoubleClick(before, after);
      if (sign) {
        post({ type: "log", message: `Double tap started text editing (${sign}): keyboard allowed` });
        post({ type: "keyboardWanted" });
        postKeyboardState();
      } else if (config.diagnostics && config.keyboard === "auto") {
        post({ type: "log", message: `Double tap: no sign of text editing in ${describeElement(after.el)}; keyboard stays down` });
      }
    };
    const run = (actions) => {
      for (const a of actions) {
        stats.actions++;
        if (a.type === "press" && a.button === 0 && a.clickCount >= 2) beforeDoubleTap = focusState(a.x, a.y);
        try {
          dispatcher.apply(a);
        } catch (err) {
          logError(a.type, err);
        }
        if (a.type === "release" && a.button === 0 && a.clickCount >= 2 && beforeDoubleTap) {
          const before = beforeDoubleTap;
          beforeDoubleTap = null;
          const { x, y } = a;
          requestAnimationFrame(() => requestAnimationFrame(() => checkTextEditing(before, x, y)));
        }
        if (a.type === "feedback") {
          post({ type: "feedback", kind: a.kind, x: a.x, y: a.y, vw: innerWidth, source: a.source, duration: a.duration });
        } else if (config.diagnostics && (a.type === "contextMenu" || a.type === "command" || a.type === "modifier")) {
          post({ type: "log", message: describe(a) });
        }
      }
    };
    let timer = 0;
    let frame = 0;
    const schedule = () => {
      if (timer) window.clearTimeout(timer);
      if (frame) window.cancelAnimationFrame(frame);
      timer = 0;
      frame = 0;
      const deadline = engine.nextDeadline();
      if (deadline === null) return;
      const fire = () => {
        timer = 0;
        frame = 0;
        run(engine.tick(performance.now()));
        schedule();
      };
      const delay = deadline - performance.now();
      if (delay <= 20) frame = window.requestAnimationFrame(fire);
      else timer = window.setTimeout(fire, delay);
    };
    const feed = (s) => {
      if (tracing) trace.push(s);
      stats.samples++;
      if (s.phase === "hover") stats.hover++;
      if (s.kind === "touch" && s.phase === "down") {
        stats.lastWidth = s.width ?? 0;
        stats.lastHeight = s.height ?? 0;
      }
      if (s.pressure !== void 0 && s.phase !== "hover") stats.lastPressure = s.pressure;
      stats.lastKind = s.kind;
      run(engine.handle(s));
    };
    const resetAll = () => {
      run(engine.reset(performance.now()));
      dispatcher.clear();
      schedule();
    };
    let active = false;
    const computeActive = () => {
      if (!config.enabled) return false;
      if (!isFigmaPage(location)) return false;
      if (location.protocol === "file:") return true;
      try {
        return new RegExp(config.editorPathPattern).test(location.pathname);
      } catch {
        return false;
      }
    };
    const refreshActive = () => {
      const next = computeActive();
      if (next === active) return;
      active = next;
      if (!active) {
        resetAll();
        keyboard.restoreAll();
      }
      document.documentElement?.classList.toggle("figpad-active", active);
      updateStatsTimer();
      post({ type: "active", active, path: location.pathname, vw: innerWidth });
    };
    for (const method of ["pushState", "replaceState"]) {
      const original = history[method];
      history[method] = function(...args) {
        const result = original.apply(this, args);
        refreshActive();
        return result;
      };
    }
    window.addEventListener("popstate", refreshActive);
    window.addEventListener("hashchange", refreshActive);
    window.setInterval(refreshActive, 1e3);
    const passthrough = /* @__PURE__ */ new Set();
    let compatUntil = 0;
    let passthroughCompatUntil = 0;
    const onPointer = (e) => {
      if (!e.isTrusted || !active) return;
      if (e.pointerType !== "touch" && e.pointerType !== "pen") return;
      if (e.type === "pointerdown" && config.passthroughTextEntry && isTextEntry(e.target)) passthrough.add(e.pointerId);
      if (passthrough.has(e.pointerId)) {
        if (e.type === "pointerup" || e.type === "pointercancel") {
          passthrough.delete(e.pointerId);
          passthroughCompatUntil = performance.now() + 600;
        }
        return;
      }
      e.stopImmediatePropagation();
      if (e.cancelable) e.preventDefault();
      const started = performance.now();
      compatUntil = started + COMPAT_WINDOW_MS;
      const kind = e.pointerType === "pen" ? "pen" : "touch";
      const sample = (src, phase) => ({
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
        height: src.height
      });
      try {
        switch (e.type) {
          case "pointerdown":
            feed(sample(e, "down"));
            break;
          case "pointermove": {
            const phase = kind === "pen" && e.buttons === 0 ? "hover" : "move";
            const coalesced = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : [];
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
          case "pointerup":
            feed(sample(e, "up"));
            break;
          case "pointercancel":
            feed(sample(e, "cancel"));
            break;
        }
      } catch (err) {
        logError(e.type, err);
      }
      schedule();
      const handlerMs = performance.now() - started;
      stats.maxHandlerMs = Math.max(stats.maxHandlerMs, handlerMs);
      if (e.type === "pointerdown" && config.diagnostics) {
        post({
          type: "down",
          kind,
          epoch: performance.timeOrigin + started,
          eventEpoch: performance.timeOrigin + eventTime(e),
          handlerMs,
          width: e.width,
          height: e.height,
          pressure: e.pressure
        });
      }
    };
    const swallowPointer = (e) => {
      if (!e.isTrusted || !active) return;
      if (e.pointerType !== "touch" && e.pointerType !== "pen") return;
      if (passthrough.has(e.pointerId)) return;
      e.stopImmediatePropagation();
    };
    const onTouch = (e) => {
      if (!e.isTrusted || !active) return;
      if (config.passthroughTextEntry && Array.from(e.changedTouches).every((t) => isTextEntry(t.target))) return;
      e.stopImmediatePropagation();
      if (e.cancelable) e.preventDefault();
      compatUntil = performance.now() + COMPAT_WINDOW_MS;
    };
    const onGesture = (e) => {
      if (!e.isTrusted || !active) return;
      e.stopImmediatePropagation();
      if (e.cancelable) e.preventDefault();
    };
    const onCompatMouse = (e) => {
      if (!e.isTrusted || !active) return;
      const now = performance.now();
      if (passthrough.size > 0 || now < passthroughCompatUntil) return;
      const pointerType = e.pointerType;
      if (pointerType === "touch" || pointerType === "pen" || now < compatUntil) {
        e.stopImmediatePropagation();
        if (e.cancelable) e.preventDefault();
      }
    };
    const listen = (types, fn, passive) => {
      for (const type of types) window.addEventListener(type, fn, { capture: true, passive });
    };
    listen(["pointerdown", "pointermove", "pointerup", "pointercancel"], onPointer, false);
    listen(["pointerover", "pointerout", "pointerenter", "pointerleave", "gotpointercapture", "lostpointercapture"], swallowPointer, true);
    listen(["touchstart", "touchmove", "touchend", "touchcancel"], onTouch, false);
    listen(["gesturestart", "gesturechange", "gestureend"], onGesture, false);
    listen(
      ["mousedown", "mouseup", "mousemove", "mouseover", "mouseout", "mouseenter", "mouseleave", "click", "dblclick", "contextmenu", "auxclick"],
      onCompatMouse,
      false
    );
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") resetAll();
    });
    let keyboardStateQueued = false;
    const postKeyboardState = () => {
      if (keyboardStateQueued) return;
      keyboardStateQueued = true;
      queueMicrotask(() => {
        keyboardStateQueued = false;
        const el = textEntryOf(document.activeElement);
        post({ type: "keyboardTarget", focused: el !== null, suppressed: el ? keyboard.isSuppressed(el) : false });
      });
    };
    document.addEventListener(
      "focusin",
      (e) => {
        const el = textEntryOf(e.target);
        if (!el) return;
        let note = "";
        if (active && dispatcher.isDispatching()) {
          note = keyboard.focusedBySyntheticInput(el) ? " (hidden, keyboard kept down)" : " (during a tap)";
        }
        if (config.diagnostics) post({ type: "log", message: `Focus: ${describeElement(el)}${note}` });
        postKeyboardState();
      },
      true
    );
    document.addEventListener(
      "focusout",
      (e) => {
        const el = textEntryOf(e.target);
        if (!el) return;
        keyboard.blurred(el);
        postKeyboardState();
      },
      true
    );
    let errorBudget = 10;
    window.setInterval(() => errorBudget = 10, 6e4);
    const reportPageError = (message) => {
      if (!config.diagnostics || errorBudget <= 0) return;
      errorBudget--;
      post({ type: "log", level: "error", message: `Page error: ${message.slice(0, 300)}` });
    };
    window.addEventListener("error", (e) => {
      const where = e.filename ? ` (${e.filename.split("/").pop()}:${e.lineno})` : "";
      reportPageError(`${e.message}${where}`);
    });
    window.addEventListener("unhandledrejection", (e) => {
      const reason = e.reason;
      reportPageError(`unhandled rejection: ${reason instanceof Error ? reason.message : String(reason)}`);
    });
    document.addEventListener(
      "DOMContentLoaded",
      () => {
        if (!config.diagnostics || !isFigmaPage(location)) return;
        const touch = "ontouchstart" in window || navigator.maxTouchPoints > 0 || "TouchEvent" in window;
        const fine = window.matchMedia?.("(pointer: fine)").matches ?? false;
        post({ type: "log", message: `Page sees ${touch ? "a touch screen" : "no touch screen"}, ${fine ? "a mouse" : "no mouse"}` });
      },
      { once: true }
    );
    const installStyle = () => {
      const root = document.documentElement;
      if (!root) return;
      const style = document.createElement("style");
      style.id = "figpad-style";
      style.textContent = STYLE;
      (document.head ?? root).appendChild(style);
      root.classList.toggle("figpad-active", active);
    };
    if (document.documentElement) installStyle();
    else document.addEventListener("DOMContentLoaded", installStyle, { once: true });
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
          type: "trace",
          json: JSON.stringify({
            version: 1,
            createdAt: (/* @__PURE__ */ new Date()).toISOString(),
            userAgent: navigator.userAgent,
            viewport: { width: innerWidth, height: innerHeight, devicePixelRatio },
            engine: engine.config,
            samples: trace
          })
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
      }
    };
    refreshActive();
    post({ type: "ready", version: VERSION, url: location.href, active, vw: innerWidth });
  }
  start();
})();
