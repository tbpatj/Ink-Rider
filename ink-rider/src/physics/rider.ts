// Where each rider's hip, feet and hands go on their vehicle (drawing space,
// y up), with limb lengths and which way knees and elbows bend. Shared by the
// drawing and by the crash, which turns these joints into a ragdoll.
import { along, type Vec } from '../util/math';
import type { DrawFrame } from './frame';
import type { VehicleId } from './vehicles';

/** A point that may be a wheel with an angle. */
export interface AnglePoint extends Vec {
  ang: number;
}

export interface RiderPose {
  hip: Vec;
  feet: Vec[];
  hands: Vec[];
  legs?: [number, number];
  arms?: [number, number];
  knee?: Vec;
  elbow?: Vec;
}

export interface Joints {
  neck: Vec;
  sh: Vec;
  hip: Vec;
  feet: Vec[];
  hands: Vec[];
  knees: Vec[];
  elbows: Vec[];
}

/** Two-bone joint: where a knee or elbow goes between a and c, bending towards hint. */
export function ik(a: Vec, c: Vec, l1: number, l2: number, hint: Vec): Vec {
  const dx = c.x - a.x, dy = c.y - a.y, D = Math.hypot(dx, dy) || 1e-6;
  const d = Math.min(D, l1 + l2 - 0.01), ux = dx / D, uy = dy / D;
  const t = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - t * t));
  let nx = -uy, ny = ux;
  if (nx * hint.x + ny * hint.y < 0) { nx = -nx; ny = -ny; }
  return { x: a.x + ux * t + nx * h, y: a.y + uy * t + ny * h };
}

/**
 * The bike's pedals. The cranks turn with the wheels. The drawing space has y
 * up (and may be mirrored), which reverses the turn, so the wheel's angle is
 * negated.
 */
export const pedals = (pts: readonly AnglePoint[], g: DrawFrame): [Vec, Vec] => {
  const a = -g.flip * pts[0].ang * 0.6, cx = Math.cos(a) * 5, cy = Math.sin(a) * 5;
  return [g.Q(1 + cx, 3 + cy), g.Q(1 - cx, 3 - cy)];
};

type RiderFn = (pts: readonly AnglePoint[], g: DrawFrame) => RiderPose;

/** Vehicles with a rider. */
export const RIDER: Partial<Record<VehicleId, RiderFn>> = {
  bike: (pts, g) => ({ hip: g.Q(-8, 27.5), feet: pedals(pts, g), hands: [g.Q(10.5, 31.5), g.Q(11.5, 32)], legs: [15.5, 15], arms: [9.5, 9.5] }),
  scooter: (_pts, g) => ({ hip: g.Q(-2, 37), feet: [g.Q(4, 9), g.Q(-8, 9)], hands: [g.Q(10.5, 45), g.Q(11.5, 45)], legs: [16.5, 16], arms: [9.5, 9.5] }),
  skateboard: (_pts, g) => ({ hip: g.Q(0, 35), feet: [g.Q(9, 10.5), g.Q(-9, 10.5)], hands: [g.Q(16, 41), g.Q(-15, 42)], legs: [15.5, 15], arms: [10, 10], elbow: { x: -g.up.x, y: -g.up.y } }),
  sled: (_pts, g) => ({ hip: g.Q(-7, 10), feet: [g.Q(15, 9), g.Q(13, 9)], hands: [g.Q(13.5, 15), g.Q(12.5, 15.5)], legs: [14, 13.5], arms: [11, 11], knee: g.up }),
  hoverboard: (_pts, g) => ({ hip: g.Q(0, 32), feet: [g.Q(9, 7.5), g.Q(-9, 7.5)], hands: [g.Q(16, 38), g.Q(-15, 39)], legs: [15.5, 15], arms: [10, 10], elbow: { x: -g.up.x, y: -g.up.y } }),
  hoverbike: (_pts, g) => ({ hip: g.Q(-8, 23), feet: [g.Q(3, 10), g.Q(1, 10)], hands: [g.Q(14, 28), g.Q(15, 28.5)], legs: [14, 13.5], arms: [10, 10] }),
  wheelchair: (_pts, g) => ({ hip: g.Q(-7, 18), feet: [g.Q(15.5, -0.5), g.Q(13.5, -0.5)], hands: [g.Q(-15, 10.6), g.Q(-16, 10.6)], legs: [16, 16.5], arms: [15, 14.5], knee: g.V(0.3, 1), elbow: g.V(-1, 0.4) }),
};

/** Every joint of a rider whose head is at H. */
export function riderJoints(g: DrawFrame, H: Vec, r: RiderPose): Joints {
  const legs = r.legs || [16, 15], arms = r.arms || [10, 10];
  const neck = along(H, r.hip, 8.5), sh = along(neck, r.hip, 2.5);
  const kneeHint = r.knee || g.fwd;
  const elbowHint = r.elbow || { x: -g.up.x - g.fwd.x * 0.5, y: -g.up.y - g.fwd.y * 0.5 };
  return {
    neck, sh, hip: r.hip, feet: r.feet, hands: r.hands,
    knees: r.feet.map((f) => ik(r.hip, f, legs[0], legs[1], kneeHint)),
    elbows: r.hands.map((h) => ik(sh, h, arms[0], arms[1], elbowHint)),
  };
}
