// What the gadgets do (geometry: track/gadgets.ts; drawing: render/gadgets.ts;
// docs/plan-physics-gadgets.md): their parts and fields for the physics, and
// what they do to our own ride when it touches them.
//
// Shared, as claims (net/claims.ts, keys in game/claims.ts): a launch pad, or
// a seesaw that flips when ridden, is set off by whoever touches it first, at
// that step's shared time (`l:<obj>@<ms>`, ms its whole go), and everyone
// works out where it is from then. Ours alone, on our ride's clock and gone
// with a respawn: a teleporter's cooldown, being in a cannon, a bumper's
// last kick.
import { heldClaim, claim, isFree } from '../net/claims';
import { addVelocity, centre, createRide, liftClear, oldCentre, rideTouches, settle, SOFT, type Ride } from '../physics/body';
import { turnAround } from '../physics/crash';
import { DT } from '../physics/constants';
import {
  beltV, bubbleR, bumperBar, bumperEnds, bumperR, BUMPER_TH, cannonAim, cannonMouth, BARREL, BARREL_HW, CANNON_BASE, GADGET_TH, PADDLE_TH, padCycle, padEnds, padFlip, padOut,
  plankEnds, PORTAL_R, seesawCycle, seesawSide, seesawTouch, windW,
} from '../track/gadgets';
import { prop } from '../track/objProps';
import { objs, type Obj } from '../track/objects';
import { stepClock, stepTau } from './clock';
import { addBlast } from './blasts';
import { ball, boxField, circleField, seg, tag, type PartsDef, type TagFn } from './parts';
import type { Vec } from '../util/math';

/** What the game does when a gadget moved our ride somewhere new (ride.ts sets it): the camera, the onion trail, the pose. */
export const gadgetHooks = { moved: (_b: Ride): void => {} };

// ---- Set off by touch, shared: launch pads and seesaws that flip when ridden

/** A gadget's trigger key: its whole go, ms, rides in it so everyone agrees how long it lasts. */
export const triggerKey = (o: Obj): string => `l:${o.id}@${Math.round((o.kind === 'pad' ? padCycle(o) : seesawCycle(o)) * 1000)}`;

/** Seconds since this gadget was set off, at shared time ms (null: at rest, or ms unknown). */
export function triggeredSince(o: Obj, ms: number): number | null {
  if (Number.isNaN(ms)) return null;
  const c = heldClaim(triggerKey(o), ms);
  return c ? (ms - c.at) / 1000 : null;
}

/** Our ride touched it: set it off, for everyone, at this step's time (if it's at rest). */
const setOff: TagFn = (_o, key) => {
  const at = stepClock.now;
  if (isFree(key, at)) claim(key, undefined, at);
};

// ---- Bumpers: one kick, the whole ride, away from it

/** The bumper we hit this step, the way out of it, and how hard: kicked after the step (touches.ts). */
let kick: { o: Obj; nx: number; ny: number } | null = null;
/** Each bumper's last kick of ours, ride time: one per BUMP_GAP. */
const kicked = new Map<string, number>();
const BUMP_GAP = 0.2;
/** When each bumper last threw someone of ours, performance.now(): it lights up. */
export const bumperLit = new Map<string, number>();

const bump: TagFn = (o, _key, nx, ny) => { if (!kick) kick = { o, nx, ny }; };

/** After a step: the bumper we hit throws us out of it, at least at its power. */
export function applyKick(b: Ride): void {
  const k = kick;
  kick = null;
  if (!k || b.t - (kicked.get(k.o.id) ?? -1) < BUMP_GAP) return;
  kicked.set(k.o.id, b.t);
  bumperLit.set(k.o.id, performance.now());
  const c = centre(b.pts), oc = oldCentre(b.pts), vn = ((c.x - oc.x) * k.nx + (c.y - oc.y) * k.ny) / DT, add = prop(k.o, 'power') - vn;
  if (add > 0) addVelocity(b, k.nx * add, k.ny * add);
}

// ---- Parts and fields

export const GADGET_PARTS: Record<'bubble' | 'wind' | 'bumper' | 'belt' | 'tele' | 'seesaw' | 'pad' | 'cannon', PartsDef> = {
  bubble: {
    moves: false, shots: false, parts: () => {},
    fields: (o) => { circleField(o.x1, o.y1, bubbleR(o), 20).g = prop(o, 'g'); },
  },
  wind: {
    moves: false, shots: false, parts: () => {},
    fields: (o) => { const f = boxField(o.x1, o.y1, o.x2, o.y2, windW(o), 16); f.wind = prop(o, 'v'); f.drag = prop(o, 'drag'); },
  },
  bumper: {
    moves: false, shots: true,
    parts: (o, _t, _ms, live) => {
      const m = bumperBar(o) ? (() => { const e = bumperEnds(o); return seg(e[0], e[1], e[2], e[3], BUMPER_TH, SOFT); })() : ball(o.x1, o.y1, bumperR(o), SOFT);
      if (live) tag(m, bump, o);
    },
  },
  belt: { moves: false, shots: true, parts: (o) => { seg(o.x1, o.y1, o.x2, o.y2, GADGET_TH, 0, beltV(o) * DT); } },
  tele: { moves: false, shots: false, parts: () => {} },
  seesaw: {
    moves: true, shots: true,
    parts: (o, t, ms, live) => {
      const touch = seesawTouch(o), since = touch ? triggeredSince(o, ms) : null, e = plankEnds(o, seesawSide(o, t, since));
      const m = seg(e[0], e[1], e[2], e[3], GADGET_TH);
      if (live && touch && since === null) tag(m, setOff, o, triggerKey(o));
    },
  },
  pad: {
    moves: true, shots: false,
    parts: (o, _t, ms, live) => {
      const since = triggeredSince(o, ms), e = padEnds(o, padOut(o, since));
      const m = seg(e[0], e[1], e[2], e[3], padFlip(o) ? PADDLE_TH : GADGET_TH);
      if (live && since === null) tag(m, setOff, o, triggerKey(o));
    },
  },
  cannon: { moves: false, shots: false, parts: (o) => { ball(o.x1, o.y1, CANNON_BASE); } },
};

// ---- Teleporters

/** Ride time from which each teleporter takes us again. */
const teleReady = new Map<string, number>();

/** Is our cooldown on this teleporter still running (for the drawing)? */
export const teleCooling = (b: Ride | null, o: Obj): boolean => !!b && (teleReady.get(o.id) ?? -1) > b.t;

/** Move the whole ride by (dx, dy), keeping its motion (or stopping it). */
function moveRide(b: Ride, dx: number, dy: number, keep: boolean): void {
  for (const p of b.pts) {
    p.x += dx; p.y += dy;
    if (keep) { p.ox += dx; p.oy += dy; } else { p.ox = p.x; p.oy = p.y; p.spin = 0; }
  }
}

/** Touching a portal: through it, unless we're cooling down. True if we went. */
export function teleTouch(b: Ride, o: Obj): boolean {
  if (teleCooling(b, o)) return false;
  const two = prop<boolean>(o, 'two');
  let from: Vec | null = null, to: Vec | null = null;
  if (rideTouches(b, PORTAL_R - 8, o.x1, o.y1)) { from = { x: o.x1, y: o.y1 }; to = { x: o.x2, y: o.y2 }; }
  else if (two && rideTouches(b, PORTAL_R - 8, o.x2, o.y2)) { from = { x: o.x2, y: o.y2 }; to = { x: o.x1, y: o.y1 }; }
  if (!from || !to) return false;
  // The ride's centre keeps where it was against the portal.
  moveRide(b, to.x - from.x, to.y - from.y, prop<boolean>(o, 'keep'));
  liftClear(b);
  settle(b);
  teleReady.set(o.id, b.t + prop(o, 'cd'));
  // Seen by everyone (the ride itself they see jump with our pose).
  addBlast(from.x, from.y, PORTAL_R, true);
  addBlast(to.x, to.y, PORTAL_R, true);
  gadgetHooks.moved(b);
  return true;
}

// ---- Cannons

/** The cannon our ride b is in (and since when, ride time), if any. */
let held: { o: Obj; b: Ride; since: number } | null = null;
/** Ride time until which a cannon we just left can't take us again. */
const cannonFree = new Map<string, number>();
const CANNON_AGAIN = 0.6;
/** How far past the mouth a fired ride's centre starts: its wheels clear of the base. */
const CLEAR = 10;

export const inCannon = (b: Ride | null): boolean => !!b && held?.b === b && !b.crashed;
/** The cannon we're in, for the drawing. */
export const heldCannon = (): Obj | null => held?.o ?? null;

/** Touching a cannon (near its wheel or along its barrel): get in. True if we did. */
export function cannonTouch(b: Ride, o: Obj): boolean {
  if (held && !inCannon(held.b)) held = null; // crashed in it (a missile) or a new ride
  if (held || b.crashed || (cannonFree.get(o.id) ?? -1) > b.t) return false;
  const a = cannonAim(o, stepTau(b) - DT), m = cannonMouth(o, a);
  if (!rideTouches(b, CANNON_BASE + 14, o.x1, o.y1, m.x, m.y)) return false;
  held = { o, b, since: b.t };
  return true;
}

/**
 * The last seated shape and what it was for (vehicle and facing): offsets
 * from its centre, in the barrel's frame (x along it), turned to the aim each step.
 */
let seated: { key: string; pts: Vec[] } | null = null;

/** How far up the barrel a rider in it sits, as a share of its length. */
const SEAT = 0.55;
const seat = (o: Obj, a: number): Vec => ({ x: o.x1 + Math.cos(a) * BARREL * SEAT, y: o.y1 + Math.sin(a) * BARREL * SEAT });

/**
 * Put the ride in the barrel, facing along aim angle a: its resting shape
 * (as a new ride stands), turned so its wheels run along the barrel, never
 * upside down (it faces whichever way the barrel points, left or right), at rest.
 */
function seatRide(b: Ride, a: number, at: Vec): void {
  const ax = Math.cos(a), ay = Math.sin(a), dir = ax >= 0 ? 1 : -1;
  if (b.dir !== dir) turnAround(b);
  // The shape is made once per vehicle and facing, along the barrel's frame
  // (aim along +x), then turned to the aim. createRide stands a vehicle so
  // its x runs along (down.y, −down.x): facing right, that's +x.
  const key = `${b.v}|${dir}`;
  if (seated?.key !== key) {
    const tmp = createRide(b.v, { x: 0, y: 0, gx: 0, gy: dir }, true, 0);
    if (dir === -1) turnAround(tmp);
    const c = centre(tmp.pts);
    seated = { key, pts: tmp.pts.map((q) => ({ x: q.x - c.x, y: q.y - c.y })) };
  }
  const dx = at.x, dy = at.y, shape = seated.pts;
  b.pts.forEach((p, i) => {
    const s = shape[i];
    if (!s) return;
    const qx = s.x * ax - s.y * ay, qy = s.x * ay + s.y * ax; // turned from +x to the aim
    p.x = p.ox = p.px = qx + dx; p.y = p.oy = p.py = qy + dy;
    p.spin = 0; p.cn = null; p.foot = null;
  });
}

/**
 * A step in the cannon, instead of the physics: held in the barrel as it
 * turns, ride time going on. Fires if asked (`fire`), or by itself after its
 * time. Out of it if we crashed (a missile).
 */
export function cannonStep(b: Ride, fire: boolean): void {
  const h = held;
  if (!h) return;
  if (b.crashed) { held = null; return; }
  // Edited while we're in it: the new one holds us; taken away: we drop out.
  const o = objs.get(h.o.id);
  if (!o || o.kind !== 'cannon') { held = null; return; }
  h.o = o;
  const a = cannonAim(o, stepTau(b));
  seatRide(b, a, seat(o, a));
  b.t += DT;
  const auto = prop(o, 'auto');
  if (fire || (auto > 0 && b.t - h.since >= auto)) shoot(b, o, a);
}

/** Out of the mouth at its power. */
function shoot(b: Ride, o: Obj, a: number): void {
  held = null;
  cannonFree.set(o.id, b.t + CANNON_AGAIN);
  // Out past the mouth, clear of the cannon's solid base (whose push would throw it off its aim).
  const m = cannonMouth(o, a), c = centre(b.pts), out = { x: m.x + Math.cos(a) * CLEAR, y: m.y + Math.sin(a) * CLEAR };
  moveRide(b, out.x - c.x, out.y - c.y, false);
  settle(b);
  addVelocity(b, Math.cos(a) * prop(o, 'v'), Math.sin(a) * prop(o, 'v'));
  addBlast(m.x, m.y, BARREL_HW + 10, true);
  gadgetHooks.moved(b);
}

/** A new ride (a respawn): out of any cannon, every cooldown over. */
export function clearGadgets(): void {
  held = null;
  kick = null;
  cannonFree.clear();
  teleReady.clear();
  kicked.clear();
}
