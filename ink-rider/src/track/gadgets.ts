// Where the gadgets' parts are: the zero-G bubble, the wind tunnel, the
// bumper, the conveyor belt, the teleporter, the seesaw, the launch pad and
// the cannon (see docs/plan-physics-gadgets.md). Closed forms only, as for
// the other objects (track/objects.ts): of τ, or for a launch pad or a seesaw
// set off by touch, of the time since it was set off (shared ms, kept by a
// claim: game/gadgets.ts). Imports only the shared geometry and the
// settings, so track/objects.ts can describe the kinds with it.
import { dirAB, ease, len, slabEnds, TAU, upTurned } from './geom';
import { prop, propRad } from './objProps';
import type { Obj } from './objects';
import type { Vec } from '../util/math';

/** Half the thickness of a belt, a plank and a pad (as a platform's). */
export const GADGET_TH = 7;

/**
 * The fastest any gadget's surface moves, px/s: about 6 px a step, less than
 * the smallest point's radius and a part's thickness, so nothing passes through it.
 */
export const MAX_SURFACE_V = 1400;

// ---- Zero-G bubble

export const BUBBLE_MIN = 60;
export const bubbleR = (o: Obj): number => Math.max(BUBBLE_MIN, len(o));

// ---- Wind tunnel: from a to b (the way the wind blows), `w` wide

export const windW = (o: Obj): number => prop(o, 'w');

/** The tunnel's four corners. */
export function windCorners(o: Obj): Vec[] {
  const d = dirAB(o), h = windW(o) / 2, nx = -d.y * h, ny = d.x * h;
  return [{ x: o.x1 + nx, y: o.y1 + ny }, { x: o.x2 + nx, y: o.y2 + ny }, { x: o.x2 - nx, y: o.y2 - ny }, { x: o.x1 - nx, y: o.y1 - ny }];
}

// ---- Bumper: a round one at a, or a bar centred on a

export const bumperBar = (o: Obj): boolean => prop<string>(o, 'shape') === 'bar';
export const bumperR = (o: Obj): number => prop(o, 'r');
/** A bar bumper's two ends. */
export const bumperEnds = (o: Obj): [number, number, number, number] => slabEnds({ x: o.x1, y: o.y1 }, prop(o, 'w'), propRad(o, 'tilt'));
/** A bar bumper's half thickness. */
export const BUMPER_TH = 9;

// ---- Conveyor belt: a to b, its surface running from a to b (or back)

/** Its surface's speed, px/s, along a to b (negative: back from b to a). */
export const beltV = (o: Obj): number => prop(o, 'v') * (prop<boolean>(o, 'rev') ? -1 : 1);

// ---- Teleporter: in at a, out at b

export const PORTAL_R = 40;

// ---- Seesaw: a plank of length `w` turning about a, flipping between tilt − amp and tilt + amp

/** Its flip time, s: its own, lengthened if the plank's ends would go faster than MAX_SURFACE_V. */
export function seesawFlip(o: Obj): number {
  // Eased (smoothstep), its fastest turn is 1.5 × the average: 2·amp/flip.
  const tip = 1.5 * 2 * propRad(o, 'amp') * (prop(o, 'w') / 2);
  return Math.max(prop(o, 'flip'), tip / MAX_SURFACE_V);
}

/** Set off by touch (else it flips by itself, on τ). */
export const seesawTouch = (o: Obj): boolean => prop<string>(o, 'mode') === 'touch';

/** A seesaw set off by touch: it holds tipped over this long before it flips back, s... */
const SEESAW_HOLD = 0.6;
/** ...and flips back this much slower. */
const SEESAW_BACK = 2.5;

/** One whole go of a seesaw set off by touch, s: over, hold, back. */
export const seesawCycle = (o: Obj): number => seesawFlip(o) * (1 + SEESAW_BACK) + SEESAW_HOLD;

/**
 * Where the plank is between its sides: −1 at rest (its left end down, tilt − amp), +1 tipped.
 * By itself: τ; set off by touch: `since` (s since it was, or null: at rest).
 */
export function seesawSide(o: Obj, t: number, since: number | null): number {
  const f = seesawFlip(o);
  if (seesawTouch(o)) {
    if (since === null || since < 0) return -1;
    if (since < f) return -1 + 2 * ease(since / f);
    if (since < f + SEESAW_HOLD) return 1;
    return 1 - 2 * ease((since - f - SEESAW_HOLD) / (f * SEESAW_BACK));
  }
  const P = Math.max(prop(o, 'period'), 2 * f), u = ((t % P) + P) % P;
  if (u < f) return 1 - 2 * ease(u / f);
  if (u < P / 2) return -1;
  if (u < P / 2 + f) return -1 + 2 * ease((u - P / 2) / f);
  return 1;
}

/** The plank's angle (clockwise from level) at side s. */
export const seesawAngle = (o: Obj, s: number): number => propRad(o, 'tilt') + propRad(o, 'amp') * s;

/** The plank's two ends at side s. */
export const plankEnds = (o: Obj, s: number): [number, number, number, number] => slabEnds({ x: o.x1, y: o.y1 }, prop(o, 'w'), seesawAngle(o, s));

// ---- Launch pad. Springing (mode spring): a slab at a facing along `rot`
// (0: up), springing straight out `stroke` px. Flipping (mode flip, a
// catapult): a paddle `w` long hinged at a, lying at `tilt` from level, its
// free end to the right of the hinge (`hinge` left) or the left, that swings
// its free end up through `swing`. Both go by `out`: how far the working edge
// has gone, px (the slab, or the paddle's tip along its arc).

/** A catapult paddle's half thickness: a little stouter than a spring pad, so it reads as one. */
export const PADDLE_TH = 9;

/** A catapult (else it springs straight out). */
export const padFlip = (o: Obj): boolean => prop<string>(o, 'mode') === 'flip';

/** The way it springs, a unit vector. */
export const padAxis = (o: Obj): Vec => upTurned(propRad(o, 'rot'));

/** Its launch speed, px/s: the slab's, or the paddle tip's (never past MAX_SURFACE_V). */
export const padV = (o: Obj): number => Math.min(prop(o, 'v'), MAX_SURFACE_V);

/** How far its working edge goes in a launch, px. */
export const padStroke = (o: Obj): number => (padFlip(o) ? propRad(o, 'swing') * prop(o, 'w') : prop(o, 'stroke'));

/** A catapult's hinge side: 1 with its free end to the right of the hinge, −1 to the left. */
const hingeSide = (o: Obj): number => (prop<string>(o, 'hinge') === 'right' ? -1 : 1);

/** A catapult paddle's angle (screen, clockwise from right, hinge to tip) with its tip `out` px along its swing. */
export function paddleAngle(o: Obj, out: number): number {
  const h = hingeSide(o);
  return (h === 1 ? 0 : Math.PI) + propRad(o, 'tilt') - (h * out) / prop(o, 'w');
}

/** A catapult paddle's ends, hinge then tip, `out` px along its swing. */
export function paddleEnds(o: Obj, out: number): [number, number, number, number] {
  const a = paddleAngle(o, out), w = prop(o, 'w');
  return [o.x1, o.y1, o.x1 + Math.cos(a) * w, o.y1 + Math.sin(a) * w];
}

/** The pad's solid part, `out` px along its launch: the slab or the paddle. */
export const padEnds = (o: Obj, out: number): [number, number, number, number] =>
  padFlip(o) ? paddleEnds(o, out) : slabEnds(padAt(o, out), prop(o, 'w'), propRad(o, 'rot'));

/** After it springs it stays up this long, s, then goes back down over PAD_DOWN. */
const PAD_HOLD = 0.3;
const PAD_DOWN = 0.6;

/** One whole go of a launch pad, s: the wait, up, held, down. */
export const padCycle = (o: Obj): number => prop(o, 'delay') + padStroke(o) / padV(o) + PAD_HOLD + PAD_DOWN;

/** How far out the pad is, px, `since` seconds after it was set off (null: at rest). */
export function padOut(o: Obj, since: number | null): number {
  if (since === null || since < 0) return 0;
  const d = prop(o, 'delay'), S = padStroke(o), up = S / padV(o);
  if (since < d) return 0;
  if (since < d + up) return (since - d) * padV(o); // out at full speed: that's the launch
  if (since < d + up + PAD_HOLD) return S;
  return S * (1 - ease((since - d - up - PAD_HOLD) / PAD_DOWN));
}

/** Is it waiting to spring (set off, not yet up)? For the drawing's tremble. */
export const padWaiting = (o: Obj, since: number | null): boolean => since !== null && since >= 0 && since < prop(o, 'delay');

/** The pad's centre when out `out` px. */
export const padAt = (o: Obj, out: number): Vec => { const u = padAxis(o); return { x: o.x1 + u.x * out, y: o.y1 + u.y * out }; };

// ---- Cannon: its base at a, aimed towards b (swinging round that when `sweep` is on)

/**
 * How big a cannon is against its drawing's own units (render/gadgets.ts
 * draws it at 70 long). The head of whoever is in it isn't scaled with it:
 * it stays the size it is on their vehicle.
 */
export const CANNON_SCALE = 0.8;
/** The barrel's length from a, and its half width. */
export const BARREL = 70 * CANNON_SCALE;
export const BARREL_HW = 24 * CANNON_SCALE;
/** The carriage wheel's radius, at a (solid). */
export const CANNON_BASE = 20 * CANNON_SCALE;

/** Where the cannon aims at τ, radians (clockwise from right on screen). */
export function cannonAim(o: Obj, t: number): number {
  const d = dirAB(o), base = Math.atan2(d.y, d.x);
  if (!prop<boolean>(o, 'sweep')) return base;
  return base + propRad(o, 'amp') * Math.sin((TAU * t) / prop(o, 'period'));
}

/** The cannon's mouth at aim angle a. */
export const cannonMouth = (o: Obj, a: number): Vec => ({ x: o.x1 + Math.cos(a) * BARREL, y: o.y1 + Math.sin(a) * BARREL });

// ---- Loose blocks (physics/blocks.ts): a and b are two opposite corners

/** Thinner than this and it's made this thick, px. */
export const BLOCK_MIN = 16;
/** What they're made of: how heavy, for a square px. A 60 px crate weighs 36, the runner 70. */
export const BLOCK_MATS = { foam: 0.0025, wood: 0.01, stone: 0.025, iron: 0.06 } as const;
export type BlockMat = keyof typeof BLOCK_MATS;
export const blockMat = (o: Obj): BlockMat => prop<string>(o, 'mat') as BlockMat;

/** Where a block is put down: its middle, turn and size. One dragged flat stands on the lower corner. */
export function blockBox(o: Obj): { x: number; y: number; a: number; w: number; h: number } {
  const w = Math.max(BLOCK_MIN, Math.abs(o.x2 - o.x1)), h = Math.max(BLOCK_MIN, Math.abs(o.y2 - o.y1));
  return { x: (o.x1 + o.x2) / 2, y: Math.max(o.y1, o.y2) - h / 2, a: propRad(o, 'tilt'), w, h };
}
export const blockMass = (o: Obj): number => { const b = blockBox(o); return b.w * b.h * BLOCK_MATS[blockMat(o)]; };

/** Its four corners. */
export function blockCorners(b: { x: number; y: number; a: number; w: number; h: number }): Vec[] {
  const c = Math.cos(b.a), s = Math.sin(b.a);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => ({ x: b.x + (i * b.w * c - j * b.h * s) / 2, y: b.y + (i * b.w * s + j * b.h * c) / 2 }));
}

/** Where each block has got to, if it has moved (game/blocks.ts), for picking one by where it's seen. */
export const blockNow = { at: (_id: string): { x: number; y: number; a: number } | null => null };

/** Squared distance from (x, y) to a block, where it is now. */
export function blockDist2(o: Obj, x: number, y: number): number {
  const b = { ...blockBox(o), ...blockNow.at(o.id) }, c = Math.cos(b.a), s = Math.sin(b.a), dx = x - b.x, dy = y - b.y;
  return Math.max(0, Math.abs(dx * c + dy * s) - b.w / 2) ** 2 + Math.max(0, Math.abs(-dx * s + dy * c) - b.h / 2) ** 2;
}
