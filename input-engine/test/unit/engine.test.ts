import { describe, expect, it } from 'vitest';
import { of, Sim } from './sim';

describe('Pencil', () => {
  it('sends the press on contact and the release on lift, with no delay', () => {
    const sim = new Sim();
    sim.down(1, 100, 100, 'pen', { pressure: 0.4 });
    const press = sim.take();
    expect(press).toEqual([expect.objectContaining({ type: 'press', button: 0, x: 100, y: 100, clickCount: 1, source: 'pen', pressure: 0.4 })]);
    sim.wait(40).up(1, 100, 100, 'pen');
    expect(sim.types()).toEqual(['release']);
  });

  it('counts a second tap nearby as a double click', () => {
    const sim = new Sim();
    sim.down(1, 100, 100, 'pen').wait(60).up(1, 100, 100, 'pen');
    sim.wait(120).down(2, 104, 102, 'pen').wait(60).up(2, 104, 102, 'pen');
    const presses = of(sim.take(), 'press');
    expect(presses.map((p) => p.clickCount)).toEqual([1, 2]);
  });

  it('streams every move while drawing and never turns a moving press into a hold', () => {
    const sim = new Sim();
    sim.down(1, 0, 0, 'pen');
    sim.path(1, [0, 0], [200, 0], 800, 40, 'pen');
    sim.up(1, 200, 0, 'pen');
    const actions = sim.take();
    expect(of(actions, 'drag')).toHaveLength(40);
    expect(of(actions, 'contextMenu')).toHaveLength(0);
    expect(of(actions, 'release')).toHaveLength(1);
  });

  it('press and hold: ring, then a click and a right-click at the Pencil tip', () => {
    const sim = new Sim();
    sim.down(1, 50, 60, 'pen');
    sim.take();
    sim.wait(200);
    expect(sim.types()).toEqual(['feedback:holdStart']);
    sim.wait(300);
    const fired = sim.take();
    expect(fired.map((a) => a.type)).toEqual(['feedback', 'release', 'contextMenu']);
    expect(fired[2]).toMatchObject({ type: 'contextMenu', x: 50, y: 60, source: 'pen' });
    sim.wait(100).up(1, 50, 60, 'pen');
    expect(sim.take()).toEqual([]);
  });

  it('a hold that starts moving cancels the ring and stays a drag', () => {
    const sim = new Sim();
    sim.down(1, 50, 60, 'pen').wait(250);
    sim.take();
    sim.move(1, 70, 60, 'pen');
    expect(sim.types()).toEqual(['feedback:holdCancel', 'drag']);
    sim.wait(1000);
    expect(sim.take()).toEqual([]);
  });

  it('hover becomes mouse movement, but not while the Pencil is down', () => {
    const sim = new Sim();
    sim.hover(10, 10).hover(12, 11);
    expect(sim.types()).toEqual(['hover', 'hover']);
    sim.down(1, 12, 11, 'pen').hover(30, 30);
    expect(sim.types()).toEqual(['press']);
  });
});

describe('One finger', () => {
  it('a tap clicks where the finger landed, sent on lift', () => {
    const sim = new Sim();
    sim.down(1, 100, 100);
    expect(sim.take()).toEqual([]);
    sim.wait(80).move(1, 103, 101).up(1, 103, 101);
    const actions = sim.take();
    expect(actions.map((a) => a.type)).toEqual(['press', 'release']);
    expect(actions[0]).toMatchObject({ x: 100, y: 100, clickCount: 1, source: 'touch' });
  });

  it('a quick second tap is a double click', () => {
    const sim = new Sim();
    sim.down(1, 100, 100).wait(60).up(1, 100, 100);
    sim.wait(150).down(2, 105, 98).wait(60).up(2, 105, 98);
    expect(of(sim.take(), 'press').map((p) => p.clickCount)).toEqual([1, 2]);
  });

  it('a drag pans, catching up the movement from before the slop', () => {
    const sim = new Sim({ momentum: false });
    sim.down(1, 100, 100);
    sim.path(1, [100, 100], [100, 300], 400, 20);
    sim.up(1, 100, 300);
    const pans = of(sim.take(), 'pan');
    expect(pans[0]?.phase).toBe('begin');
    expect(pans[pans.length - 1]?.phase).toBe('end');
    const total = pans.reduce((s, p) => s + p.dy, 0);
    expect(total).toBeCloseTo(200);
  });

  it('a flick keeps gliding with momentum that fades out', () => {
    const sim = new Sim();
    sim.down(1, 100, 400);
    sim.path(1, [100, 400], [100, 100], 100, 6);
    sim.up(1, 100, 100);
    sim.take();
    sim.wait(3000);
    const glide = of(sim.take(), 'pan');
    expect(glide.length).toBeGreaterThan(10);
    expect(glide[glide.length - 1]?.phase).toBe('momentumEnd');
    const extra = glide.reduce((s, p) => s + p.dy, 0);
    expect(extra).toBeLessThan(0);
    // Speed was 3 px/ms, so the glide covers about speed × time constant.
    expect(Math.abs(extra)).toBeGreaterThan(800);
    expect(Math.abs(extra)).toBeLessThan(1400);
  });

  it('no momentum when the finger stops before lifting', () => {
    const sim = new Sim();
    sim.down(1, 100, 400);
    sim.path(1, [100, 400], [100, 100], 100, 6);
    sim.wait(120).up(1, 100, 100);
    sim.take();
    sim.wait(1000);
    expect(sim.take()).toEqual([]);
  });

  it('a new touch stops the glide', () => {
    const sim = new Sim();
    sim.down(1, 100, 400);
    sim.path(1, [100, 400], [100, 100], 100, 6);
    sim.up(1, 100, 100);
    sim.wait(50);
    sim.take();
    sim.down(2, 300, 300);
    const pans = of(sim.take(), 'pan');
    expect(pans[pans.length - 1]?.phase).toBe('momentumEnd');
    sim.wait(500);
    expect(of(sim.take(), 'pan')).toEqual([]);
  });

  it('press and hold: ring, haptic cue and a right-click where the finger landed', () => {
    const sim = new Sim();
    sim.down(1, 200, 150);
    sim.wait(200);
    expect(sim.types()).toEqual(['feedback:holdStart']);
    sim.move(1, 204, 152).wait(300);
    const fired = sim.take();
    expect(fired.map((a) => a.type)).toEqual(['feedback', 'contextMenu']);
    expect(fired[1]).toMatchObject({ x: 200, y: 150, source: 'touch' });
    sim.move(1, 260, 150).up(1, 260, 150);
    expect(sim.take()).toEqual([]);
  });

  it('moving during the ring cancels it and pans instead', () => {
    const sim = new Sim();
    sim.down(1, 200, 150).wait(300);
    sim.take();
    sim.move(1, 230, 150);
    expect(sim.types()).toEqual(['feedback:holdCancel', 'pan', 'pan']);
  });

  it('with Touch edits on, a drag replays from the touch point as a mouse drag', () => {
    const sim = new Sim({ touchEdits: true });
    sim.down(1, 10, 10);
    sim.wait(16).move(1, 14, 10);
    sim.wait(16).move(1, 25, 10);
    sim.wait(16).move(1, 40, 10).up(1, 40, 10);
    const actions = sim.take();
    expect(actions.map((a) => a.type)).toEqual(['press', 'drag', 'drag', 'drag', 'release']);
    expect(actions[0]).toMatchObject({ x: 10, y: 10 });
  });

  it('ignores palms', () => {
    const sim = new Sim();
    sim.down(1, 300, 300, 'touch', { width: 140, height: 120 });
    sim.path(1, [300, 300], [380, 360], 200, 10);
    sim.wait(800).up(1, 380, 360);
    expect(sim.take()).toEqual([]);
    // A resting palm doesn't block a finger tap.
    sim.down(2, 300, 300, 'touch', { width: 140, height: 120 });
    sim.down(3, 100, 100).wait(50).up(3, 100, 100);
    expect(sim.types()).toEqual(['press', 'release']);
  });
});

describe('Several fingers', () => {
  it('two-finger tap undoes, three-finger tap redoes, four-finger tap toggles the interface', () => {
    const sim = new Sim();
    sim.down(1, 100, 100).wait(20).down(2, 160, 100).wait(80).up(1, 100, 100).up(2, 160, 100);
    expect(sim.types()).toEqual(['command:undo']);
    sim.wait(300).down(1, 100, 100).down(2, 150, 100).wait(10).down(3, 200, 100).wait(90).up(1, 100, 100).up(2, 150, 100).up(3, 200, 100);
    expect(sim.types()).toEqual(['command:redo']);
    sim.wait(300).down(1, 100, 100).down(2, 150, 100).down(3, 200, 100).down(4, 250, 100).wait(100);
    sim.up(1, 100, 100).up(2, 150, 100).up(3, 200, 100).up(4, 250, 100);
    expect(sim.types()).toEqual(['command:toggleUI']);
  });

  it('holding two fingers keeps undoing until they lift', () => {
    const sim = new Sim();
    sim.down(1, 100, 100).down(2, 160, 100);
    sim.wait(599);
    expect(sim.take()).toEqual([]);
    sim.wait(1 + 180 * 3);
    expect(sim.types()).toEqual(['command:undo', 'command:undo', 'command:undo', 'command:undo']);
    sim.up(1, 100, 100).up(2, 160, 100).wait(1000);
    expect(sim.take()).toEqual([]);
  });

  it('a slow two-finger tap does nothing', () => {
    const sim = new Sim();
    sim.down(1, 100, 100).down(2, 160, 100).wait(450).up(1, 100, 100).up(2, 160, 100);
    expect(sim.take()).toEqual([]);
  });

  it('pinch zooms around the fingers and pans with them', () => {
    const sim = new Sim({ momentum: false, quickPinch: false });
    sim.down(1, 100, 200).down(2, 300, 200);
    // Spread to twice the distance over 400 ms.
    for (let i = 1; i <= 20; i++) {
      sim.wait(20);
      sim.move(1, 100 - i * 5, 200);
      sim.move(2, 300 + i * 5, 200);
    }
    sim.up(1, 0, 200).up(2, 400, 200);
    const actions = sim.take();
    const zooms = of(actions, 'zoom');
    expect(zooms[0]?.phase).toBe('begin');
    expect(zooms[zooms.length - 1]?.phase).toBe('end');
    const total = zooms.filter((z) => z.phase === 'change').reduce((s, z) => s * z.scale, 1);
    expect(total).toBeCloseTo(2, 5);
    // Symmetric spread: the centre doesn't move, so the pan is near zero.
    const panY = of(actions, 'pan').reduce((s, p) => s + p.dx, 0);
    expect(Math.abs(panY)).toBeLessThan(1);
  });

  it('lifting one finger of a pinch carries on panning with the other', () => {
    const sim = new Sim({ momentum: false });
    sim.down(1, 100, 200).down(2, 300, 200);
    sim.path(1, [100, 200], [100, 260], 100, 5);
    sim.path(2, [300, 200], [300, 260], 100, 5);
    sim.up(1, 100, 260);
    sim.take();
    sim.path(2, [300, 260], [300, 300], 100, 4);
    sim.up(2, 300, 300);
    const pans = of(sim.take(), 'pan');
    expect(pans.filter((p) => p.phase === 'change').reduce((s, p) => s + p.dy, 0)).toBeCloseTo(40);
    expect(pans[pans.length - 1]?.phase).toBe('end');
  });

  it('a quick pinch in zooms to fit', () => {
    const sim = new Sim({ momentum: false });
    sim.down(1, 0, 200).down(2, 400, 200);
    sim.path(1, [0, 200], [150, 200], 120, 6);
    sim.path(2, [400, 200], [250, 200], 120, 6);
    sim.up(1, 150, 200).up(2, 250, 200);
    expect(of(sim.take(), 'command').map((c) => c.name)).toEqual(['zoomToFit']);
  });

  it('three-finger swipe down opens the Edit menu', () => {
    const sim = new Sim();
    sim.down(1, 100, 100).down(2, 150, 100).down(3, 200, 100);
    for (let i = 1; i <= 8; i++) {
      sim.wait(16);
      sim.move(1, 100, 100 + i * 10).move(2, 150, 100 + i * 10).move(3, 200, 100 + i * 10);
    }
    sim.up(1, 100, 180).up(2, 150, 180).up(3, 200, 180);
    expect(of(sim.take(), 'command').map((c) => c.name)).toEqual(['editMenu']);
  });
});

describe('Pencil and fingers together', () => {
  it('a finger resting when the Pencil lands becomes Shift, and never turns into a right-click', () => {
    const sim = new Sim();
    sim.down(1, 600, 400).wait(100);
    sim.down(9, 100, 100, 'pen');
    expect(sim.types()).toEqual(['modifier', 'press']);
    sim.path(9, [100, 100], [200, 160], 300, 10, 'pen');
    sim.up(9, 200, 160, 'pen');
    sim.wait(1000);
    const actions = sim.take();
    expect(of(actions, 'contextMenu')).toHaveLength(0);
    sim.up(1, 600, 400);
    expect(sim.take()).toEqual([expect.objectContaining({ type: 'modifier', down: false })]);
  });

  it('a finger landing while the Pencil draws holds Shift until it lifts', () => {
    const sim = new Sim();
    sim.down(9, 100, 100, 'pen').move(9, 120, 100, 'pen');
    sim.take();
    sim.down(1, 600, 400);
    expect(sim.take()).toEqual([expect.objectContaining({ type: 'modifier', down: true })]);
    sim.move(1, 650, 450).up(1, 650, 450);
    expect(sim.take()).toEqual([expect.objectContaining({ type: 'modifier', down: false })]);
  });

  it('the Pencil landing ends a finger pan without momentum', () => {
    const sim = new Sim();
    sim.down(1, 100, 400);
    sim.path(1, [100, 400], [100, 100], 100, 6);
    sim.take();
    sim.down(9, 300, 300, 'pen');
    expect(sim.types()).toEqual(['pan', 'press']);
    sim.up(1, 100, 100);
    expect(sim.types()).toEqual([]);
    sim.wait(50).up(9, 300, 300, 'pen').wait(500);
    expect(sim.types()).toEqual(['release']);
  });
});

describe('Timing', () => {
  it('asks for no ticks when nothing is pending', () => {
    const sim = new Sim();
    expect(sim.engine.nextDeadline()).toBeNull();
    sim.down(1, 0, 0);
    expect(sim.engine.nextDeadline()).toBe(180);
    sim.up(1, 0, 0);
    expect(sim.engine.nextDeadline()).toBeNull();
  });

  it('reset releases a Pencil that is still down', () => {
    const sim = new Sim();
    sim.down(9, 10, 10, 'pen');
    sim.take();
    expect(sim.engine.reset(100).map((a) => a.type)).toEqual(['release']);
    expect(sim.engine.nextDeadline()).toBeNull();
  });
});
