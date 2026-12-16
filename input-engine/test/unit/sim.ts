import { GestureEngine } from '../../src/engine';
import type { Action, EngineConfig, InputSample, PointerKind } from '../../src/types';

/**
 * Drives the engine the way the page runtime does: samples in time order, with `tick`
 * called at every deadline the engine asks for in between.
 */
export class Sim {
  readonly engine: GestureEngine;
  readonly actions: Action[] = [];
  t = 0;

  constructor(config: Partial<EngineConfig> = {}) {
    this.engine = new GestureEngine(config);
  }

  /** Advance time to `t`, firing timers on the way. */
  at(t: number): this {
    for (;;) {
      const d = this.engine.nextDeadline();
      if (d === null || d > t) break;
      this.actions.push(...this.engine.tick(Math.max(d, this.t)));
      this.t = Math.max(d, this.t);
    }
    this.t = Math.max(this.t, t);
    return this;
  }

  wait(ms: number): this {
    return this.at(this.t + ms);
  }

  send(s: Omit<InputSample, 't'> & { t?: number }): this {
    if (s.t !== undefined) this.at(s.t);
    this.actions.push(...this.engine.handle({ ...s, t: this.t }));
    return this;
  }

  down(id: number, x: number, y: number, kind: PointerKind = 'touch', extra: Partial<InputSample> = {}): this {
    return this.send({ id, kind, phase: 'down', x, y, width: kind === 'touch' ? 20 : 1, height: kind === 'touch' ? 20 : 1, ...extra });
  }

  move(id: number, x: number, y: number, kind: PointerKind = 'touch', extra: Partial<InputSample> = {}): this {
    return this.send({ id, kind, phase: 'move', x, y, ...extra });
  }

  up(id: number, x: number, y: number, kind: PointerKind = 'touch'): this {
    return this.send({ id, kind, phase: 'up', x, y });
  }

  hover(x: number, y: number): this {
    return this.send({ id: 99, kind: 'pen', phase: 'hover', x, y });
  }

  /** Move a pointer in `steps` equal steps over `ms` milliseconds. */
  path(id: number, from: [number, number], to: [number, number], ms: number, steps: number, kind: PointerKind = 'touch'): this {
    for (let i = 1; i <= steps; i++) {
      this.wait(ms / steps);
      const k = i / steps;
      this.move(id, from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k, kind);
    }
    return this;
  }

  /** Actions recorded since the last call. */
  take(): Action[] {
    return this.actions.splice(0, this.actions.length);
  }

  types(): string[] {
    return this.take().map((a) => (a.type === 'command' ? `command:${a.name}` : a.type === 'feedback' ? `feedback:${a.kind}` : a.type));
  }
}

export function of<T extends Action['type']>(actions: Action[], type: T): Extract<Action, { type: T }>[] {
  return actions.filter((a): a is Extract<Action, { type: T }> => a.type === type);
}
