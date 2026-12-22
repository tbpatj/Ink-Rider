// What an animation needs to know of a runner, and nothing more: read off our
// own ride (lookOf), or sent with a pose for the others to draw us by.
import type { Ride } from '../../physics/body';
import { MIDDLE } from '../controller';
import type { Ev } from '../state';
import { TUNE } from '../tuning';

/** What it's doing. The order is what goes over the wire: add at the end. */
export const STATES = ['loco', 'skid', 'crouch', 'slide', 'roll', 'push', 'air', 'wall', 'hang', 'climb', 'swim'] as const;
export type St = (typeof STATES)[number];
const EVS: readonly Ev[] = ['', 'jump', 'land', 'walljump', 'bounce', 'bump', 'grab'];

export interface Look {
  st: St;
  /** Speed the way it faces, and up (against gravity), px/s. */
  fwd: number;
  up: number;
  /** The ground's slope the way it faces, degrees, + uphill (on the ground). */
  slope: number;
  /** How many things have happened (0..255, round again), the last one, and how hard, px/s. */
  n: number;
  ev: Ev;
  v: number;
  /** Run.hop: kerbs so far, px. Ours only (others' poses come smoothed). */
  hop: number;
  /** Held still by ice. */
  frozen: boolean;
}

export const STILL: Look = { st: 'loco', fwd: 0, up: 0, slope: 0, n: 0, ev: '', v: 0, hop: 0, frozen: false };

/** How our runner looks now, into `o`. */
export function lookOf(b: Ride, o: Look): Look {
  const s = b.run;
  if (!s) return Object.assign(o, STILL);
  const ground = s.mode === 'ground', steep = Math.asin(Math.max(-1, Math.min(1, s.sx * s.ey - s.sy * s.ex))) * (180 / Math.PI);
  o.fwd = (ground ? s.gs : s.vx * -s.ey + s.vy * s.ex) * b.dir;
  o.up = s.vx * s.ex + s.vy * s.ey;
  o.slope = ground ? steep * b.dir : 0;
  o.n = s.evN & 255; o.ev = s.ev; o.v = s.evV;
  o.hop = s.hop;
  o.frozen = b.damp > 0;
  o.st = s.mode === 'hang' ? 'hang' : s.mode === 'climb' ? 'climb'
    : ground ? (s.roll ? 'roll' : s.slide ? 'slide' : s.want && s.gs * s.want < (o.st === 'skid' ? -20 : -120) ? 'skid' : s.crouch ? 'crouch' : s.want && Math.abs(s.gs) < 330 && s.pushT > 0.08 ? 'push' : 'loco')
    : Math.abs(b.gHere) < 0.15 ? 'swim' : s.sliding ? 'wall'
    // Still rising, pressed against a wall: it scrambles up it (not in the moment after a wall jump).
    : o.up > 0 && s.calm <= 0 && s.want === -s.wall && s.wallT === TUNE.wallCoyote ? 'push' : 'air';
  return o;
}

/** The body's place for the drawing, from any three points in the runner's order (left foot, right foot, head). */
export function bodyAt(pts: readonly { x: number; y: number }[], o: { x: number; y: number; ux: number; uy: number }): typeof o {
  const [l, r, h] = pts, x = (l.x + r.x) / 2, y = (l.y + r.y) / 2, dx = h.x - x, dy = h.y - y, d = Math.hypot(dx, dy) || 1;
  o.x = x; o.y = y; o.ux = dx / d; o.uy = dy / d;
  return o;
}
export { MIDDLE };

/** For the wire: whole numbers. */
export const lookWire = (l: Look): number[] =>
  [STATES.indexOf(l.st), Math.round(l.fwd / 10), Math.round(l.up / 10), Math.round(l.slope), l.n, Math.max(0, EVS.indexOf(l.ev)), Math.round(l.v / 10), l.frozen ? 1 : 0];

/** A look off the wire, or null if it isn't one. */
export function readLook(a: unknown): Look | null {
  if (!Array.isArray(a) || a.length !== 8 || !a.every((v) => Number.isFinite(v))) return null;
  const [st, fwd, up, slope, n, ev, v, ice] = a as number[], cl = (x: number, m: number): number => Math.max(-m, Math.min(m, x));
  if (!STATES[st]) return null;
  return { st: STATES[st], fwd: cl(fwd, 300) * 10, up: cl(up, 300) * 10, slope: cl(slope, 90), n: n & 255, ev: EVS[ev] ?? '', v: cl(v, 300) * 10, hop: 0, frozen: !!ice };
}
