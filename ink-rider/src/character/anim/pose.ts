// A runner's pose: a fixed row of numbers, the same for every animation, so
// blending, storing (onion skins) and copying one are plain loops. Always for
// a figure facing right with y up, from the foot circle's centre (the sole is
// SOLE under it). Angles in degrees; a limb's from straight down, + forward.
import type { Vec } from '../../util/math';
import { ik } from '../../physics/rider';

/** What each number is. */
export const CH = {
  /** Only while clips are made: how far off the ground a run's flight takes the feet, px (baked into hip). */
  lift: 0,
  /** The hips' height, px. */
  hip: 1,
  /** 0 planted (nothing goes under the ground), 1 free. */
  free: 2,
  /** 1: the hands hold on, at (holdX, holdY). */
  hang: 3,
  /** Hips ahead of the middle, px. */
  shift: 4,
  /** Lean from upright, and the head's on top of it. */
  torso: 5,
  head: 6,
  thighN: 7, kneeN: 8, footN: 9,
  thighF: 10, kneeF: 11, footF: 12,
  /** Arms hang from straight down whatever the lean; elbows fold forward. */
  armN: 13, elbowN: 14,
  armF: 15, elbowF: 16,
  /** The whole body about its middle, + forward: flips and rolls. */
  spin: 17,
  /** + shorter and wider, - taller. */
  squash: 18,
  /** The headband's tails: which way they stream, px (behind, up), added by the animator. */
  tailX: 19, tailY: 20,
  /** Where the tails' wave is, 0..1. */
  wave: 21,
  /** Turned (degrees, + forward) and lifted from where the body is: the controller's jumps in place, dying away. */
  rootA: 22, rootY: 23,
  /** Where the hands hold. */
  holdX: 24, holdY: 25,
} as const;
export const POSE_N = 26;
/** Numbers a clip gives; the rest are the animator's. */
export const CLIP_N = 19;

export type Pose = Float32Array;
export const newPose = (): Pose => new Float32Array(POSE_N);

/** The ground under the foot circle's centre (the line's own half width taken off). */
export const SOLE = -11;
/** Bone lengths. Standing, they fill the controller's circles: the head's centre 39 up. */
export const BONE = { thigh: 13.5, shin: 13, torso: 14.5, head: 9, upper: 9, fore: 8.5, foot: 4.5 };
/** The ankle over the sole. */
const ANKLE = 2;
/** The spot the hands hold when hanging (the controller's HANG_OUT and HANG_UP). */
export const HOLD = { x: 13, y: 44 };

/** Flips and rolls turn this far over the hips: the middle of a tucked body. */
const PIVOT = 3;
/** The body turns about this height in the air (the controller's MIDDLE). */
const TURN = 19;

/** Joints of a pose, in the world. */
export interface RunnerJoints {
  H: Vec; neck: Vec; sh: Vec; hip: Vec;
  kneeN: Vec; footN: Vec; toeN: Vec;
  kneeF: Vec; footF: Vec; toeF: Vec;
  elN: Vec; handN: Vec; elF: Vec; handF: Vec;
}
const KEYS = ['H', 'neck', 'sh', 'hip', 'kneeN', 'footN', 'toeN', 'kneeF', 'footF', 'toeF', 'elN', 'handN', 'elF', 'handF'] as const;
export const newJoints = (): RunnerJoints => Object.fromEntries(KEYS.map((k) => [k, { x: 0, y: 0 }])) as unknown as RunnerJoints;

const RAD = Math.PI / 180;
/** `to` is `len` from `from`, at `deg` from straight down. */
function limbTo(to: Vec, from: Vec, deg: number, len: number): void {
  to.x = from.x + Math.sin(deg * RAD) * len; to.y = from.y - Math.cos(deg * RAD) * len;
}

/** The lowest part of a figure: soles, knees, the seat. */
const lowest = (j: RunnerJoints): number => Math.min(j.footN.y - ANKLE, j.footF.y - ANKLE, j.toeN.y - 1, j.toeF.y - 1, j.kneeN.y - 2, j.kneeF.y - 2, j.hip.y - 3.5);

/** How high the hips stand with this pose's lowest part on the ground. */
export function standing(p: ArrayLike<number>): number {
  const q = Float32Array.from({ length: POSE_N }, (_, i) => p[i] ?? 0);
  for (const k of [CH.shift, CH.spin, CH.squash, CH.hip, CH.hang, CH.rootA, CH.rootY]) q[k] = 0;
  q[CH.free] = 1;
  const j = jointsOf(q, 0, 0, 0, 1, 1, newJoints()); // y stays up
  return SOLE - lowest(j);
}

/**
 * A pose's joints in the world: the foot circle's centre at (ox, oy), the
 * body's up (ux, uy) there (y down, as the world is), facing `face` (-1..1:
 * between, it's part way through turning round).
 */
export function jointsOf(p: ArrayLike<number>, ox: number, oy: number, ux: number, uy: number, face: number, j: RunnerJoints): RunnerJoints {
  // Forward from the hips, wherever those are.
  j.hip.x = 0; j.hip.y = 0;
  const up = (to: Vec, from: Vec, deg: number, len: number): void => limbTo(to, from, 180 - deg, len);
  up(j.neck, j.hip, p[CH.torso], BONE.torso);
  up(j.sh, j.hip, p[CH.torso], BONE.torso - 1);
  up(j.H, j.neck, p[CH.torso] + p[CH.head], BONE.head);
  const leg = (knee: Vec, foot: Vec, toe: Vec, i: number): void => {
    limbTo(knee, j.hip, p[i], BONE.thigh);
    limbTo(foot, knee, p[i] - p[i + 1], BONE.shin);
    limbTo(toe, foot, p[i] - p[i + 1] + 90 + p[i + 2], BONE.foot);
  };
  leg(j.kneeN, j.footN, j.toeN, CH.thighN);
  leg(j.kneeF, j.footF, j.toeF, CH.thighF);
  const arm = (el: Vec, hand: Vec, i: number): void => { limbTo(el, j.sh, p[i], BONE.upper); limbTo(hand, el, p[i] + p[i + 1], BONE.fore); };
  arm(j.elN, j.handN, CH.armN);
  arm(j.elF, j.handF, CH.armF);
  // The hips' place. Planted, nothing goes under the ground.
  const hx = p[CH.shift];
  let hy = p[CH.hip];
  const under = SOLE - lowest(j) - hy;
  if (under > 0) hy += under * (1 - p[CH.free]);
  const w = p[CH.hang];
  if (w > 0) {
    // Hands on the edge, elbows down and out.
    const T = { x: p[CH.holdX] - hx, y: p[CH.holdY] - hy };
    for (const [el, hand, off] of [[j.elN, j.handN, 1.5], [j.elF, j.handF, -1.5]] as const) {
      const dx = T.x + off - j.sh.x, dy = T.y - j.sh.y, d = Math.hypot(dx, dy) || 1, r = Math.min(1, (BONE.upper + BONE.fore - 0.1) / d);
      const to = { x: j.sh.x + dx * r, y: j.sh.y + dy * r }, e = ik(j.sh, to, BONE.upper, BONE.fore, { x: -0.6, y: -1 });
      el.x += (e.x - el.x) * w; el.y += (e.y - el.y) * w; hand.x += (to.x - hand.x) * w; hand.y += (to.y - hand.y) * w;
    }
  }
  // Spin about the body's own middle line, a little over the hips; squash from the ground up, then out into the world.
  const c = Math.cos(p[CH.spin] * RAD), s = Math.sin(p[CH.spin] * RAD), my = PIVOT, sq = p[CH.squash];
  const rc = Math.cos(p[CH.rootA] * RAD), rs = Math.sin(p[CH.rootA] * RAD);
  for (const k of KEYS) {
    const q = j[k], x = q.x + hx, y = q.y - my;
    const bx = (x * c + y * s) * (1 + sq * 0.5), by = SOLE + (y * c - x * s + my + hy - SOLE) * (1 - sq) - TURN;
    const lx = bx * rc + by * rs, ly = by * rc - bx * rs + TURN + p[CH.rootY];
    q.x = ox + -uy * lx * face + ux * ly;
    q.y = oy + ux * lx * face + uy * ly;
  }
  return j;
}
