/**
 * End-to-end: the built bridge, injected into the bundled test page in Chromium, driven with
 * real (trusted) touch and pen input through the DevTools protocol. WebKit on the iPad differs
 * in details, so this checks the logic and event sequences, not iPad behaviour.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { chromium, type Browser, type BrowserContext, type CDPSession, type Page } from 'playwright';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const resources = path.resolve(here, '../../../WebContent');
const bundle = path.join(resources, 'figpad-bridge.js');
const harnessUrl = pathToFileURL(path.join(resources, 'harness.html')).href;

let browser: Browser;
let context: BrowserContext;
let page: Page;
let cdp: CDPSession;

type Harness = Record<string, number | boolean | string | string[]>;
const harness = (): Promise<Harness> => page.evaluate(() => ({ ...(window as unknown as { __harness: Harness }).__harness }));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function pen(type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', x: number, y: number, pressed: boolean): Promise<void> {
  await cdp.send('Input.dispatchMouseEvent', {
    type,
    x,
    y,
    button: type === 'mouseMoved' && !pressed ? 'none' : 'left',
    buttons: pressed ? 1 : 0,
    clickCount: 1,
    pointerType: 'pen',
    force: pressed ? 0.6 : 0,
  });
}

async function penStroke(from: [number, number], to: [number, number], steps = 12): Promise<void> {
  await pen('mouseMoved', from[0], from[1], false);
  await pen('mousePressed', from[0], from[1], true);
  for (let i = 1; i <= steps; i++) {
    const k = i / steps;
    await pen('mouseMoved', from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k, true);
  }
  await pen('mouseReleased', to[0], to[1], false);
}

type TouchPoint = { x: number; y: number; id: number };
async function touch(type: 'touchStart' | 'touchMove' | 'touchEnd', points: TouchPoint[]): Promise<void> {
  await cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: points.map((p) => ({ x: p.x, y: p.y, id: p.id, radiusX: 5, radiusY: 5, force: 1 })),
  });
}

async function fingerDrag(from: [number, number], to: [number, number], steps = 10): Promise<void> {
  await touch('touchStart', [{ x: from[0], y: from[1], id: 1 }]);
  for (let i = 1; i <= steps; i++) {
    const k = i / steps;
    await touch('touchMove', [{ x: from[0] + (to[0] - from[0]) * k, y: from[1] + (to[1] - from[1]) * k, id: 1 }]);
    await sleep(8);
  }
  await touch('touchEnd', []);
}

async function center(selector: string): Promise<[number, number]> {
  const box = await page.locator(selector).boundingBox();
  if (!box) throw new Error(`no box for ${selector}`);
  return [box.x + box.width / 2, box.y + box.height / 2];
}

beforeAll(async () => {
  browser = await chromium.launch();
  context = await browser.newContext({ viewport: { width: 1133, height: 744 }, hasTouch: true, deviceScaleFactor: 1 });
});

afterAll(async () => {
  await browser?.close();
});

beforeEach(async () => {
  await page?.close();
  page = await context.newPage();
  await page.addInitScript({ path: bundle });
  await page.goto(harnessUrl);
  await page.waitForFunction(() => Boolean(window.__figpad && (window as unknown as { __harness?: unknown }).__harness));
  // Deterministic panning for assertions.
  await page.evaluate(() => window.__figpad?.setConfig({ engine: { momentum: false } }));
  cdp = await context.newCDPSession(page);
});

describe('Pencil', () => {
  it('draws with synthetic mouse events, and no trusted touch or pen event reaches the page', async () => {
    await penStroke([600, 300], [800, 420]);
    const h = await harness();
    expect(h.strokes).toBe(1);
    expect(h.lastPointerType).toBe('mouse');
    expect(h.hovers).toBeGreaterThan(0);
    expect(h.trusted).toBe(0);
  });

  it('a tap clicks and a quick second tap double-clicks', async () => {
    for (let i = 0; i < 2; i++) {
      await pen('mouseMoved', 700, 500, false);
      await pen('mousePressed', 700, 500, true);
      await pen('mouseReleased', 700, 500, false);
      await sleep(60);
    }
    const h = await harness();
    expect(h.clicks).toBe(2);
    expect(h.dblclicks).toBe(1);
  });

  it('press and hold opens the context menu', async () => {
    await pen('mouseMoved', 650, 350, false);
    await pen('mousePressed', 650, 350, true);
    await sleep(750);
    await pen('mouseReleased', 650, 350, false);
    const h = await harness();
    expect(h.contextmenus).toBe(1);
    expect(await page.locator('#menu').isVisible()).toBe(true);
    const messages = await page.evaluate(() => window.__figpadMessages ?? []);
    expect(messages).toContainEqual(expect.objectContaining({ type: 'feedback', kind: 'holdFire', source: 'pen' }));
  });

  it('dragging a control keeps working past its edge (pointer capture)', async () => {
    const [x, y] = await center('#scrub');
    await penStroke([x, y], [x + 400, y], 16);
    const h = await harness();
    expect(h.scrub as number).toBeGreaterThan(150);
    expect(h.strokes).toBe(0);
  });
});

describe('Fingers', () => {
  it('one-finger drag pans the canvas and draws nothing', async () => {
    await fingerDrag([600, 500], [600, 300]);
    const h = await harness();
    expect(h.panY as number).toBeCloseTo(-200, 0);
    expect(h.strokes).toBe(0);
    expect(h.trusted).toBe(0);
  });

  it('pinch zooms', async () => {
    await touch('touchStart', [
      { x: 650, y: 400, id: 1 },
      { x: 750, y: 400, id: 2 },
    ]);
    for (let i = 1; i <= 10; i++) {
      await touch('touchMove', [
        { x: 650 - i * 5, y: 400, id: 1 },
        { x: 750 + i * 5, y: 400, id: 2 },
      ]);
      await sleep(8);
    }
    await touch('touchEnd', []);
    const h = await harness();
    expect(h.zoom as number).toBeCloseTo(2, 1);
  });

  it('two-finger tap undoes the last stroke', async () => {
    await penStroke([600, 300], [700, 300]);
    expect((await harness()).strokes).toBe(1);
    await sleep(400);
    await touch('touchStart', [
      { x: 600, y: 500, id: 1 },
      { x: 680, y: 500, id: 2 },
    ]);
    await sleep(40);
    await touch('touchEnd', []);
    const h = await harness();
    expect(h.undo).toBe(1);
    expect(h.strokes).toBe(0);
  });

  it('press and hold opens the context menu', async () => {
    await touch('touchStart', [{ x: 620, y: 420, id: 1 }]);
    await sleep(750);
    await touch('touchEnd', []);
    expect((await harness()).contextmenus).toBe(1);
  });

  it('a tap on a panel button clicks it', async () => {
    const [x, y] = await center('#tap');
    await touch('touchStart', [{ x, y, id: 1 }]);
    await touch('touchEnd', []);
    expect((await harness()).buttonTaps).toBe(1);
  });

  it('a tap on a text field is left to the browser, so it focuses', async () => {
    const [x, y] = await center('#field');
    await touch('touchStart', [{ x, y, id: 1 }]);
    await touch('touchEnd', []);
    await sleep(50);
    expect((await harness()).inputFocused).toBe(true);
  });

  it('a drag over a panel list scrolls it', async () => {
    const [x, y] = await center('#list');
    await fingerDrag([x, y + 60], [x, y - 100]);
    const h = await harness();
    expect(h.listScroll as number).toBeGreaterThan(100);
    expect(h.panY).toBe(0);
    expect(h.nativeScroll).toBe(0);
  });

  it('a drag over a plain scrolling list scrolls it, though the page ignores the wheel', async () => {
    const [x, y] = await center('#nlist');
    await fingerDrag([x, y + 60], [x, y - 100]);
    const h = await harness();
    expect(h.nativeScroll as number).toBeGreaterThan(100);
    expect(h.listScroll).toBe(0);
    expect(h.panY).toBe(0);
  });

  it('a finger resting on the screen while the Pencil draws holds Shift (straight line)', async () => {
    await touch('touchStart', [{ x: 1000, y: 650, id: 1 }]);
    await sleep(30);
    await penStroke([600, 300], [760, 330]);
    await touch('touchEnd', []);
    const h = await harness();
    expect(h.strokes).toBe(1);
    expect(h.shiftStrokes).toBe(1);
    expect(h.shift).toBe(false);
  });
});
