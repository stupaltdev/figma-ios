/**
 * Making the page see a Mac. Figma decides between its desktop editor and its touch/mobile code
 * paths by feature-detecting touch support, and the bridge already turns touch into mouse input.
 */

/** Pages the bridge works on: figma.com and its subdomains, and local test pages. */
export function isFigmaPage(loc: { protocol: string; hostname: string }): boolean {
  if (loc.protocol === 'file:') return true;
  return /(^|\.)figma\.com$/.test(loc.hostname);
}

// Media features as a Mac with a mouse reports them, written as queries that are always true or false.
const ALWAYS = '(min-width: 0px)';
const NEVER = '(max-width: 0px)';
const MAC_MEDIA: [RegExp, string][] = [
  [/\(\s*(?:any-)?pointer\s*:\s*fine\s*\)/gi, ALWAYS],
  [/\(\s*(?:any-)?pointer\s*:\s*(?:coarse|none)\s*\)/gi, NEVER],
  [/\(\s*(?:any-)?hover\s*:\s*hover\s*\)/gi, ALWAYS],
  [/\(\s*(?:any-)?hover\s*:\s*none\s*\)/gi, NEVER],
  [/\(\s*(?:any-)?(?:pointer|hover)\s*\)/gi, ALWAYS],
];

/** Rewrites pointer and hover media features in `query` to a Mac's answers. */
export function macMediaQuery(query: string): string {
  let out = query;
  for (const [pattern, replacement] of MAC_MEDIA) out = out.replace(pattern, replacement);
  return out;
}

/** navigator.maxTouchPoints, the ontouch* handlers, the Touch* interfaces and pointer media queries as on a Mac. */
export function hideTouchSupport(): void {
  try {
    Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { configurable: true, get: () => 0 });
  } catch {
    // Not fatal: the page just sees the real value.
  }
  const handlers = ['ontouchstart', 'ontouchmove', 'ontouchend', 'ontouchcancel'];
  const holders: object[] = [window, Window.prototype, Document.prototype, HTMLElement.prototype, Element.prototype];
  for (const holder of holders) {
    for (const name of handlers) {
      try {
        delete (holder as Record<string, unknown>)[name];
      } catch {
        // Non-configurable on this engine; leave it.
      }
    }
  }
  // Safari on a Mac has no touch interfaces at all.
  for (const name of ['TouchEvent', 'Touch', 'TouchList']) {
    try {
      delete (window as unknown as Record<string, unknown>)[name];
    } catch {
      // Leave it.
    }
  }
  const matchMedia = window.matchMedia;
  if (typeof matchMedia === 'function') {
    window.matchMedia = (query: string): MediaQueryList => matchMedia.call(window, macMediaQuery(String(query)));
  }
}
