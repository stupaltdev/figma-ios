/**
 * The on-screen keyboard and the page's text inputs.
 *
 * Canvas editors keep a hidden text input focused so keyboard shortcuts and the clipboard work.
 * WebKit shows the on-screen keyboard whenever an input gains focus during a touch, so every tap
 * on the canvas would bring it up. Setting inputmode="none" on such an input keeps the keyboard
 * down without changing focus (a hardware keyboard still types into it). The attribute is put back
 * when the keyboard is wanted, which WebKit picks up on the focused element right away.
 */

/** `auto`: keep it down after taps, show it after a double tap into text. `manual`: only on request. `system`: leave it to WebKit. */
export type KeyboardPolicy = 'auto' | 'manual' | 'system';

const TEXT_ENTRY = 'input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]';
const NON_TEXT_INPUTS = new Set(['button', 'checkbox', 'radio', 'range', 'color', 'file', 'image', 'reset', 'submit', 'hidden']);

/** The text field, text area or editable element `target` is in, if any. */
export function textEntryOf(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const el = target.closest(TEXT_ENTRY);
  if (!(el instanceof HTMLElement)) return null;
  if (el instanceof HTMLInputElement && NON_TEXT_INPUTS.has(el.type)) return null;
  return el;
}

/** The focused element, looking inside shadow roots. */
export function deepActiveElement(): Element | null {
  let el: Element | null = document.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return el;
}

/** Inputs no one can see or tap: zero-sized, transparent, hidden or off screen. */
export function looksHidden(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  if (r.width <= 2 || r.height <= 2) return true;
  if (r.right <= 0 || r.bottom <= 0 || r.left >= innerWidth || r.top >= innerHeight) return true;
  const style = getComputedStyle(el);
  if (style.visibility === 'hidden' || style.display === 'none') return true;
  return Number.parseFloat(style.opacity) < 0.05;
}

/** A short description for diagnostics, e.g. `textarea.focus-target 1×1 at -100,0`. */
export function describeElement(el: Element): string {
  const tag = el.tagName.toLowerCase();
  const id = el.id ? `#${el.id}` : '';
  const classes = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 3) : [];
  const cls = classes.length ? `.${classes.join('.')}` : '';
  const type = el instanceof HTMLInputElement ? `[type=${el.type}]` : '';
  const mode = el.getAttribute('inputmode');
  const r = el.getBoundingClientRect();
  const where = `${Math.round(r.width)}×${Math.round(r.height)} at ${Math.round(r.left)},${Math.round(r.top)}`;
  return `${tag}${id}${cls}${type}${mode !== null ? `[inputmode=${mode}]` : ''} ${where}`;
}

export class KeyboardControl {
  /** Inputs whose inputmode attribute was changed, with the original value (null: absent). */
  private readonly originals = new Map<HTMLElement, string | null>();

  constructor(private readonly policy: () => KeyboardPolicy) {}

  /** The page focused `el` while handling synthetic input. Returns true if the keyboard was kept down. */
  focusedBySyntheticInput(el: HTMLElement): boolean {
    if (this.policy() === 'system' || !looksHidden(el)) return false;
    this.suppress(el);
    return true;
  }

  /** After a double click or tap: likely editing text, so let the keyboard come up. */
  afterDoubleClick(): boolean {
    if (this.policy() !== 'auto') return false;
    const el = textEntryOf(deepActiveElement());
    return el ? this.restore(el) : false;
  }

  /** Bring the keyboard up for the focused input. False if no text input is focused. */
  show(): boolean {
    const el = textEntryOf(deepActiveElement());
    if (!el) return false;
    const original = this.originals.has(el) ? this.originals.get(el) ?? null : el.getAttribute('inputmode');
    if (!this.originals.has(el)) this.originals.set(el, original);
    // Use the page's own keyboard type unless it asked for none.
    if (original === null || original === 'none') el.removeAttribute('inputmode');
    else el.setAttribute('inputmode', original);
    // Focusing the focused element changes nothing for the page, but WebKit treats it as a fresh
    // focus: if the input was focused from script with no touch in progress, this lets the app
    // start typing into it.
    el.focus({ preventScroll: true });
    return true;
  }

  /** Put the keyboard away without moving focus (shortcuts and the clipboard keep working). */
  hide(): boolean {
    const el = textEntryOf(deepActiveElement());
    if (!el) return false;
    this.suppress(el);
    return true;
  }

  /** Whether the focused input currently has its keyboard kept down by us. */
  isSuppressed(el: HTMLElement): boolean {
    return this.originals.has(el) && el.getAttribute('inputmode') === 'none';
  }

  /** `el` lost focus: put its attribute back the way the page left it. */
  blurred(el: HTMLElement): void {
    this.restore(el);
  }

  /** Put every changed input back (the bridge was turned off or the page changed). */
  restoreAll(): void {
    for (const el of [...this.originals.keys()]) this.restore(el);
  }

  private suppress(el: HTMLElement): void {
    if (!this.originals.has(el)) this.originals.set(el, el.getAttribute('inputmode'));
    if (el.getAttribute('inputmode') !== 'none') el.setAttribute('inputmode', 'none');
  }

  private restore(el: HTMLElement): boolean {
    if (!this.originals.has(el)) return false;
    const original = this.originals.get(el) ?? null;
    this.originals.delete(el);
    if (original === null) el.removeAttribute('inputmode');
    else el.setAttribute('inputmode', original);
    return true;
  }
}
