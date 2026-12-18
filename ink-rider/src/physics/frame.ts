import type { Vec } from '../util/math';
import type { VehicleDef } from './vehicles';

/** A vehicle's drawing space, mapped onto the world. */
export interface DrawFrame {
  /** A point in drawing space (y up) to the world. */
  Q: (x: number, y: number) => Vec;
  /** A direction in drawing space to the world. */
  V: (x: number, y: number) => Vec;
  /** -1 when the drawing is mirrored. */
  flip: number;
  fwd: Vec;
  up: Vec;
}

/**
 * A vehicle's drawing space: Q(x, y) turns a point given like the vehicle's
 * own points (but with y up) into the world, following points i and j (the
 * wheels, or the truck's body). Facing backwards mirrors it when def.mirror.
 */
export function frameOf(pts: readonly Vec[], dir: number, def: VehicleDef, i = 0, j = 1): DrawFrame {
  const a = def.pts[i], b = def.pts[j], A = pts[i], B = pts[j];
  const flip = (def.mirror || def.swap) && dir < 0 ? -1 : 1;
  // A swapped vehicle's points sit in their mirror image, so compare with that.
  const sx = def.swap ? flip : 1;
  const th = Math.atan2(B.y - A.y, B.x - A.x) - Math.atan2(b.y - a.y, sx * (b.x - a.x));
  const c = Math.cos(th), s = Math.sin(th);
  const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2, m0x = (a.x + b.x) / 2, m0y = (a.y + b.y) / 2;
  const V = (x: number, y: number): Vec => { const lx = flip * x, ly = -y; return { x: lx * c - ly * s, y: lx * s + ly * c }; };
  const Q = (x: number, y: number): Vec => { const lx = flip * (x - m0x), ly = -y - m0y; return { x: mx + lx * c - ly * s, y: my + lx * s + ly * c }; };
  return { Q, V, flip, fwd: V(1, 0), up: V(0, 1) };
}
