// Finding an edge to hang from: the end of something flat enough to stand on,
// between the chest and just over the head, a little way ahead. Works on a
// box's corner, a single floating line's end and a platform's alike. The bare
// tip of a wall isn't one: there's nothing to stand on.
import { SEG } from '../physics/body';
import type { Seg } from '../track/track';
import type { Run } from './state';
import { blocked, crosses, kills, knocks, ray, rayHit, soft } from './world';

/** The edge found by the last findLedge that found one. */
export const ledge = { x: 0, y: 0, nx: 0, ny: 0, seg: null as Seg | null, mover: false, /** Which moving thing (Mover.src, part). */ src: '', part: 0, /** How far it moves this step, px. */ vx: 0, vy: 0 };

/** How far ahead (from the foot's centre) we look for its top, and from how far up down to where. */
const OUT = 21, FROM = 58, TO = 22;
/** Flat enough to pull up on to (cosine from up). */
const FLAT = Math.cos((40 * Math.PI) / 180);

/** The top of what's `out` px ahead: how far down from FROM, or Infinity. */
const top = (s: Run, bx: number, by: number, hx: number, hy: number, out: number, max: number): number =>
  ray(bx + hx * out, by + hy * out, -s.ex, -s.ey, max);

/** Is there an edge to grab on `side` (along the level (hx, hy))? Into `ledge`. */
export function findLedge(s: Run, side: number, hx0: number, hy0: number): boolean {
  const hx = hx0 * side, hy = hy0 * side, bx = s.x + s.ex * FROM, by = s.y + s.ey * FROM;
  let d = top(s, bx, by, hx, hy, OUT, FROM - TO);
  if (d === Infinity || rayHit.bouncy || soft(rayHit) || kills(rayHit) || knocks(rayHit)) return false;
  const nx = rayHit.nx, ny = rayHit.ny, seg = rayHit.seg, mover = !!rayHit.mover, src = rayHit.mover?.src ?? '', part = rayHit.mover?.part ?? 0, vx = rayHit.vx, vy = rayHit.vy;
  // A platform's ends are round: they stick out past its top by half its thickness. We hang clear of that.
  const round = rayHit.mover?.shape === SEG ? Math.max(0, rayHit.mover.th - 2) : 0;
  if (nx * s.ex + ny * s.ey < FLAT) return false;
  // Back towards us to its edge.
  let out = OUT, edge = false;
  for (; out > 3; out -= 1.5) {
    const e = top(s, bx, by, hx, hy, out - 1.5, FROM - TO + 12);
    if (e > d + 5) { edge = true; break; }
    d = e;
  }
  if (!edge) return false;
  const x = bx + hx * (out - round) - s.ex * d, y = by + hy * (out - round) - s.ey * d;
  // Room on top (crouched), and nothing between our head and the edge.
  const cx = x + hx * 11 + nx * 11.5, cy = y + hy * 11 + ny * 11.5;
  if (blocked(cx, cy, 11, 1.5) || blocked(cx + s.ex * 13, cy + s.ey * 13, 8, 1)) return false;
  if (crosses(s.x + s.ux * 39, s.y + s.uy * 39, x - hx * 3 + s.ex * 4, y - hy * 3 + s.ey * 4)) return false;
  // And nothing standing between the hanging side and the top: where a wall comes down on the end of a floor, that floor is behind it.
  for (const up of [2, 13, 20]) {
    if (crosses(x - hx * 4 + s.ex * up, y - hy * 4 + s.ey * up, cx + s.ex * (up - 2), cy + s.ey * (up - 2))) return false;
  }
  ledge.x = x; ledge.y = y; ledge.nx = nx; ledge.ny = ny; ledge.seg = seg; ledge.mover = mover; ledge.src = src; ledge.part = part; ledge.vx = vx; ledge.vy = vy;
  return true;
}
