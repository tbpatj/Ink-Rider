// The objects' moving parts for the physics, and the clock they run on.
//
// Clock: every object is a function of τ (track/objects.ts). In a race τ is
// the race's time since "go", which every client shares, and our own ride
// steps it exactly with its own clock (ride.t), so what we hit is the same
// for everyone. Outside a race (free draw, the drawing phase) τ is the wall
// clock, so the objects keep moving while nobody rides.
//
// Tennis balls: with the launcher and the lines fixed, every ball flies the
// same path, just later. The path is worked out once (in physics steps, until
// it hits a line or flies too long) and redone when the lines change; ball k
// is then path[(τ − fireTime(k)) / DT]. A ball that hits our rider pops, for
// us only (each client is in charge of its own rider).
//
// Missiles fly straight (a closed form, like the balls) until one passes
// close to our rider; from then on it is ours: it homes in, stepped with our
// ride, and only we see it turn. So in effect every rider has their own.
import { rules } from '../mode/rules';
import { BALL, centre, DISC, movers, SEG, type Mover, type Ride } from '../physics/body';
import { DT, G } from '../physics/constants';
import { objOn, rideType } from '../track/content';
import {
  BALL_LIFE, BALL_R, FERRIS_N, fireTime, gateBar, GONDOLA_DROP, GONDOLA_W, gondolaHook, LAUNCH_EVERY, LAUNCH_SPEED, launchDir, MISSILE_EVERY,
  MISSILE_R, MISSILE_RANGE, MISSILE_SPEED, missileTime, muzzle, OBJ_INFO, objs, objVersion, pendAt, PEND_R, PLAT_LEN, PLAT_TH, platAt,
  SLOT_N, SLOT_NOTCH, SLOT_SPIN, SWING_W, swingAt, wheelAngle, wheelR, type HazardKind, type Obj,
} from '../track/objects';
import { closestOnSeg, near, rayToLine, segVersion, trackBounds, type Seg } from '../track/track';
import type { Vec } from '../util/math';
import { addBlast } from './blasts';
import { hurt } from './effects';

/** τ from the scene's clock: the race's time since go, or the wall clock. */
export function sceneTau(): number {
  const t0 = rules.raceStart ?? rules.clock;
  if (t0 !== null) return (performance.now() - t0) / 1000;
  return (Date.now() / 1000) % 100000;
}

// Our ride's τ is ride.t + offset. Racing, the offset is 0 (ride.t is the
// race clock). Otherwise it is set when the ride starts stepping (spawned, or
// unpaused), so the objects carry on from where they were drawn.
let clockRide: Ride | null = null;
let offset = 0;
let lastStep = -1e9;

function syncClock(b: Ride): void {
  const now = performance.now();
  if (rules.raceStart !== null) offset = 0;
  else if (b !== clockRide || now - lastStep > 250) offset = sceneTau() - b.t;
  clockRide = b;
  lastStep = now;
}

/** τ to draw the objects at: between our last two steps while riding, else the scene's. */
export function drawTau(alpha: number, b: Ride | null): number {
  if (b && b === clockRide && performance.now() - lastStep < 100) return b.t + offset - DT + alpha * DT;
  return sceneTau();
}

const solid = (s: Seg): boolean => rideType(s.type) !== 's';

// ---- Ball paths

interface Path {
  seg: number;
  obj: Obj;
  /** x, y per physics step from launch. */
  xy: Float32Array;
  n: number;
}
const paths = new Map<string, Path>();
const MAX_STEPS = Math.round(BALL_LIFE / DT);

function pathOf(o: Obj): Path {
  const had = paths.get(o.id);
  if (had && had.seg === segVersion && had.obj === o) return had;
  const xy = new Float32Array(MAX_STEPS * 2), d = launchDir(o), m = muzzle(o), B = trackBounds();
  let x = m.x, y = m.y, vx = d.x * LAUNCH_SPEED * DT, vy = d.y * LAUNCH_SPEED * DT, n = 0;
  for (; n < MAX_STEPS; n++) {
    xy[n * 2] = x; xy[n * 2 + 1] = y;
    vy += G * DT * DT;
    x += vx; y += vy;
    let hit = false;
    near(x, y, BALL_R, (s) => {
      if (hit || !solid(s)) return;
      const [qx, qy] = closestOnSeg(x, y, s);
      hit = (qx - x) ** 2 + (qy - y) ** 2 < BALL_R * BALL_R;
    });
    if (hit || y > B.y1 + 800) { n++; break; }
  }
  const p = { seg: segVersion, obj: o, xy, n };
  paths.set(o.id, p);
  return p;
}

/**
 * Each ball of launcher o in flight at τ: its number k, where it is, and how
 * far it moves per step. Fractional steps blend, for drawing.
 */
export function eachBall(o: Obj, t: number, fn: (k: number, x: number, y: number, vx: number, vy: number) => void): void {
  const p = pathOf(o), life = p.n * DT;
  const k0 = Math.max(0, Math.ceil((t - life - fireTime(0)) / LAUNCH_EVERY)), k1 = Math.floor((t - fireTime(0)) / LAUNCH_EVERY);
  for (let k = k0; k <= k1; k++) {
    const f = (t - fireTime(k)) / DT, i = Math.floor(f);
    if (i < 0 || i >= p.n - 1) continue;
    const a = f - i, ax = p.xy[i * 2], ay = p.xy[i * 2 + 1], bx = p.xy[i * 2 + 2], by = p.xy[i * 2 + 3];
    fn(k, ax + (bx - ax) * a, ay + (by - ay) * a, bx - ax, by - ay);
  }
}

// ---- Missiles

/** Closer than this to our rider, a missile locks on... */
const LOCK = 170;
/** ...and keeps turning towards us while we're within this. */
const KEEP = 320;
/** How fast a locked missile turns, radians a second. */
const TURN = 3;
/** Longest a missile flies, s. */
const MISSILE_LIFE = 3.5;
const MISSILE_POWER = 1000;

/** How far a launcher's missiles fly straight before they burst (on a line, or at their range). */
const ranges = new Map<string, { seg: number; obj: Obj; r: number }>();
function rangeOf(o: Obj): number {
  const had = ranges.get(o.id);
  if (had && had.seg === segVersion && had.obj === o) return had.r;
  const m = muzzle(o), d = launchDir(o);
  const r = rayToLine(m.x, m.y, d.x, d.y, MISSILE_RANGE, solid);
  ranges.set(o.id, { seg: segVersion, obj: o, r });
  return r;
}

/**
 * A missile that locked onto us: stepped from then on. Kept by "launcher:k:j"
 * across respawns, so one that burst stays burst; dropped a while after its
 * launch time (born) has passed.
 */
interface Homing { x: number; y: number; vx: number; vy: number; age: number; dead: boolean; born: number }
const homing = new Map<string, Homing>();

/**
 * Forget missiles long over, or not launched yet on this clock (τ starts
 * again with each race and round): each step. With no τ, all of them.
 */
export function pruneMissiles(t?: number): void {
  if (t === undefined) { homing.clear(); return; }
  for (const [key, h] of homing) if (t - h.born > MISSILE_LIFE + 1 || h.born > t + 1) homing.delete(key);
}

/**
 * Each missile of launcher o in flight at τ: where it is and which way it
 * points. Ours (homing on `b`) where they've locked on, else straight.
 */
export function eachMissile(o: Obj, t: number, b: Ride | null, fn: (x: number, y: number, ang: number) => void): void {
  const mine = b ? homing : undefined, range = rangeOf(o), m = muzzle(o), d = launchDir(o), life = range / MISSILE_SPEED;
  const k1 = Math.floor((t - missileTime(0, 0)) / MISSILE_EVERY), k0 = Math.max(0, Math.floor((t - MISSILE_LIFE - missileTime(0, 1)) / MISSILE_EVERY));
  for (let k = k0; k <= k1; k++) for (let j = 0; j < 2; j++) {
    const h = mine?.get(`${o.id}:${k}:${j}`);
    if (h) { if (!h.dead) fn(h.x, h.y, Math.atan2(h.vy, h.vx)); continue; }
    const age = t - missileTime(k, j);
    if (age < 0 || age > life) continue;
    fn(m.x + d.x * MISSILE_SPEED * age, m.y + d.y * MISSILE_SPEED * age, Math.atan2(d.y, d.x));
  }
}

/** Step launcher o's missiles for our ride b, to τ = t: lock on, home in, hit. */
function stepMissiles(o: Obj, t: number, b: Ride): void {
  const mine = homing;
  const range = rangeOf(o), m = muzzle(o), d = launchDir(o), life = range / MISSILE_SPEED, c = centre(b.pts);
  const k1 = Math.floor((t - missileTime(0, 0)) / MISSILE_EVERY), k0 = Math.max(0, Math.floor((t - MISSILE_LIFE - missileTime(0, 1)) / MISSILE_EVERY));
  const hits = (x: number, y: number): boolean => b.pts.some((p) => (p.x - x) ** 2 + (p.y - y) ** 2 < (p.r + MISSILE_R) ** 2);
  const boom = (h: Homing | null, x: number, y: number, onUs: boolean): void => {
    if (h) h.dead = true;
    addBlast(x, y, 50, onUs);
    if (onUs) hurt(b, { crash: true, from: { x, y }, power: MISSILE_POWER });
  };
  for (let k = k0; k <= k1; k++) for (let j = 0; j < 2; j++) {
    const key = `${o.id}:${k}:${j}`;
    let h = mine.get(key);
    if (!h) {
      const age = t - missileTime(k, j);
      if (age < 0 || age > life) continue;
      const x = m.x + d.x * MISSILE_SPEED * age, y = m.y + d.y * MISSILE_SPEED * age;
      if (b.crashed || (x - c.x) ** 2 + (y - c.y) ** 2 > LOCK * LOCK) continue;
      h = { x, y, vx: d.x * MISSILE_SPEED * DT, vy: d.y * MISSILE_SPEED * DT, age, dead: false, born: missileTime(k, j) };
      mine.set(key, h);
    }
    if (h.dead) continue;
    h.age += DT;
    // Turn towards us while we're in range, no faster than TURN.
    const tx = c.x - h.x, ty = c.y - h.y;
    if (!b.crashed && tx * tx + ty * ty < KEEP * KEEP) {
      const want = Math.atan2(ty, tx), have = Math.atan2(h.vy, h.vx);
      let da = want - have;
      da = Math.atan2(Math.sin(da), Math.cos(da));
      const a = have + Math.max(-TURN * DT, Math.min(TURN * DT, da)), sp = MISSILE_SPEED * DT;
      h.vx = Math.cos(a) * sp; h.vy = Math.sin(a) * sp;
    }
    h.x += h.vx; h.y += h.vy;
    if (hits(h.x, h.y)) { boom(h, h.x, h.y, true); continue; }
    let onLine = false;
    near(h.x, h.y, MISSILE_R, (s) => {
      if (onLine || !solid(s)) return;
      const [qx, qy] = closestOnSeg(h!.x, h!.y, s);
      onLine = (qx - h!.x) ** 2 + (qy - h!.y) ** 2 < MISSILE_R * MISSILE_R;
    });
    if (onLine || h.age > MISSILE_LIFE) boom(h, h.x, h.y, false);
  }
  // Straight missiles that fly into us before locking on (point blank).
  for (let k = k0; k <= k1; k++) for (let j = 0; j < 2; j++) {
    if (mine.has(`${o.id}:${k}:${j}`)) continue;
    const age = t - missileTime(k, j);
    if (age < 0 || age > life) continue;
    const x = m.x + d.x * MISSILE_SPEED * age, y = m.y + d.y * MISSILE_SPEED * age;
    if (!hits(x, y)) continue;
    const h: Homing = { x, y, vx: 0, vy: 0, age, dead: false, born: missileTime(k, j) };
    mine.set(`${o.id}:${k}:${j}`, h);
    boom(h, x, y, true);
  }
}

// ---- Movers for the physics, before each step

/** Tennis balls that popped on each ride: "id:k". */
const popped = new WeakMap<Ride, Set<string>>();
export const poppedOn = (b: Ride | null): Set<string> | null => (b && popped.get(b)) || null;

let popKeys: string[] = [];
let ride: Ride | null = null;
movers.onPop = (tag) => {
  if (!ride) return;
  let set = popped.get(ride);
  if (!set) popped.set(ride, (set = new Set()));
  set.add(popKeys[tag]);
};

function mover(): Mover {
  const m = (movers.list[movers.n++] ??= {
    shape: SEG, x1: 0, y1: 0, x2: 0, y2: 0, th: 0, vx: 0, vy: 0, ang: 0, spin: 0, notches: 0, notchR: 0, kill: false, bouncy: false, tag: -1,
  });
  m.vx = m.vy = m.ang = m.spin = m.notches = m.notchR = 0;
  m.kill = m.bouncy = false;
  m.tag = -1;
  return m;
}

/** How far out from the ride an object can matter this step. */
const NEAR = 120;

/** The ride's box, grown by NEAR, this step. */
const box = { x0: 0, y0: 0, x1: 0, y1: 0 };
const nearBox = (ax: number, ay: number, bx: number, by: number, r: number): boolean =>
  Math.max(ax, bx) + r >= box.x0 && Math.min(ax, bx) - r <= box.x1 && Math.max(ay, by) + r >= box.y0 && Math.min(ay, by) - r <= box.y1;

/** A thick segment, if near: how far it moved this step from (pax, pay). */
function seg(ax: number, ay: number, bx: number, by: number, th: number, pax: number, pay: number, kill = false): void {
  if (!nearBox(ax, ay, bx, by, th + 10)) return;
  const m = mover();
  m.shape = SEG; m.x1 = ax; m.y1 = ay; m.x2 = bx; m.y2 = by; m.th = th; m.vx = ax - pax; m.vy = ay - pay; m.kill = kill;
}

function ball(x: number, y: number, r: number, vx: number, vy: number, tag = -1): void {
  if (!nearBox(x, y, x, y, r + 10)) return;
  const m = mover();
  m.shape = BALL; m.x1 = m.x2 = x; m.y1 = m.y2 = y; m.th = r; m.vx = vx; m.vy = vy; m.tag = tag;
}

/** A level platform of width w centred at c, that was at p last step. */
const level = (c: Vec, p: Vec, w: number): void => seg(c.x - w / 2, c.y, c.x + w / 2, c.y, PLAT_TH, p.x - w / 2, p.y);

/**
 * Each object kind's moving parts at the end of this step (τ = t1), and how
 * far they moved since t0. Pickups and mines have none (game/pickups.ts
 * checks touching them).
 */
const MOVERS: Record<HazardKind, (o: Obj, t0: number, t1: number, b: Ride) => void> = {
  spike: (o) => seg(o.x1, o.y1, o.x2, o.y2, 5, o.x1, o.y1, true),
  plat: (o, t0, t1) => level(platAt(o, t1), platAt(o, t0), PLAT_LEN),
  gate: (o, t0, t1) => { const g = gateBar(o, t1), p = gateBar(o, t0); seg(g[0], g[1], g[2], g[3], 4, p[0], p[1]); },
  pend: (o, t0, t1) => { const c = pendAt(o, t1), p = pendAt(o, t0); ball(c.x, c.y, PEND_R, c.x - p.x, c.y - p.y); },
  launch: (o, _t0, t1, b) => {
    ball(o.x1, o.y1, 12, 0, 0);
    const pops = popped.get(b);
    eachBall(o, t1, (k, x, y, vx, vy) => {
      const key = `${o.id}:${k}`;
      if (pops?.has(key) || !nearBox(x, y, x, y, BALL_R)) return;
      popKeys.push(key);
      ball(x, y, BALL_R, vx, vy, popKeys.length - 1);
    });
  },
  swing: (o, t0, t1) => level(swingAt(o, t1), swingAt(o, t0), SWING_W),
  missile: (o, _t0, t1, b) => { ball(o.x1, o.y1, 12, 0, 0); stepMissiles(o, t1, b); },
  ferris: (o, t0, t1) => {
    for (let i = 0; i < FERRIS_N; i++) {
      const c = gondolaHook(o, t1, i), p = gondolaHook(o, t0, i);
      level({ x: c.x, y: c.y + GONDOLA_DROP }, { x: p.x, y: p.y + GONDOLA_DROP }, GONDOLA_W);
    }
  },
  slot: (o, _t0, t1) => {
    const R = wheelR(o);
    if (!nearBox(o.x1, o.y1, o.x1, o.y1, R + 10)) return;
    const m = mover();
    m.shape = DISC; m.x1 = m.x2 = o.x1; m.y1 = m.y2 = o.y1; m.th = R;
    m.ang = wheelAngle(o, t1, SLOT_SPIN); m.spin = SLOT_SPIN * DT; m.notches = SLOT_N; m.notchR = SLOT_NOTCH;
  },
  mine: () => {},
};

/**
 * Put every object near the ride where it is at the end of this step, with
 * how far it moved during it. Static objects (spikes, the launchers' bodies)
 * have no motion; balls carry a tag so a hit can pop them.
 */
export function prepareStep(b: Ride): void {
  syncClock(b);
  ride = b;
  movers.n = 0;
  if (!objs.size) return;
  const t1 = b.t + offset + DT, t0 = t1 - DT;
  if (homing.size) pruneMissiles(t1);
  box.x0 = box.y0 = Infinity; box.x1 = box.y1 = -Infinity;
  for (const p of b.pts) { box.x0 = Math.min(box.x0, p.x); box.x1 = Math.max(box.x1, p.x); box.y0 = Math.min(box.y0, p.y); box.y1 = Math.max(box.y1, p.y); }
  box.x0 -= NEAR; box.y0 -= NEAR; box.x1 += NEAR; box.y1 += NEAR;
  popKeys = [];
  for (const o of objs.values()) {
    if (OBJ_INFO[o.kind].cat === 'object' && objOn(o.kind)) MOVERS[o.kind as HazardKind](o, t0, t1, b);
  }
}

/** Forget cached paths for objects that are gone (the lines' changes are caught by version). */
let pruned = -1;
export function prunePaths(): void {
  if (pruned === objVersion) return;
  pruned = objVersion;
  for (const id of paths.keys()) if (!objs.has(id)) paths.delete(id);
  for (const id of ranges.keys()) if (!objs.has(id)) ranges.delete(id);
}
