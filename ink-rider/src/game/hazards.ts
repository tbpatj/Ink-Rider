// The objects' moving parts for the physics: each kind's parts (the PARTS
// table, built from game/parts.ts), gathered near our ride before every step
// (prepareStep), with how each part moved since the last step. The clocks
// they run on are in game/clock.ts; the gadgets' parts in game/gadgets.ts.
//
// Tennis balls: with the launcher and the lines fixed, every ball flies the
// same path, just later. The path is worked out once (in physics steps, until
// it hits a line or flies too long) and redone when the lines change; ball k
// is then path[(τ − fireTime(o, k)) / DT]. A ball that hits our rider pops for
// everyone (a claim, net/claims.ts): it was ours, so it can't hit anyone else.
// Balls and missiles are named by their launch time in ms (bornMs), not their
// number, so a launcher whose interval was changed can't mix up old and new.
//
// Missiles fly straight (a closed form, like the balls) until one passes
// close to our rider; from then on it is ours: it homes in, stepped with our
// ride, and only we see it turn. When it hits someone it stops for everyone
// (`blast {m}`), homing on them or not.
import { centre, fields, GIVEN, HITS, KILL, movers, rideTouches, type Field, type Mover, type Ride } from '../physics/body';
import { DT, G } from '../physics/constants';
import { contentVersion, objOn, rideType } from '../track/content';
import {
  BALL_LIFE, BALL_R, ballSpeed, bornMs, ferrisN, fireEvery, fireTime, gateBar, GONDOLA_W, gondolaHook, launchDir,
  MISSILE_R, MISSILE_RANGE, missileSpeed, missileTime, muzzle, OBJ_INFO, objExt, objs, objVersion, pendAt, PEND_R, PLAT_TH, platAt, platW,
  SLOT_N, slotNotch, swingAt, tiltOf, wheelAngle, wheelR, wheelSpin, type HazardKind, type Obj,
} from '../track/objects';
import { closestOnSeg, near, rayToLine, segVersion, trackBounds, type Seg } from '../track/track';
import type { Vec } from '../util/math';
import { prop } from '../track/objProps';
import { addBlast, missileBlasts } from './blasts';
import { claim, isFree } from '../net/claims';
import { ballKey } from './claims';
import { hurt } from './effects';
import { sceneTau, stepClock, stepTau, syncClock } from './clock';
import { ball, blank, disc, emitAside, emitInto, emitted, fieldR, fieldsInto, given, resetTags, seg, slab, tag, touchesPart, type PartsDef, type TagFn } from './parts';
import { GADGET_PARTS } from './gadgets';
import { blockParts, blocks, type Block } from '../physics/blocks';


const solid = (s: Seg): boolean => rideType(s.type) !== 's';

// ---- What balls and missiles hit

/** An object balls and missiles can hit, with a circle round everywhere its parts reach. */
interface Hittable { o: Obj; r2: number }
let hitList: Hittable[] = [];
let hitObj = -1, hitContent = -1;

/** The objects in play that balls and missiles can hit: worked out again when objects or filters change. */
function hittables(): Hittable[] {
  if (hitObj === objVersion && hitContent === contentVersion) return hitList;
  hitObj = objVersion; hitContent = contentVersion;
  hitList = [];
  for (const o of objs.values()) {
    if (OBJ_INFO[o.kind].cat !== 'object' || !PARTS[o.kind as HazardKind].shots || !objOn(o.kind)) continue;
    const r = objExt(o);
    hitList.push({ o, r2: r * r });
  }
  return hitList;
}

const hitParts: Mover[] = [];

/**
 * Does something of radius r at (x, y) at τ = t touch an object's moving
 * part: a platform, a swing, a gate, a pendulum, a gondola, a slot wheel...
 * (each kind whose PARTS say `shots`)? Missiles burst on them and tennis balls pop.
 */
function hitsObject(x: number, y: number, r: number, t: number): boolean {
  for (const { o, r2 } of hittables()) {
    const dx = x - o.x1, dy = y - o.y1;
    if (dx * dx + dy * dy > r2 + r * (2 * Math.sqrt(r2) + r)) continue; // outside its reach, grown by r
    const e = emitAside(hitParts, () => PARTS[o.kind as HazardKind].parts(o, t, NaN, null));
    for (let i = 0; i < e; i++) if (touchesPart(hitParts[i], x, y, r)) return true;
  }
  return false;
}

/**
 * Call fn at points along the move from (px, py) to (x, y), the last at (x, y),
 * no more than a ball's radius apart, until it returns true: so a fast ball
 * can't step over something thin. Returns whether fn did.
 */
function along(px: number, py: number, x: number, y: number, fn: (x: number, y: number) => boolean): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(x - px, y - py) / BALL_R));
  for (let s = 1; s <= n; s++) if (fn(px + ((x - px) * s) / n, py + ((y - py) * s) / n)) return true;
  return false;
}

// ---- Ball paths

interface Path {
  seg: number;
  content: number;
  obj: Obj;
  /** x, y per physics step from launch. */
  xy: Float32Array;
  n: number;
}
const paths = new Map<string, Path>();
const MAX_STEPS = Math.round(BALL_LIFE / DT);

function pathOf(o: Obj): Path {
  const had = paths.get(o.id);
  if (had && had.seg === segVersion && had.content === contentVersion && had.obj === o) return had;
  const xy = new Float32Array(MAX_STEPS * 2), d = launchDir(o), m = muzzle(o), B = trackBounds();
  let x = m.x, y = m.y, vx = d.x * ballSpeed(o) * DT, vy = d.y * ballSpeed(o) * DT, n = 0;
  for (; n < MAX_STEPS; n++) {
    xy[n * 2] = x; xy[n * 2 + 1] = y;
    vy += G * DT * DT;
    const px = x, py = y;
    x += vx; y += vy;
    // Checked along the move, so a fast ball doesn't step over a line.
    const hit = along(px, py, x, y, (cx, cy) => {
      let on = false;
      near(cx, cy, BALL_R, (s) => {
        if (on || !solid(s)) return;
        const [qx, qy] = closestOnSeg(cx, cy, s);
        on = (qx - cx) ** 2 + (qy - cy) ** 2 < BALL_R * BALL_R;
      });
      return on;
    });
    if (hit || y > B.y1 + 800) { n++; break; }
  }
  const p = { seg: segVersion, content: contentVersion, obj: o, xy, n };
  paths.set(o.id, p);
  return p;
}

/**
 * How many steps of the path ball k of launcher o flies before it pops on an
 * object it meets (or the whole path, to its line). Found once per ball and
 * kept until the lines or objects change.
 */
const ballEnds = new Map<string, { o: Obj; seg: number; obj: number; content: number; born: number; n: number }>();
function ballEnd(o: Obj, p: Path, k: number): number {
  const key = `${o.id}:${k}`, had = ballEnds.get(key);
  if (had && had.o === o && had.seg === segVersion && had.obj === objVersion && had.content === contentVersion) return had.n;
  const born = fireTime(o, k);
  let n = p.n;
  if (hittables().length) {
    for (let i = 0; i < p.n; i++) {
      const x = p.xy[i * 2], y = p.xy[i * 2 + 1], t = born + i * DT;
      const px = i ? p.xy[i * 2 - 2] : x, py = i ? p.xy[i * 2 - 1] : y;
      if (along(px, py, x, y, (cx, cy) => hitsObject(cx, cy, BALL_R, t))) { n = i + 1; break; }
    }
  }
  if (ballEnds.size > 2000) ballEnds.clear(); // nobody riding prunes them
  ballEnds.set(key, { o, seg: segVersion, obj: objVersion, content: contentVersion, born, n });
  return n;
}

/**
 * Each ball of launcher o in flight at τ: its number k, where it is, and how
 * far it moves per step. Fractional steps blend, for drawing.
 */
export function eachBall(o: Obj, t: number, fn: (k: number, x: number, y: number, vx: number, vy: number) => void): void {
  const p = pathOf(o), life = p.n * DT;
  const every = fireEvery(o), k0 = Math.max(0, Math.ceil((t - life - fireTime(o, 0)) / every)), k1 = Math.floor((t - fireTime(o, 0)) / every);
  for (let k = k0; k <= k1; k++) {
    const f = (t - fireTime(o, k)) / DT, i = Math.floor(f);
    if (i < 0 || i >= Math.min(p.n, ballEnd(o, p, k)) - 1) continue;
    const a = f - i, ax = p.xy[i * 2], ay = p.xy[i * 2 + 1], bx = p.xy[i * 2 + 2], by = p.xy[i * 2 + 3];
    fn(k, ax + (bx - ax) * a, ay + (by - ay) * a, bx - ax, by - ay);
  }
}

// ---- Missiles

/** Once locked, a missile keeps turning towards us while we're within its lock-on range (its `lock` setting) and this much more. */
const KEEP_MORE = 150;
/** How fast a locked missile turns, radians a second. */
const TURN = 3;
/** Longest a missile flies, s. */
const MISSILE_LIFE = 3.5;
const MISSILE_POWER = 1000;
/** How far ahead of τ a cached shot may be before it counts as from another clock (a new race or round): longer than any launcher's interval. */
const PRUNE_AHEAD = 16;

/** A missile's name, for its claim-free bookkeeping and the `blast {m}` that stops it for everyone: its launcher and launch time (ms). */
const missileKey = (o: Obj, k: number, j: number): string => `${o.id}:${bornMs(missileTime(o, k, j))}`;

/** The salvos k0..k1 of launcher o that may still be flying at τ = t, given they fly at most `life` seconds. */
function salvos(o: Obj, t: number, life: number): [number, number] {
  const every = fireEvery(o);
  return [Math.max(0, Math.floor((t - life - missileTime(o, 0, 1)) / every)), Math.floor((t - missileTime(o, 0, 0)) / every)];
}

/** How far a launcher's missiles fly straight before they burst (on a line, or at their range). */
const ranges = new Map<string, { seg: number; content: number; obj: Obj; r: number }>();
function rangeOf(o: Obj): number {
  const had = ranges.get(o.id);
  if (had && had.seg === segVersion && had.content === contentVersion && had.obj === o) return had.r;
  const m = muzzle(o), d = launchDir(o);
  const r = rayToLine(m.x, m.y, d.x, d.y, MISSILE_RANGE, solid);
  ranges.set(o.id, { seg: segVersion, content: contentVersion, obj: o, r });
  return r;
}

/**
 * How long straight missile k:j of launcher o flies before it bursts: on a
 * line (at range), or sooner on an object it meets on the way. The objects
 * move with τ, so this is found once per missile by stepping its flight, and
 * kept until the lines or objects change.
 */
const flights = new Map<string, { o: Obj; seg: number; obj: number; content: number; born: number; life: number }>();
const FLIGHT_STEP = 2 * DT;
function flightOf(o: Obj, k: number, j: number): number {
  const key = missileKey(o, k, j), had = flights.get(key);
  if (had && had.o === o && had.seg === segVersion && had.obj === objVersion && had.content === contentVersion) return had.life;
  const m = muzzle(o), d = launchDir(o), born = missileTime(o, k, j);
  // Its range at its speed, but no longer than a missile lives: a slow one bursts where its time runs out.
  const range = Math.min(rangeOf(o) / missileSpeed(o), MISSILE_LIFE);
  let life = range;
  if (hittables().length) for (let a = 0; a < range; a += FLIGHT_STEP) {
    if (hitsObject(m.x + d.x * missileSpeed(o) * a, m.y + d.y * missileSpeed(o) * a, MISSILE_R, born + a)) { life = a; break; }
  }
  if (flights.size > 2000) flights.clear(); // nobody riding prunes them
  flights.set(key, { o, seg: segVersion, obj: objVersion, content: contentVersion, born, life });
  return life;
}

/**
 * A missile that locked onto us: stepped from then on. Kept by "launcher:bornMs"
 * across respawns, so one that burst stays burst; dropped a while after its
 * launch time (born) has passed.
 */
interface Homing { x: number; y: number; vx: number; vy: number; age: number; dead: boolean; born: number }
const homing = new Map<string, Homing>();

/**
 * Forget missiles (and where balls pop) long over, or not launched yet on
 * this clock (τ starts again with each race and round): each step. With no τ, all of them.
 */
export function pruneMissiles(t?: number): void {
  if (t === undefined) {
    homing.clear(); flights.clear(); ballEnds.clear(); shown.clear();
    // Bursts that just went off were shown already: don't show them again.
    const now = sceneTau();
    for (const o of objs.values()) if (o.kind === 'missile') eachBurst(o, now, (key, born) => markShown(key, born));
    return;
  }
  for (const [key, h] of homing) if (t - h.born > MISSILE_LIFE + 1 || h.born > t + 1) homing.delete(key);
  for (const [key, f] of flights) if (t - f.born > MISSILE_LIFE + 1 || f.born > t + PRUNE_AHEAD) flights.delete(key);
  for (const [key, b] of shown) if (t - b > MISSILE_LIFE + 1 || b > t + PRUNE_AHEAD) shown.delete(key);
  for (const [key, e] of ballEnds) if (t - e.born > BALL_LIFE + 1 || e.born > t + PRUNE_AHEAD) ballEnds.delete(key);
}

/**
 * Each missile of launcher o in flight at τ: where it is and which way it
 * points. Ours (homing on `b`) where they've locked on, else straight.
 */
export function eachMissile(o: Obj, t: number, b: Ride | null, fn: (x: number, y: number, ang: number) => void): void {
  const mine = b ? homing : undefined, m = muzzle(o), d = launchDir(o);
  const [k0, k1] = salvos(o, t, MISSILE_LIFE);
  for (let k = k0; k <= k1; k++) for (let j = 0; j < 2; j++) {
    const key = missileKey(o, k, j), h = mine?.get(key);
    if (h) { if (!h.dead) fn(h.x, h.y, Math.atan2(h.vy, h.vx)); continue; }
    if (shown.has(key)) continue; // burst already (on someone else)
    const age = t - missileTime(o, k, j);
    if (age < 0 || age > flightOf(o, k, j)) continue;
    fn(m.x + d.x * missileSpeed(o) * age, m.y + d.y * missileSpeed(o) * age, Math.atan2(d.y, d.x));
  }
}

/**
 * Missiles whose burst has been shown: "launcher:bornMs" → launch time. Ours
 * where their straight flight ended, and ones someone else said hit them
 * (those stop flying for us then and there).
 */
const shown = new Map<string, number>();
const MAX_SHOWN = 2000;
function markShown(key: string, born: number): void {
  if (shown.size >= MAX_SHOWN) shown.delete(shown.keys().next().value!); // the oldest
  shown.set(key, born);
}
missileBlasts.on = (key) => {
  const ms = Number(key.slice(key.lastIndexOf(':') + 1));
  if (key.lastIndexOf(':') < 1 || !Number.isInteger(ms) || ms < 0) return;
  markShown(key, ms / 1000);
};
/** A burst older than this, s, is not shown (it went off before we looked). */
const SHOW_LATE = 0.25;

/**
 * Show a blast where each of launcher o's straight missiles ends its flight,
 * once: on a line, on an object, or at the end of its range. Called as they
 * are drawn, so everyone sees them whether or not they ride. Missiles homing
 * on our ride burst in stepMissiles instead.
 */
export function showMissileBursts(o: Obj, t: number): void {
  if (objs.get(o.id) !== o) return; // the one being placed
  const m = muzzle(o), d = launchDir(o);
  eachBurst(o, t, (key, born, life) => {
    markShown(key, born);
    addBlast(m.x + d.x * missileSpeed(o) * life, m.y + d.y * missileSpeed(o) * life, 40);
  });
}

/** Each of launcher o's straight missiles that ended its flight in the last SHOW_LATE before τ, not shown yet. */
function eachBurst(o: Obj, t: number, fn: (key: string, born: number, life: number) => void): void {
  const [k0, k1] = salvos(o, t, MISSILE_LIFE + SHOW_LATE);
  for (let k = k0; k <= k1; k++) for (let j = 0; j < 2; j++) {
    const key = missileKey(o, k, j);
    if (homing.has(key) || shown.has(key)) continue;
    const born = missileTime(o, k, j), age = t - born, life = flightOf(o, k, j);
    if (age > life && age <= life + SHOW_LATE) fn(key, born, life);
  }
}

/** Step launcher o's missiles for our ride b, to τ = t: lock on, home in, hit. */
function stepMissiles(o: Obj, t: number, b: Ride): void {
  const mine = homing;
  const m = muzzle(o), d = launchDir(o), c = centre(b.pts);
  const LOCK = prop(o, 'lock'), KEEP = LOCK + KEEP_MORE;
  const [k0, k1] = salvos(o, t, MISSILE_LIFE);
  const hits = (x: number, y: number): boolean => rideTouches(b, MISSILE_R, x, y);
  const boom = (h: Homing | null, x: number, y: number, onUs: boolean, key?: string): void => {
    if (h) h.dead = true;
    addBlast(x, y, 50, onUs, key); // on us: everyone is told which missile, so it stops flying for them
    if (onUs) hurt(b, { crash: true, from: { x, y }, power: MISSILE_POWER });
  };
  for (let k = k0; k <= k1; k++) for (let j = 0; j < 2; j++) {
    const key = missileKey(o, k, j);
    let h = mine.get(key);
    if (!h) {
      if (shown.has(key)) continue;
      const age = t - missileTime(o, k, j), life = flightOf(o, k, j);
      if (age < 0 || age > life) continue;
      const x = m.x + d.x * missileSpeed(o) * age, y = m.y + d.y * missileSpeed(o) * age;
      if (b.crashed || (x - c.x) ** 2 + (y - c.y) ** 2 > LOCK * LOCK) continue;
      h = { x, y, vx: d.x * missileSpeed(o) * DT, vy: d.y * missileSpeed(o) * DT, age, dead: false, born: missileTime(o, k, j) };
      mine.set(key, h);
    }
    if (h.dead) continue;
    if (shown.has(key)) { h.dead = true; continue; } // it hit someone else first
    h.age += DT;
    // Turn towards us while we're in range, no faster than TURN.
    const tx = c.x - h.x, ty = c.y - h.y;
    if (!b.crashed && tx * tx + ty * ty < KEEP * KEEP) {
      const want = Math.atan2(ty, tx), have = Math.atan2(h.vy, h.vx);
      let da = want - have;
      da = Math.atan2(Math.sin(da), Math.cos(da));
      const a = have + Math.max(-TURN * DT, Math.min(TURN * DT, da)), sp = missileSpeed(o) * DT;
      h.vx = Math.cos(a) * sp; h.vy = Math.sin(a) * sp;
    }
    h.x += h.vx; h.y += h.vy;
    if (hits(h.x, h.y)) { boom(h, h.x, h.y, true, key); continue; }
    let onLine = false;
    near(h.x, h.y, MISSILE_R, (s) => {
      if (onLine || !solid(s)) return;
      const [qx, qy] = closestOnSeg(h!.x, h!.y, s);
      onLine = (qx - h!.x) ** 2 + (qy - h!.y) ** 2 < MISSILE_R * MISSILE_R;
    });
    if (onLine || h.age > MISSILE_LIFE || hitsObject(h.x, h.y, MISSILE_R, t)) boom(h, h.x, h.y, false);
  }
  // Straight missiles that fly into us before locking on (point blank).
  for (let k = k0; k <= k1; k++) for (let j = 0; j < 2; j++) {
    const key = missileKey(o, k, j);
    if (mine.has(key) || shown.has(key)) continue;
    const age = t - missileTime(o, k, j);
    if (age < 0 || age > flightOf(o, k, j)) continue;
    const x = m.x + d.x * missileSpeed(o) * age, y = m.y + d.y * missileSpeed(o) * age;
    if (!hits(x, y)) continue;
    const h: Homing = { x, y, vx: 0, vy: 0, age, dead: false, born: missileTime(o, k, j) };
    mine.set(key, h);
    boom(h, x, y, true, key);
  }
}

// ---- Parts for the physics, before each step

/** Has this ball popped (on anyone)? */
export const ballPopped = (o: Obj, k: number): boolean => !isFree(ballKey(o.id, bornMs(fireTime(o, k))));

/** A ball touched our ride: it pops, for everyone. */
const popBall: TagFn = (_o, key) => { claim(key); };

/** How far out from the ride an object can matter this step. */
const NEAR = 120;

/** The ride's box, grown by NEAR, this step. */
const box = { x0: 0, y0: 0, x1: 0, y1: 0 };
const nearBox = (ax: number, ay: number, bx: number, by: number, r: number): boolean =>
  Math.max(ax, bx) + r >= box.x0 && Math.min(ax, bx) - r <= box.x1 && Math.max(ay, by) + r >= box.y0 && Math.min(ay, by) - r <= box.y1;
const nearPart = (m: Mover): boolean => nearBox(m.x1, m.y1, m.x2, m.y2, m.th + 10);

/** A platform-thick slab. */
const plank = (c: Vec, w: number, tilt: number): Mover => slab(c, w, tilt, PLAT_TH);

/**
 * Each object kind's solid parts at τ (game/parts.ts), and its fields. Pickups
 * and mines have none (game/touches.ts checks touching them).
 */
const PARTS: Record<HazardKind, PartsDef> = {
  spike: { moves: false, shots: false, parts: (o) => { seg(o.x1, o.y1, o.x2, o.y2, 5, KILL); } },
  plat: { moves: true, shots: true, parts: (o, t) => { plank(platAt(o, t), platW(o), tiltOf(o)); } },
  gate: { moves: true, shots: true, parts: (o, t) => { const g = gateBar(o, t); seg(g[0], g[1], g[2], g[3], 4); } },
  pend: { moves: true, shots: true, parts: (o, t) => { const c = pendAt(o, t); ball(c.x, c.y, PEND_R, HITS); } },
  launch: {
    moves: false, shots: false, far: true,
    parts: (o, t, _ms, live) => {
      ball(o.x1, o.y1, 12);
      if (!live) return;
      eachBall(o, t, (k, x, y, vx, vy) => {
        const key = ballKey(o.id, bornMs(fireTime(o, k)));
        if (!nearBox(x, y, x, y, BALL_R) || !isFree(key)) return;
        const m = ball(x, y, BALL_R, HITS);
        given(m, vx, vy);
        tag(m, popBall, o, key);
      });
    },
  },
  swing: { moves: true, shots: true, parts: (o, t) => { plank(swingAt(o, t), platW(o), tiltOf(o)); } },
  missile: { moves: false, shots: false, parts: (o) => { ball(o.x1, o.y1, 12); }, step: (o, _t0, t1, b) => stepMissiles(o, t1, b) },
  ferris: {
    moves: true, shots: true,
    parts: (o, t) => { const n = ferrisN(o), tilt = tiltOf(o); for (let i = 0; i < n; i++) slab(gondolaHook(o, t, i), GONDOLA_W, tilt, PLAT_TH); },
  },
  slot: { moves: false, shots: true, parts: (o, t) => { disc(o.x1, o.y1, wheelR(o), wheelAngle(o, t), wheelSpin(o) * DT, SLOT_N, slotNotch(o)); } },
  mine: { moves: false, shots: false, parts: () => {} },
  // A loose block: where the physics has it (game/blocks.ts), not a matter of τ.
  block: {
    moves: false, shots: false, far: true,
    parts: (o, _t, _ms, live) => {
      const b = blocks.get(o.id);
      if (live && b && nearBox(b.x, b.y, b.x, b.y, Math.hypot(b.hw, b.hh))) blockParts(b, blank);
    },
  },
  ...GADGET_PARTS,
};

/** Each near object's parts a step earlier, to work out how far they moved. */
const before: Mover[] = [];

/** The fields of every object in play (they don't move): built again when objects or filters change. */
let allFields: Field[] = [];
let fieldObj = -1, fieldContent = -1;
export function objFields(): Field[] {
  if (fieldObj === objVersion && fieldContent === contentVersion) return allFields;
  fieldObj = objVersion; fieldContent = contentVersion;
  allFields = [];
  fieldsInto(allFields);
  for (const o of objs.values()) {
    if (OBJ_INFO[o.kind].cat === 'object' && objOn(o.kind)) PARTS[o.kind as HazardKind].fields?.(o);
  }
  return allFields;
}

/**
 * Put every object's parts near the ride where they are at the end of this
 * step, with how far they moved during it (each object's parts matched one
 * for one with where they were a step before), and the fields it's near.
 */
export function prepareStep(b: Ride): void {
  syncClock(b);
  movers.n = 0;
  fields.n = 0;
  resetTags();
  if (!objs.size) return;
  const t1 = stepTau(b), t0 = t1 - DT, ms1 = stepClock.now, ms0 = ms1 - DT * 1000;
  if (homing.size || flights.size || ballEnds.size || shown.size) pruneMissiles(t1);
  box.x0 = box.y0 = Infinity; box.x1 = box.y1 = -Infinity;
  for (const p of b.pts) { box.x0 = Math.min(box.x0, p.x); box.x1 = Math.max(box.x1, p.x); box.y0 = Math.min(box.y0, p.y); box.y1 = Math.max(box.y1, p.y); }
  box.x0 -= NEAR; box.y0 -= NEAR; box.x1 += NEAR; box.y1 += NEAR;
  const list = movers.list;
  for (const o of objs.values()) {
    if (OBJ_INFO[o.kind].cat !== 'object' || !objOn(o.kind)) continue;
    const def = PARTS[o.kind as HazardKind];
    def.step?.(o, t0, t1, b);
    if (!def.far && !nearBox(o.x1, o.y1, o.x1, o.y1, objExt(o))) continue;
    const start = movers.n;
    emitInto(list, start);
    def.parts(o, t1, ms1, b);
    const end = emitted();
    if (def.moves) {
      emitInto(before, 0);
      def.parts(o, t0, ms0, null);
      if (emitted() === end - start) {
        for (let i = start; i < end; i++) {
          const m = list[i], q = before[i - start];
          if (m.flags & GIVEN) continue;
          m.vx1 = m.x1 - q.x1; m.vy1 = m.y1 - q.y1; m.vx2 = m.x2 - q.x2; m.vy2 = m.y2 - q.y2;
        }
      }
    }
    for (let i = start; i < end; i++) { list[i].src = o.id; list[i].part = i - start; }
    // Keep only the parts near the ride.
    let w = start;
    for (let i = start; i < end; i++) {
      if (!nearPart(list[i])) continue;
      if (i !== w) { const m = list[w]; list[w] = list[i]; list[i] = m; }
      w++;
    }
    movers.n = w;
  }
  for (const f of objFields()) {
    const r = fieldR(f);
    if (nearBox(f.cx, f.cy, f.cx, f.cy, r)) fields.list[fields.n++] = f;
  }
}

const around: Mover[] = [], earlier: Mover[] = [];

/**
 * The other objects' parts near any of `list`, at the end of a step ending at
 * τ = t (shared time ms), with how far they moved in it, for the loose
 * blocks to meet: spikes hold them up, a wrecking ball knocks them away.
 * Tennis balls and missiles don't touch them.
 */
export function partsRound(list: Block[], t: number, ms: number): { parts: Mover[]; n: number } {
  let n = 0;
  for (const o of objs.values()) {
    if (OBJ_INFO[o.kind].cat !== 'object' || o.kind === 'block' || !objOn(o.kind)) continue;
    const def = PARTS[o.kind as HazardKind], r = objExt(o);
    if (!list.some((b) => (b.x - o.x1) ** 2 + (b.y - o.y1) ** 2 < (r + b.hw + b.hh + 20) ** 2)) continue;
    const start = n;
    emitInto(around, start);
    def.parts(o, t, ms, null);
    n = emitted();
    for (let i = start; i < n; i++) { around[i].src = o.id; around[i].part = i - start; }
    if (!def.moves) continue;
    emitInto(earlier, 0);
    def.parts(o, t - DT, ms - DT * 1000, null);
    if (emitted() !== n - start) continue;
    for (let i = start; i < n; i++) {
      const m = around[i], q = earlier[i - start];
      m.vx1 = m.x1 - q.x1; m.vy1 = m.y1 - q.y1; m.vx2 = m.x2 - q.x2; m.vy2 = m.y2 - q.y2;
    }
  }
  return { parts: around, n };
}

/** Forget cached paths for objects that are gone (the lines' changes are caught by version). */
let pruned = -1;
export function prunePaths(): void {
  if (pruned === objVersion) return;
  pruned = objVersion;
  for (const id of paths.keys()) if (!objs.has(id)) paths.delete(id);
  for (const id of ranges.keys()) if (!objs.has(id)) ranges.delete(id);
}
