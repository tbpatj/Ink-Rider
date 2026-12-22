// What the runner's tests share: a track put down, a runner on it, keys held
// for a while, and what it did.
import { createRide, fields, movers, NO_KEYS, step, traps, type Controls, type Ride } from '../../src/physics/body';
import { DT, G } from '../../src/physics/constants';
import { newRun, pressJump, stepRunner } from '../../src/character/controller';
import type { Run } from '../../src/character/state';
import { addSeg, segs, removeSeg } from '../../src/track/track';
import { addObj, clearObjs } from '../../src/track/objects';
import type { LineTypeId } from '../../src/track/lineTypes';
import { station, type CourseObj, type CourseSeg, type Pt } from '../playground/course';

export const expect = (ok: boolean, what: string): void => { if (!ok) throw new Error(`expected ${what}`); };
export const near = (a: number, b: number, tol: number, what: string): void => expect(Math.abs(a - b) <= tol, `${what}: ${b} ± ${tol}, got ${a.toFixed(2)}`);

let id = 0;
export function clear(): void {
  for (const k of [...segs.keys()]) removeSeg(k);
  clearObjs();
  movers.n = 0; fields.n = 0;
  movers.onTouch = () => {}; traps.touch = () => {}; traps.now = 0;
}
export function put(list: CourseSeg[], turn = 0): void {
  const c = Math.cos(turn), s = Math.sin(turn);
  for (const q of list) addSeg({ id: `t${id++}`, by: 'test', x1: q.x1 * c - q.y1 * s, y1: q.x1 * s + q.y1 * c, x2: q.x2 * c - q.y2 * s, y2: q.x2 * s + q.y2 * c, type: q.type });
}
export const line = (pts: Pt[], type: LineTypeId = 'n'): CourseSeg[] => pts.slice(1).map((p, i) => ({ x1: pts[i][0], y1: pts[i][1], x2: p[0], y2: p[1], type }));
export function putObjs(list: CourseObj[]): void {
  for (const o of list) addObj({ id: `o${id++}`, by: 'test', kind: o.kind, x1: o.x1, y1: o.y1, x2: o.x2, y2: o.y2, ...(o.p ? { p: o.p } : {}) } as Parameters<typeof addObj>[0], false);
}

/** One letter a key: l r d (down) j (jump, pressed when it starts) . (nothing). */
export type Keys = string;

export class Sim {
  b: Ride;
  s: Run;
  crashed: string | null = null;
  /** Before each step (the objects' parts). */
  before: ((b: Ride) => void) | null = null;
  constructor(x: number, y: number, readonly turn = 0) {
    const c = Math.cos(turn), s = Math.sin(turn);
    this.b = createRide('runner', { x: x * c - y * s, y: x * s + y * c, gx: -G * s, gy: G * c }, false, 0);
    this.s = this.b.run = newRun(this.b);
  }
  private last = '';
  /** Hold `keys` for `t` seconds, calling `each` after every step; it stops early if `each` returns true. */
  run(keys: Keys, t: number, each?: (s: Run, b: Ride) => boolean | void): this {
    if (keys.includes('j') && !this.last.includes('j')) pressJump(this.b);
    this.last = keys;
    const k: Controls = { ...NO_KEYS, left: keys.includes('l'), right: keys.includes('r'), brake: keys.includes('d'), jump: keys.includes('j') };
    for (let i = Math.round(t / DT); i > 0; i--) {
      this.before?.(this.b);
      this.s.rx = Math.cos(this.turn); this.s.ry = Math.sin(this.turn);
      traps.now += DT * 1000;
      if (this.b.crashed) step(this.b, k, () => {});
      else stepRunner(this.b, k, (_b, why) => { this.crashed ??= why; });
      if (![this.s.x, this.s.y, this.s.vx, this.s.vy, this.s.gs].every(Number.isFinite)) throw new Error('expected numbers, got NaN');
      if (each?.(this.s, this.b)) break;
    }
    return this;
  }
  /** Press jump (letting go first if it was held) with these keys for t. */
  jump(keys: Keys, t: number, each?: (s: Run, b: Ride) => boolean | void): this { this.last = ''; return this.run(keys + 'j', t, each); }
  /** Our place in the track's own turn. */
  at(): { x: number; y: number } { const c = Math.cos(this.turn), s = Math.sin(this.turn); return { x: this.s.x * c + this.s.y * s, y: -this.s.x * s + this.s.y * c }; }
  get v(): number { return Math.hypot(this.s.vx, this.s.vy); }
}

/** A course station, moved so its floor is y = 0, with a runner at (x, y). */
export function on(name: string, x = -150, turn = 0, y = 0): Sim {
  clear();
  const st = station(name), move = <T extends { y1: number; y2: number }>(q: T): T => ({ ...q, y1: q.y1 - st.y, y2: q.y2 - st.y });
  put(st.segs.map(move), turn);
  putObjs(st.objs.map(move));
  return new Sim(x, y, turn);
}
export function flat(list: CourseSeg[], x = 0, y = 0, turn = 0): Sim { clear(); put(list, turn); return new Sim(x, y, turn); }

/** A line of what happened each `every` seconds, for looking at a run. */
export function trace(every = 0.05): (s: Run, b: Ride) => void {
  let n = 0;
  const k = Math.round(every / DT);
  return (s, b) => { if (n++ % k === 0) console.log(b.t.toFixed(2), s.mode, s.x.toFixed(1), s.y.toFixed(1), 'v', s.vx.toFixed(0), s.vy.toFixed(0), 'gs', s.gs.toFixed(0), 'n', s.nx.toFixed(2), s.ny.toFixed(2), 'u', s.ux.toFixed(2), s.uy.toFixed(2), s.crouch ? 'C' : '', s.slide ? 'S' : '', s.sliding ? 'W' : '', s.lofted ? 'L' : '', s.ev); };
}
