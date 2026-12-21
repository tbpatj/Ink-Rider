// Geometry every object kind shares: a leaf module (it imports nothing of the
// objects), so track/objects.ts and track/gadgets.ts can both build on it
// without a cycle. Closed forms only: nothing is integrated.
import type { Vec } from '../util/math';

export const TAU = Math.PI * 2;

/** Anything with two points: an object. */
export interface TwoPoints { x1: number; y1: number; x2: number; y2: number }

/** a to b's length. */
export const len = (o: TwoPoints): number => Math.hypot(o.x2 - o.x1, o.y2 - o.y1);

/** a to b as a unit vector (straight up if b = a). */
export function dirAB(o: TwoPoints): Vec {
  const dx = o.x2 - o.x1, dy = o.y2 - o.y1, l = Math.hypot(dx, dy);
  return l < 1 ? { x: 0, y: -1 } : { x: dx / l, y: dy / l };
}

/** 0 → 1 → 0 over `period`, eased at both ends. */
export function pingPong(t: number, period: number): number {
  const u = (((t / period) % 1) + 1) % 1, tri = u < 0.5 ? u * 2 : 2 - u * 2;
  return (1 - Math.cos(Math.PI * tri)) / 2;
}

/** 0 → 1, eased at both ends (k clamped to 0..1). */
export const ease = (k: number): number => { const u = k <= 0 ? 0 : k >= 1 ? 1 : k; return u * u * (3 - 2 * u); };

/**
 * A slab (a platform, a swing, a gondola floor, a plank) of width w centred
 * at c, tilted by `tilt` (clockwise on screen): its two ends, for the
 * physics, balls and missiles, and the drawing alike.
 */
export function slabEnds(c: Vec, w: number, tilt: number): [number, number, number, number] {
  const hx = Math.cos(tilt) * w / 2, hy = Math.sin(tilt) * w / 2;
  return [c.x - hx, c.y - hy, c.x + hx, c.y + hy];
}

/** "Up", turned clockwise by `rot` radians: a unit vector. */
export const upTurned = (rot: number): Vec => ({ x: Math.sin(rot), y: -Math.cos(rot) });

/** Points round a circle, for reach. */
export const ring = (c: Vec, r: number, n = 8): Vec[] => Array.from({ length: n }, (_, i) => ({ x: c.x + Math.cos((i / n) * TAU) * r, y: c.y + Math.sin((i / n) * TAU) * r }));

/** The farthest of some points from a, and b, plus `pad`: a radius round a that holds the object. */
export function radiusRound(o: TwoPoints, pts: Vec[], pad: number): number {
  let r = len(o);
  for (const q of pts) r = Math.max(r, Math.hypot(q.x - o.x1, q.y - o.y1));
  return r + pad;
}
