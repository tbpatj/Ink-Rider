// Objects' solid parts and force fields, described once per kind and used
// three ways: as movers for our ride's physics step, as what tennis balls and
// missiles hit (game/hazards.ts), and fields for the step. A leaf of the game
// code (physics and track only), so game/hazards.ts and game/gadgets.ts can
// both describe kinds with it.
//
// A kind's `parts(o, t, ms, live)` emits its parts as they are at τ = t (and
// shared time ms, for parts kept by claims), always the same parts in the
// same order. It has no side effects, except with `live` (our ride's step,
// at its end): then it may tag parts, to hear when our ride touches them.
import { BALL, blankMover, BOX, CIRCLE, DISC, discDist, GIVEN, movers, SEG, type Field, type Mover, type Ride } from '../physics/body';
import type { Obj } from '../track/objects';
import { slabEnds } from '../track/geom';
import type { Vec } from '../util/math';

export interface PartsDef {
  /** Emit its solid parts at τ = t (shared time ms, for parts kept by claims). */
  parts: (o: Obj, t: number, ms: number, live: Ride | null) => void;
  /** Its parts can move: their motion is worked out from where they were a step before (else they stand still). */
  moves: boolean;
  /**
   * Tennis balls and missiles stop on its parts, emitted with no shared time
   * (ms NaN): a part kept by claims is shot at as it rests.
   */
  shots: boolean;
  /** Its parts fly far from it (a launcher's balls): never culled as a whole. */
  far?: boolean;
  /** Every step of our ride, near or not (missiles homing on it). */
  step?: (o: Obj, t0: number, t1: number, b: Ride) => void;
  /** Its force fields (they don't move): emitted with field(). */
  fields?: (o: Obj) => void;
}

// ---- Emitting parts

let out: Mover[] = [];
let n = 0;

/** Parts emitted from now on go into `list`, from index `start`. */
export function emitInto(list: Mover[], start: number): void { out = list; n = start; }
/** Where the next part will go: one past the last emitted. */
export const emitted = (): number => n;

/**
 * Emit into `list` from 0 for just fn (it gets how many were emitted), then
 * carry on where we were: safe to use while another list is being filled
 * (a launcher's ball paths test what they hit mid-emit).
 */
export function emitAside(list: Mover[], fn: () => void): number {
  const o = out, k = n;
  out = list; n = 0;
  try { fn(); return n; } finally { out = o; n = k; }
}

function next(shape: Mover['shape']): Mover {
  const m = (out[n++] ??= blankMover());
  m.shape = shape;
  m.vx1 = m.vy1 = m.vx2 = m.vy2 = m.ang = m.spin = m.notches = m.notchR = m.belt = m.flags = 0;
  m.tag = -1; m.src = ''; m.part = 0;
  return m;
}

/** A segment to fill in. */
export const blank = (): Mover => next(SEG);

/** A thick segment from a to b (th: half its thickness). */
export function seg(ax: number, ay: number, bx: number, by: number, th: number, flags = 0, belt = 0): Mover {
  const m = next(SEG);
  m.x1 = ax; m.y1 = ay; m.x2 = bx; m.y2 = by; m.th = th; m.flags = flags; m.belt = belt;
  return m;
}

/** A slab of width w centred at c, tilted by `tilt`, th half its thickness. */
export function slab(c: Vec, w: number, tilt: number, th: number, flags = 0): Mover {
  const e = slabEnds(c, w, tilt);
  return seg(e[0], e[1], e[2], e[3], th, flags);
}

export function ball(x: number, y: number, r: number, flags = 0): Mover {
  const m = next(BALL);
  m.x1 = m.x2 = x; m.y1 = m.y2 = y; m.th = r; m.flags = flags;
  return m;
}

/** A spinning disc with round notches cut from its rim (spin: radians a step). */
export function disc(x: number, y: number, r: number, ang: number, spin: number, notches: number, notchR: number): Mover {
  const m = ball(x, y, r);
  m.shape = DISC; m.ang = ang; m.spin = spin; m.notches = notches; m.notchR = notchR;
  return m;
}

/** A part's motion this step, px, known outright (a tennis ball's path): not worked out from a step before. */
export function given(m: Mover, vx: number, vy: number): void {
  m.vx1 = m.vx2 = vx; m.vy1 = m.vy2 = vy;
  m.flags |= GIVEN;
}

/** Is (x, y) within r of the segment a-b? */
export function segNear(x: number, y: number, ax: number, ay: number, bx: number, by: number, r: number): boolean {
  const ex = bx - ax, ey = by - ay, l2 = ex * ex + ey * ey;
  let u = l2 ? ((x - ax) * ex + (y - ay) * ey) / l2 : 0;
  u = u < 0 ? 0 : u > 1 ? 1 : u;
  const dx = x - ax - ex * u, dy = y - ay - ey * u;
  return dx * dx + dy * dy < r * r;
}

/** Does something of radius r at (x, y) touch part m (as the physics sees it)? */
export function touchesPart(m: Mover, x: number, y: number, r: number): boolean {
  if (m.shape === SEG) return segNear(x, y, m.x1, m.y1, m.x2, m.y2, r + m.th);
  if (m.shape === BALL) return (x - m.x1) ** 2 + (y - m.y1) ** 2 < (r + m.th) ** 2;
  return discDist(m, x, y).d < r;
}

// ---- Tags: our ride touched a part

/** What happens when our ride touches a tagged part: the object, the part's key (if any), the way out of it. */
export type TagFn = (o: Obj, key: string, nx: number, ny: number) => void;

const tagFn: TagFn[] = [];
const tagObj: Obj[] = [];
const tagKey: string[] = [];
/** The step each tag last fired in: once a step, however many points and passes touch it. */
const fired: number[] = [];
let tagN = 0, stepId = 0;

/** A new step: no tags yet. */
export function resetTags(): void { tagN = 0; stepId++; }

/** Tag part m: fn runs (once a step) when our ride touches it. */
export function tag(m: Mover, fn: TagFn, o: Obj, key = ''): void {
  tagFn[tagN] = fn; tagObj[tagN] = o; tagKey[tagN] = key; fired[tagN] = -1;
  m.tag = tagN++;
}

movers.onTouch = (t, nx, ny) => {
  if (t >= tagN || fired[t] === stepId) return;
  fired[t] = stepId;
  tagFn[t](tagObj[t], tagKey[t], nx, ny);
};

// ---- Fields

let fieldOut: Field[] = [];

/** Fields emitted from now on go into `list`. */
export function fieldsInto(list: Field[]): void { fieldOut = list; }

const blankField = (): Field => ({ shape: CIRCLE, cx: 0, cy: 0, ux: 1, uy: 0, hl: 0, hw: 0, g: 1, wind: 0, drag: 0, feather: 1 });

/** A round field: centre c, radius r. */
export function circleField(cx: number, cy: number, r: number, feather: number): Field {
  const f = blankField();
  Object.assign(f, { shape: CIRCLE, cx, cy, hl: r, feather });
  fieldOut.push(f);
  return f;
}

/** A box field from a to b, w wide. */
export function boxField(ax: number, ay: number, bx: number, by: number, w: number, feather: number): Field {
  const f = blankField(), l = Math.hypot(bx - ax, by - ay) || 1;
  Object.assign(f, { shape: BOX, cx: (ax + bx) / 2, cy: (ay + by) / 2, ux: (bx - ax) / l, uy: (by - ay) / l, hl: l / 2, hw: w / 2, feather });
  fieldOut.push(f);
  return f;
}

/** A radius round a field's centre that holds it. */
export const fieldR = (f: Field): number => (f.shape === CIRCLE ? f.hl : Math.hypot(f.hl, f.hw));
