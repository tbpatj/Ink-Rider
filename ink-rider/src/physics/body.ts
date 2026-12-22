// Physics: points joined by sticks, Verlet integration.
import { segDist2, segSegDist2, type Vec } from '../util/math';
import { rideType } from '../track/content';
import { closestOnSeg, near, type Seg } from '../track/track';
import {
  AIR, BOOST, BOUNCE, BOUNCY, DT, G, BELT_GRIP, GRIP, GRIP_PULL, HILL_ASSIST, HILL_ASSIST_MAX, HILL_TOUCH_T, HONEY, HONEY_TOP, ITER, MAX_SPIN, MAX_V, POP, ROLL, RUB, SLIDE, SPIN_DRAG, SPRING_DAMP, STICK,
  STICK_REACH, TRAP_DELAY,
} from './constants';
import type { Run } from '../character/state';
import { hasControls, isGroundKind, VEHICLES, type PointKind, type VehicleDef, type VehicleId } from './vehicles';

/** What a point touched this step: the summed normal and the kinds of line. */
export interface Contact {
  x: number;
  y: number;
  /** Summed direction of the boost lines touched. */
  bx: number;
  by: number;
  bouncy: boolean;
  grav: boolean;
  /** Touched honey: slows along the line. */
  honey: boolean;
  /** Velocity (px per step) of the moving thing it touched, or 0. */
  mx: number;
  my: number;
  /** Touched something deadly (spikes). */
  kill: boolean;
  /** Got crushed between something moving and a line. */
  crush: boolean;
  /** Touched only plain track: no special line, nothing moving or solid besides. */
  plain: boolean;
  /** Touched a moving belt (a conveyor): it grips harder than a platform. */
  belt: boolean;
  /** Touched a line or a hard mover (not only soft ones, a bumper): what a head touching counts as a crash. */
  hard: boolean;
}

/** A mover's flags. */
export const KILL = 1, BOUNCES = 2, SOFT = 4, /** Its motion (vx1..vy2) was given, not worked out from where it was. */ GIVEN = 8, /** Flies at you (a wrecking ball, a tennis ball): any touch knocks someone on foot over. */ HITS = 16, /** A loose block's side: it gives way (movers.give). */ PUSH = 32;

/** A mover's shape. */
export const SEG = 0, BALL = 1, DISC = 2;

/**
 * Something solid besides the lines, as it is this step: a thick segment (a
 * moving platform, a gate's bar, a strip of spikes), a ball (a pendulum's,
 * a tennis ball) or a spinning disc with round notches cut from its rim (the
 * slot wheel). Filled by game/hazards.ts before each step; physics only
 * reads it. The list is reused step to step: the first `n` are live.
 */
export interface Mover {
  shape: typeof SEG | typeof BALL | typeof DISC;
  /** A segment's ends, or a ball's or disc's centre (x1, y1). */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Half the segment's thickness, or the ball's or disc's radius. */
  th: number;
  /**
   * How far each end moved this step (a ball or a disc: end 1, its centre).
   * A point on a segment moves by the blend of the two at its place along it,
   * which is exact for anything rigid, sliding and turning at once (a seesaw).
   */
  vx1: number;
  vy1: number;
  vx2: number;
  vy2: number;
  /** A disc: its turn now, how far it turns per step (radians), and its notches (how many, their radius). */
  ang: number;
  spin: number;
  notches: number;
  notchR: number;
  /** A segment's surface running from a to b, px per step, the part itself still (a conveyor). Never crushes. */
  belt: number;
  /** KILL, BOUNCES, SOFT, GIVEN, HITS. */
  flags: number;
  /** Something that wants to know we touched it (a tennis ball pops): onTouch gets it. -1 for nothing. */
  tag: number;
  /** Which object it is part of (its id), and which of its parts: the same from step to step, though the list isn't. */
  src: string;
  part: number;
}

/** A blank mover, for the lists to reuse. */
export const blankMover = (): Mover => ({
  shape: SEG, x1: 0, y1: 0, x2: 0, y2: 0, th: 0, vx1: 0, vy1: 0, vx2: 0, vy2: 0, ang: 0, spin: 0, notches: 0, notchR: 0, belt: 0, flags: 0, tag: -1, src: '', part: 0,
});

/** Does it move (not counting a belt's surface or a disc's spin)? */
const moving = (m: Mover): boolean => m.vx1 !== 0 || m.vy1 !== 0 || m.vx2 !== 0 || m.vy2 !== 0;

/** onTouch(tag, nx, ny): our ride touched a tagged mover, the way out of it (nx, ny). May come several times a step. */
export const movers = {
  list: [] as Mover[], n: 0, onTouch: (_tag: number, _nx: number, _ny: number): void => {},
  /** Something overlaps a PUSH mover: how much of `depth` the block took, px (physics/blocks.ts giveWay). */
  give: (_m: Mover, _x: number, _y: number, _nx: number, _ny: number, _depth: number, _mass: number, _vn: number): number => 0,
};
/** What a ride weighs against a loose block, for each unit of its points' mass. */
export const RIDE_UNIT = 50;

/** A field's shapes. */
export const CIRCLE = 0, BOX = 1;

/**
 * A region that changes the forces on the points inside it (a zero-G bubble,
 * a wind tunnel): not solid. Filled by game/hazards.ts like the movers.
 */
export interface Field {
  shape: typeof CIRCLE | typeof BOX;
  /** Its centre. */
  cx: number;
  cy: number;
  /** Circle: its radius in hl. Box: its axis (unit), half its length along it (hl) and half its width across (hw). */
  ux: number;
  uy: number;
  hl: number;
  hw: number;
  /** Share of gravity inside (1: as usual, 0: none, -1: reversed). Overlapping fields multiply. */
  g: number;
  /** Air moving along the axis at this speed, px/s, and how fast points are dragged to it, per second (0: no wind). */
  wind: number;
  drag: number;
  /** How far in from its edge it fades in, px: no hard step at the boundary. */
  feather: number;
}

export const fields = { list: [] as Field[], n: 0 };

/** How much of a field acts at (x, y): 0 outside, 1 well inside. */
export function fieldWeight(f: Field, x: number, y: number): number {
  const dx = x - f.cx, dy = y - f.cy;
  let d: number;
  if (f.shape === CIRCLE) d = f.hl - Math.hypot(dx, dy);
  else d = Math.min(f.hl - Math.abs(dx * f.ux + dy * f.uy), f.hw - Math.abs(dx * -f.uy + dy * f.ux));
  return d <= 0 ? 0 : d >= f.feather ? 1 : d / f.feather;
}

export interface BodyPoint {
  i: number;
  x: number;
  y: number;
  /** Position last step (Verlet). */
  ox: number;
  oy: number;
  r: number;
  /** Inverse mass. */
  im: number;
  kind: PointKind;
  /** Wheel angle and spin per step. */
  ang: number;
  spin: number;
  cn: Contact | null;
  /** Velocity before collisions this step, for bouncy lines. */
  vx: number;
  vy: number;
  /**
   * Where the point was before the latest step, and its wheel angle then:
   * drawing blends from here to (x, y) so motion is smooth between steps.
   * (ox/oy can't be used: contacts rewrite them to set the velocity.)
   */
  px: number;
  py: number;
  pang: number;
  /** Ride time this point last touched something (-1: not yet). */
  touchT: number;
  /**
   * A ground point (wheel, runner, hover pad) standing on plain track after
   * the latest step: the spot on the line under it. Null when it touched
   * nothing, or anything else (a special line, a mover).
   */
  foot: Foot | null;
}

/** Where a ground point stands on plain track: the spot under it, and the way off the line there (not unit length). */
export interface Foot {
  x: number;
  y: number;
  nx: number;
  ny: number;
}

/** [point a, point b, rest length, stiffness] */
export type Stick = [number, number, number, number];

/** The player's own vehicle while riding. */
export interface Ride {
  v: VehicleId;
  def: VehicleDef;
  pts: BodyPoint[];
  sticks: Stick[];
  /** The motor's push, scaled by total mass over driven mass. */
  push: number;
  mass: number;
  /** 1 facing right, -1 facing left. */
  dir: number;
  /** Gravity; gravity lines turn it. */
  gx: number;
  gy: number;
  crashed: boolean;
  paused: boolean;
  /** Fell off the world. */
  lost: boolean;
  /** Seconds ridden. */
  t: number;
  crashes: number;
  // Knobs the game sets before each step (game/effects.ts):
  /** Share of gravity that pulls (0 in zero-G: gx/gy keep their way, so the view holds). */
  gScale: number;
  /** Extra share of speed lost per step, in the air too (frozen). */
  damp: number;
  /** Spikes don't hurt (a taco): someone on foot walks on them. */
  tough?: boolean;
  /**
   * Share of gravity on the ride as a whole this step: gScale times the
   * fields it's in (zero-G bubbles), weighted by mass. What hover pads,
   * hill power and a jump off nothing take as gravity here.
   */
  gHere: number;
  // What the last step found, for jumping:
  /** Ride time of the last step with a wheel, runner or hover pad on something. */
  groundT: number;
  /** The way off the ground then (the summed normals of those contacts, unit). */
  gnx: number;
  gny: number;
  /** Ride time of the crash. */
  crashT: number;
  /** A character's own state (character/controller.ts), made on its first step. */
  run?: Run;
}

/** Why the rider came off: the head touched a line, something deadly, or a crush. */
export type HitWhy = 'head' | 'kill' | 'crush';

/**
 * Trap lines are shared: the first touch, by anyone, starts one giving way
 * for everyone, and it's back a while later (game/claims.ts keeps them on
 * the shared clock, in ms). The physics only asks.
 */
export const traps = {
  /** The shared time of the physics step being run (game/ride.ts sets it). */
  now: 0,
  /** When this trap was first touched (shared ms), if at `now` it's going or down. */
  touchedAt: (_s: Seg, _now: number): number | undefined => undefined,
  /** Our ride touched it at `at`: it starts giving way, for everyone. */
  touch: (_s: Seg, _at: number): void => {},
};

/** Has this trap line given way (at the step being run)? */
export const crumbled = (s: Seg): boolean => {
  if (rideType(s.type) !== 't') return false;
  const t0 = traps.touchedAt(s, traps.now);
  return t0 !== undefined && traps.now - t0 >= TRAP_DELAY * 1000;
};

/** How far a touched trap is through giving way at shared time `now` (0 untouched, 1 gone), for drawing. */
export const crumbleK = (s: Seg, now: number): number => {
  const t0 = traps.touchedAt(s, now);
  return t0 === undefined ? 0 : Math.min(1, Math.max(0, (now - t0) / (TRAP_DELAY * 1000)));
};

export interface Controls {
  gas: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  /** Jump held down (a character jumps higher for it). */
  jump?: boolean;
}

/** What the sled's rider can do: nothing. */
export const NO_KEYS: Readonly<Controls> = { gas: false, brake: false, left: false, right: false };

export function newPoint(i: number, x: number, y: number, ox: number, oy: number, r: number, im: number, kind: PointKind): BodyPoint {
  return { i, x, y, ox, oy, r, im, kind, ang: 0, spin: 0, cn: null, vx: 0, vy: 0, px: x, py: y, pang: 0, foot: null, touchT: -1 };
}

/** Whether a point overlaps a solid line. */
function touchesLine(p: BodyPoint): boolean {
  let hit = false;
  near(p.x, p.y, p.r, (s) => {
    if (hit || rideType(s.type) === 's') return;
    const [qx, qy] = closestOnSeg(p.x, p.y, s);
    hit = (qx - p.x) ** 2 + (qy - p.y) ** 2 < p.r * p.r;
  });
  return hit;
}

/** Where a new ride starts and which way it falls. */
export interface SpawnAt extends Vec {
  /** Gravity (a checkpoint keeps what it was when passed); straight down when left out. */
  gx?: number;
  gy?: number;
}

/**
 * A fresh vehicle standing on the start, lowest wheel just above it (hover
 * vehicles start half their hover height up). With sideways or upside-down
 * gravity it stands on the start the same way, turned so gravity is its down.
 */
export function createRide(v: VehicleId, at: SpawnAt, paused: boolean, crashes: number): Ride {
  const def = VEHICLES[v];
  const gx = at.gx ?? 0, gy = at.gy ?? G, gl = Math.hypot(gx, gy) || 1;
  const dx = gx / gl, dy = gy / gl; // down
  const base = Math.max(...def.pts.filter((p) => isGroundKind(p.kind)).map((p) => p.y + p.r)) + (def.hover ? def.hover.height / 2 : 0);
  const pts = def.pts.map((p, i) => {
    // The vehicle's own (x, y down), turned so its down is gravity: x runs along (dy, -dx).
    const lx = p.x, ly = p.y - base - 2;
    const x = at.x + dy * lx + dx * ly, y = at.y - dx * lx + dy * ly;
    return newPoint(i, x, y, x, y, p.r, 1 / (p.m || 1), p.kind);
  });
  // On a slope the uphill end starts inside the line: lift it clear (against gravity).
  for (let lift = 0; lift < 80 && pts.some(touchesLine); lift += 2) for (const p of pts) {
    p.x -= dx * 2; p.y -= dy * 2; p.ox = p.px = p.x; p.oy = p.py = p.y;
  }
  const sticks = def.sticks.map(([a, b, k]): Stick => [a, b, Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y), k]);
  // The motor pushes on the driven wheel(s), but it has to move the whole
  // vehicle: scale its push by total mass over driven mass.
  const mass = pts.reduce((m, p) => m + 1 / p.im, 0);
  const push = mass / (def.drive === 'both' ? 2 : 1);
  return {
    v, def, pts, sticks, push, mass, dir: 1, gx, gy, crashed: false, paused, lost: false, t: 0, crashes,
    gScale: 1, damp: 0, gHere: 1, groundT: -1, gnx: -dx, gny: -dy, crashT: 0,
  };
}

/** Lift a ride clear of the lines it overlaps (somewhere it was put: a teleporter's exit), against gravity, up to 80 px, keeping its motion. */
export function liftClear(b: Ride): void {
  const gl = Math.hypot(b.gx, b.gy) || 1, dx = b.gx / gl, dy = b.gy / gl;
  for (let lift = 0; lift < 80 && b.pts.some(touchesLine); lift += 2) for (const p of b.pts) {
    p.x -= dx * 2; p.y -= dy * 2; p.ox -= dx * 2; p.oy -= dy * 2;
  }
}

/** Speed along honey after a step on it: always a little slower, much slower above HONEY_TOP. */
export function honeyed(vt: number): number {
  const top = HONEY_TOP * DT, a = Math.abs(vt) * (1 - HONEY);
  return Math.sign(vt) * (a > top ? Math.max(top, a * 0.97) : a);
}

function relax(a: BodyPoint, b: BodyPoint, len: number, k: number): void {
  const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1e-6;
  const w = a.im + b.im, f = ((d - len) / d) * k;
  a.x += dx * f * a.im / w; a.y += dy * f * a.im / w;
  b.x -= dx * f * b.im / w; b.y -= dy * f * b.im / w;
}

/**
 * Push a point out of every solid line it overlaps. Returns the summed normal
 * and what kinds of line it touched, or null.
 */
/** A spinning disc with notches: how far p is outside it (signed: inside is negative), and the way out. */
export function discDist(m: Mover, x: number, y: number): { d: number; ux: number; uy: number } {
  const cx = x - m.x1, cy = y - m.y1, cl = Math.hypot(cx, cy) || 1e-6;
  let d = cl - m.th, ux = cx / cl, uy = cy / cl;
  // Cut out the notches: inside one is outside the disc, by how far in it is.
  for (let i = 0; i < m.notches; i++) {
    const a = m.ang + (i * Math.PI * 2) / m.notches, nx = m.x1 + Math.cos(a) * m.th, ny = m.y1 + Math.sin(a) * m.th;
    const ex = nx - x, ey = ny - y, el = Math.hypot(ex, ey) || 1e-6, cut = m.notchR - el;
    if (cut > d) { d = cut; ux = ex / el; uy = ey / el; }
  }
  return { d, ux, uy };
}

function collide(p: BodyPoint, last: boolean): Contact | null {
  let nx = 0, ny = 0, hit = false, bx = 0, by = 0, bouncy = false, grav = false, honey = false;
  let mx = 0, my = 0, deep = 0, kill = false, onLine = false, crush = false, special = false, belt = false, hard = false;
  near(p.x, p.y, p.r, (s) => {
    const type = rideType(s.type);
    if (type === 's' || crumbled(s)) return;
    const [qx, qy] = closestOnSeg(p.x, p.y, s);
    const dx = p.x - qx, dy = p.y - qy, d2 = dx * dx + dy * dy;
    if (d2 >= p.r * p.r || d2 < 1e-12) return;
    const d = Math.sqrt(d2), ux = dx / d, uy = dy / d;
    p.x += ux * (p.r - d); p.y += uy * (p.r - d);
    nx += ux; ny += uy; hit = true; onLine = true;
    if (type !== 'n') special = true;
    if (type === 't') traps.touch(s, traps.now);
    else if (type === 'h') honey = true;
    else if (type === 'b') {
      const l = Math.hypot(s.x2 - s.x1, s.y2 - s.y1) || 1;
      bx += (s.x2 - s.x1) / l; by += (s.y2 - s.y1) / l;
    } else if (type === 'o') bouncy = true;
    else if (type === 'g') grav = true;
  });
  // Movers, after the lines: a point caught between one and a line ends up
  // pushed into the line, and on the last pass that is a crush.
  for (let i = 0; i < movers.n; i++) {
    const m = movers.list[i];
    if (m.shape === DISC) {
      const { d, ux, uy } = discDist(m, p.x, p.y);
      if (d >= p.r) continue;
      const depth = p.r - d;
      p.x += ux * depth; p.y += uy * depth;
      nx += ux; ny += uy; hit = true; special = true;
      // The surface there moves round the hub: ω × r.
      const sx = p.x - ux * p.r - m.x1, sy = p.y - uy * p.r - m.y1;
      if (depth > deep) { deep = depth; mx = -sy * m.spin; my = sx * m.spin; }
      hard = true;
      if (last && onLine && depth > p.r * 0.6) crush = true; // crushed against a line
      continue;
    }
    let qx = m.x1, qy = m.y1, u = 0, ex = 0, ey = 0, el = 0;
    if (m.shape === SEG) {
      ex = m.x2 - m.x1; ey = m.y2 - m.y1;
      const l2 = ex * ex + ey * ey;
      el = Math.sqrt(l2);
      u = l2 ? ((p.x - m.x1) * ex + (p.y - m.y1) * ey) / l2 : 0;
      u = u < 0 ? 0 : u > 1 ? 1 : u;
      qx = m.x1 + ex * u; qy = m.y1 + ey * u;
    }
    const R = p.r + m.th;
    let dx = p.x - qx, dy = p.y - qy;
    const d2 = dx * dx + dy * dy;
    if (d2 >= R * R) continue;
    // How far the mover's surface moved here this step: the blend of its ends' motion.
    let vx = m.vx1 + (m.vx2 - m.vx1) * u, vy = m.vy1 + (m.vy2 - m.vy1) * u;
    let d = Math.sqrt(d2);
    if (d < 1e-6) { // dead centre: back out the way it came, relative to the mover
      dx = p.ox - (qx - vx); dy = p.oy - (qy - vy); d = Math.hypot(dx, dy);
      if (d < 1e-6) { dx = 0; dy = -1; d = 1; }
    }
    const ux = dx / d, uy = dy / d, loose = (m.flags & PUSH) !== 0;
    let depth = R - Math.min(d, R);
    if (loose) {
      // A loose block: both move out of it, each by the other's mass.
      depth -= movers.give(m, qx + ux * m.th, qy + uy * m.th, ux, uy, depth, RIDE_UNIT / p.im, ((p.x - p.ox) * ux + (p.y - p.oy) * uy) / DT);
      vx = m.vx1 + (m.vx2 - m.vx1) * u; vy = m.vy1 + (m.vy2 - m.vy1) * u;
    }
    p.x += ux * depth; p.y += uy * depth;
    nx += ux; ny += uy; hit = true; special = true;
    if (depth > deep) {
      deep = depth; mx = vx; my = vy;
      if (m.belt && el > 0) { mx += (ex / el) * m.belt; my += (ey / el) * m.belt; }
      belt = m.belt !== 0;
    }
    if (m.flags & KILL) kill = true;
    if (m.flags & BOUNCES) bouncy = true;
    if (!(m.flags & SOFT)) hard = true;
    if (m.tag >= 0) movers.onTouch(m.tag, ux, uy);
    // Crushed: still deep in something moving after the last pass, against a line (a belt's surface doesn't count).
    if (last && onLine && depth > p.r * 0.6 && !loose && moving(m)) crush = true;
  }
  if (!hit) return null;
  const l = Math.hypot(nx, ny) || 1;
  return { x: nx / l, y: ny / l, bx, by, bouncy, grav, honey, mx, my, kill, crush, plain: onLine && !special, belt, hard: hard || onLine };
}

/**
 * Forget the previous step, so drawing shows exactly where the points are:
 * after a teleport (turning around, respawning) or while the ride stands still.
 */
export function settle(b: Ride): void {
  for (const p of b.pts) { p.px = p.x; p.py = p.y; p.pang = p.ang; }
}

/** Centre of mass. */
export function centre(pts: readonly { x: number; y: number; im: number }[]): Vec {
  let x = 0, y = 0, m = 0;
  for (const p of pts) { const w = 1 / p.im; x += p.x * w; y += p.y * w; m += w; }
  return { x: x / m, y: y / m };
}

/** A stick counts for touching: after a crash only the stiff ones (the soft braces cut across bent limbs). */
const touchStick = (b: Ride, s: Stick): boolean => !b.crashed || s[3] >= 1;

/**
 * Each ride's solid triangles (three points joined by counted sticks), by its
 * sticks, before and after a crash: which sticks count changes with it, and a
 * riderless crash (the truck) keeps the same sticks.
 */
const solids = [new WeakMap<Stick[], [number, number, number][]>(), new WeakMap<Stick[], [number, number, number][]>()];
function solidsOf(b: Ride): [number, number, number][] {
  const cache = solids[b.crashed ? 1 : 0];
  let tris = cache.get(b.sticks);
  if (tris) return tris;
  const joined = new Set(b.sticks.filter((s) => touchStick(b, s)).map(([i, j]) => `${Math.min(i, j)},${Math.max(i, j)}`));
  const has = (i: number, j: number): boolean => joined.has(`${i},${j}`);
  tris = [];
  const n = b.pts.length;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (has(i, j)) for (let k = j + 1; k < n; k++) if (has(i, k) && has(j, k)) tris.push([i, j, k]);
  cache.set(b.sticks, tris);
  return tris;
}

/** Is (x, y) inside the triangle of points i, j, k? */
function inTri(b: Ride, [i, j, k]: [number, number, number], x: number, y: number): boolean {
  const p = b.pts[i], q = b.pts[j], r = b.pts[k];
  const s1 = (q.x - p.x) * (y - p.y) - (q.y - p.y) * (x - p.x);
  const s2 = (r.x - q.x) * (y - q.y) - (r.y - q.y) * (x - q.x);
  const s3 = (p.x - r.x) * (y - r.y) - (p.y - r.y) * (x - r.x);
  return (s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0);
}

/**
 * Does the point a, or the segment a-b, come within r of the ride? The ride
 * is its points (each by its own radius too), its sticks and the triangles
 * they close: the frame and the rider's body between the wheels and the
 * head, which the points alone leave open on the tall rides (a scooter's
 * head is 63 px above its wheels).
 */
export function rideTouches(b: Ride, r: number, ax: number, ay: number, bx = ax, by = ay): boolean {
  for (const p of b.pts) if (segDist2(p.x, p.y, ax, ay, bx, by) < (p.r + r) ** 2) return true;
  for (const s of b.sticks) {
    if (!touchStick(b, s)) continue;
    const p = b.pts[s[0]], q = b.pts[s[1]];
    if (segSegDist2(ax, ay, bx, by, p.x, p.y, q.x, q.y) < r * r) return true;
  }
  // Wholly inside: a segment that isn't would have crossed a stick.
  return solidsOf(b).some((t) => inTri(b, t, ax, ay));
}

/** Centre of mass one step ago. */
export const oldCentre = (pts: readonly BodyPoint[]): Vec => centre(pts.map((p) => ({ x: p.ox, y: p.oy, im: p.im })));

/** Lean: spin the whole vehicle about its centre of mass, up to a top speed. */
function lean(b: Ride, dir: number): void {
  const c = centre(b.pts);
  let L = 0, I = 0;
  for (const p of b.pts) {
    const m = 1 / p.im, rx = p.x - c.x, ry = p.y - c.y;
    L += m * (rx * (p.y - p.oy) - ry * (p.x - p.ox)) / DT;
    I += m * (rx * rx + ry * ry);
  }
  if ((L / I) * dir > MAX_SPIN) return;
  const th = dir * b.def.lean * DT * DT;
  for (const p of b.pts) {
    const rx = p.x - c.x, ry = p.y - c.y;
    p.x -= ry * th; p.y += rx * th;
  }
}

/** Share of a per-second rate lost per step. */
const perStep = (rate: number): number => 1 - Math.exp(-rate * DT);

/**
 * Gravity's pull back down a slope (unit direction tx, ty the way we're going),
 * per step: 0 on the flat or downhill, at most a HILL_ASSIST_MAX slope's.
 */
const slopePull = (gx: number, gy: number, tx: number, ty: number): number =>
  Math.min(Math.max(0, -(gx * tx + gy * ty)), Math.hypot(gx, gy) * HILL_ASSIST_MAX);

/**
 * Damp the soft sticks (stiffness under 1): take part of the speed at which
 * each is stretching or squashing, shared by inverse mass, so the rider and
 * the suspension settle after a bump instead of springing the wheels off it.
 */
function dampSprings(b: Ride): void {
  const K = perStep(b.def.springDamp ?? SPRING_DAMP);
  for (const [ia, ib, , k] of b.sticks) {
    if (k >= 1) continue;
    const a = b.pts[ia], c = b.pts[ib];
    const dx = c.x - a.x, dy = c.y - a.y, d = Math.hypot(dx, dy) || 1e-6, ux = dx / d, uy = dy / d;
    const rv = ((c.x - c.ox) - (a.x - a.ox)) * ux + ((c.y - c.oy) - (a.y - a.oy)) * uy;
    const w = a.im + c.im, j = rv * K / w;
    // v = x - ox, so raising a velocity by dv lowers ox by dv.
    a.ox -= ux * j * a.im; a.oy -= uy * j * a.im;
    c.ox += ux * j * c.im; c.oy += uy * j * c.im;
  }
}

/** Rotational drag: take part of the vehicle's spin about its centre of mass. */
function spinDrag(b: Ride): void {
  const c = centre(b.pts);
  let L = 0, I = 0;
  for (const p of b.pts) {
    const m = 1 / p.im, rx = p.x - c.x, ry = p.y - c.y;
    L += m * (rx * (p.y - p.oy) - ry * (p.x - p.ox));
    I += m * (rx * rx + ry * ry);
  }
  if (I < 1e-6) return;
  const w = (L / I) * perStep(b.def.spinDrag ?? SPIN_DRAG); // rad per step to take off
  // The spin moves each point at (-w ry, w rx); remove that from its velocity.
  for (const p of b.pts) {
    const rx = p.x - c.x, ry = p.y - c.y;
    p.ox -= w * ry; p.oy += w * rx;
  }
}

/** Sticky lines pull nearby points (not the head) onto the nearest of them. */
function stick(b: Ride, dt2: number): void {
  for (const p of b.pts) {
    if (p.kind === 'head') continue;
    const reach = p.r + STICK_REACH;
    let best: [number, number] | null = null, bd = reach * reach;
    near(p.x, p.y, reach, (s) => {
      if (rideType(s.type) !== 'k') return;
      const [qx, qy] = closestOnSeg(p.x, p.y, s), d = (qx - p.x) ** 2 + (qy - p.y) ** 2;
      if (d < bd) { bd = d; best = [qx, qy]; }
    });
    if (!best) continue;
    const [bx, by] = best as [number, number];
    const d = Math.sqrt(bd) || 1;
    p.x += (bx - p.x) / d * STICK * dt2;
    p.y += (by - p.y) / d * STICK * dt2;
  }
}

/**
 * Hover pads: push each one away from the nearest solid line within its
 * hover height, harder the closer it is, with damping against bobbing. Boost
 * and gravity lines work through the cushion. While a pad hovers, gas pushes
 * the whole vehicle the way it faces and brake slows it.
 */
function hover(b: Ride, keys: Readonly<Controls>, dt2: number): void {
  const h = b.def.hover;
  if (!h) return;
  const pads = b.pts.filter((p) => p.kind === 'hover');
  const load = (b.mass * G * Math.max(0, b.gHere)) / pads.length;
  let held = false, sx = 0, sy = 0;
  for (const p of pads) {
    let best: Seg | null = null, bx = 0, by = 0, bd = h.height * h.height;
    near(p.x, p.y, h.height, (s) => {
      if (rideType(s.type) === 's' || crumbled(s)) return;
      const [qx, qy] = closestOnSeg(p.x, p.y, s), d = (qx - p.x) ** 2 + (qy - p.y) ** 2;
      if (d < bd) { bd = d; best = s; bx = qx; by = qy; }
    });
    if (!best) continue;
    const s = best as Seg, type = rideType(s.type);
    held = true;
    if (type === 'n') p.foot = { x: bx, y: by, nx: p.x - bx, ny: p.y - by };
    const d = Math.sqrt(bd) || 1e-6, nx = (p.x - bx) / d, ny = (p.y - by) / d;
    // For hill power, only ground underneath counts (within 60 degrees of up), not a wall ahead.
    if (-(nx * b.gx + ny * b.gy) > 0.5 * Math.hypot(b.gx, b.gy)) p.touchT = b.t;
    sx += nx; sy += ny;
    const vn = (p.vx * nx + p.vy * ny) / DT;
    const f = Math.max(0, load * (h.lift * (1 - d / h.height) - (h.damp * vn) / G));
    p.x += nx * f * p.im * dt2; p.y += ny * f * p.im * dt2;
    if (type === 'b') {
      const l = Math.hypot(s.x2 - s.x1, s.y2 - s.y1) || 1;
      p.x += ((s.x2 - s.x1) / l) * BOOST * dt2; p.y += ((s.y2 - s.y1) / l) * BOOST * dt2;
    } else if (type === 'g' && b.gScale) { b.gx = -nx * G; b.gy = -ny * G; }
    else if (type === 'h') { p.ox = p.x - (p.x - p.ox) * (1 - HONEY * 2); p.oy = p.y - (p.y - p.oy) * (1 - HONEY * 2); } // hovering over honey: a drag
  }
  if (held) ground(b, sx, sy);
  if (!held || b.crashed || !(keys.gas || keys.brake)) return;
  const [R, F] = b.pts, l = Math.hypot(F.x - R.x, F.y - R.y) || 1;
  const fx = ((F.x - R.x) / l) * b.dir, fy = ((F.y - R.y) / l) * b.dir;
  let v = 0; // speed the way it faces, px per step
  for (const p of b.pts) v += (p.vx * fx + p.vy * fy) / p.im;
  v /= b.mass;
  let dv = 0;
  if (keys.gas && v < b.def.topSpeed * DT) {
    // Hill power, as for wheels: push against part of the slope's pull the way it faces,
    // only with every pad over ground (nosed into a wall, it would push up it).
    const allHeld = pads.every((p) => b.t - p.touchT <= HILL_TOUCH_T);
    const pull = !allHeld ? 0 : slopePull(b.gx * b.gHere * dt2, b.gy * b.gHere * dt2, fx, fy) * (b.def.hillAssist ?? HILL_ASSIST);
    dv = Math.min(b.def.topSpeed * DT - v, b.def.accel * dt2 + pull);
  }
  if (keys.brake) dv = -Math.sign(v) * Math.min(Math.abs(v), b.def.brake * dt2);
  for (const p of b.pts) { p.x += fx * dv; p.y += fy * dv; }
}

/** Share of gravity the fields leave on the ride as a whole, weighted by mass. */
function fieldGravity(b: Ride): number {
  let s = 0, m = 0;
  for (const p of b.pts) {
    let g = 1;
    for (let i = 0; i < fields.n; i++) { const f = fields.list[i]; if (f.g !== 1) { const w = fieldWeight(f, p.x, p.y); if (w) g *= 1 - w * (1 - f.g); } }
    s += g / p.im; m += 1 / p.im;
  }
  return m ? s / m : 1;
}

/**
 * Advance the ride one fixed step. `onHeadHit` runs the moment the rider's
 * head touches a line (the caller turns that into a crash).
 */
export function step(b: Ride, held: Readonly<Controls>, onHit: (b: Ride, why: HitWhy) => void): void {
  const dt2 = DT * DT, cap = MAX_V * DT, keep = AIR * (1 - b.damp);
  const keys = hasControls(b.def) ? held : NO_KEYS;
  const fieldsOn = fields.n > 0;
  b.gHere = fieldsOn ? b.gScale * fieldGravity(b) : b.gScale;
  const gx = b.gx * b.gHere * dt2, gy = b.gy * b.gHere * dt2;
  const gx1 = b.gx * b.gScale * dt2, gy1 = b.gy * b.gScale * dt2;
  settle(b);
  for (const p of b.pts) {
    let vx = (p.x - p.ox) * keep, vy = (p.y - p.oy) * keep;
    const sp = Math.hypot(vx, vy);
    if (sp > cap) { vx *= cap / sp; vy *= cap / sp; }
    p.ox = p.x; p.oy = p.y;
    if (fieldsOn) {
      // Each point its own gravity and wind: a vehicle half in a bubble is pulled by half.
      let g = 1;
      for (let i = 0; i < fields.n; i++) {
        const f = fields.list[i], w = fieldWeight(f, p.x, p.y);
        if (!w) continue;
        if (f.g !== 1) g *= 1 - w * (1 - f.g);
        if (f.wind) {
          const along = vx * f.ux + vy * f.uy, dv = (f.wind * DT - along) * perStep(f.drag) * w;
          vx += f.ux * dv; vy += f.uy * dv;
        }
      }
      p.x += vx + gx1 * g; p.y += vy + gy1 * g;
    } else { p.x += vx + gx; p.y += vy + gy; }
    p.vx = vx; p.vy = vy; // before collisions, for bouncy lines
    p.cn = null;
    p.foot = null;
  }
  if (!b.crashed) { dampSprings(b); spinDrag(b); } // a crashed rider stays floppy
  stick(b, dt2);
  hover(b, keys, dt2);
  const l = b.crashed ? 0 : (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  if (l) lean(b, l);
  for (let it = 0; it < ITER; it++) {
    for (const s of b.sticks) relax(b.pts[s[0]], b.pts[s[1]], s[2], s[3]);
    for (const p of b.pts) { const n = collide(p, it === ITER - 1); if (n) p.cn = n; }
  }
  const rear = b.dir > 0 ? 0 : 1;
  // Hill power only with every wheel down (see HILL_TOUCH_T).
  for (const p of b.pts) if (p.cn) p.touchT = b.t;
  const allDown = b.pts.every((p) => p.kind !== 'wheel' || b.t - p.touchT <= HILL_TOUCH_T);
  let gnx = 0, gny = 0, grounded = false;
  // Contacts: no sinking, wheels roll and drive, everything else rubs.
  for (const p of b.pts) {
    const wheel = p.kind === 'wheel';
    const d = b.def.drive;
    const driven = wheel && !b.crashed && (d === 'both' || p.i === (d === 'rear' ? rear : d));
    if (!p.cn) {
      if (wheel) {
        if (driven && keys.gas) p.spin += (b.dir * b.def.topSpeed * DT / p.r - p.spin) * 0.02;
        p.spin *= keys.brake && !b.crashed ? 0.9 : 0.999;
        p.ang += p.spin;
      }
      continue;
    }
    const c = p.cn, nx = c.x, ny = c.y, tx = -ny, ty = nx; // tangent: "forward" along the surface, clockwise
    if (!b.crashed) {
      if (c.crush) onHit(b, 'crush');
      else if (c.kill) onHit(b, 'kill');
      else if (p.kind === 'head' && b.def.crash && c.hard) onHit(b, 'head');
    }
    if (!b.crashed && (p.kind === 'wheel' || p.kind === 'skid')) {
      gnx += nx; gny += ny; grounded = true;
      if (c.plain) p.foot = { x: p.x - nx * p.r, y: p.y - ny * p.r, nx, ny };
    }
    // Gravity now pulls into this line (not in zero-G: there is none to turn).
    if (c.grav && p.kind !== 'head' && b.gScale) { b.gx = -nx * G; b.gy = -ny * G; }
    // On something moving, everything below works on velocity relative to it,
    // and its own is added back at the end: a platform carries you, a ball
    // knocks you with its own speed.
    const vx = p.x - p.ox - c.mx, vy = p.y - p.oy - c.my;
    let vn = vx * nx + vy * ny, vt = vx * tx + vy * ty;
    if (c.bouncy) {
      // Pushing the point out of the line has already stopped its fall, so
      // bounce off the speed it hit with.
      const vin = (p.vx - c.mx) * nx + (p.vy - c.my) * ny;
      if (vin < 0) vn = Math.max(vn, -vin * BOUNCY, vin < -80 * DT ? POP * DT : 0);
    } else if (vn < 0) vn = -vn * BOUNCE;
    if (c.bx || c.by) vt += (c.bx * tx + c.by * ty) / (Math.hypot(c.bx, c.by) || 1) * BOOST * dt2;
    if (c.mx || c.my) {
      // A moving platform takes you along at rest; your own momentum mostly
      // carries on. Not on the gas: then the pull would fight you driving on or off.
      // A belt grips harder, in step with its speed, so a fast one takes you along as soon as you land.
      const pull = keys.gas && !b.crashed ? 0 : c.belt ? Math.max(GRIP_PULL * dt2, Math.hypot(c.mx, c.my) * BELT_GRIP * DT) : GRIP_PULL * dt2;
      vt = Math.abs(vt) <= pull ? 0 : (vt - Math.sign(vt) * pull) * (1 - GRIP);
    }
    if (wheel) {
      if (driven && keys.gas) {
        const top = b.def.topSpeed * DT;
        // Gravity's pull back down the slope, per step (0 on the flat or downhill), up to a HILL_ASSIST_MAX slope's.
        const pull = allDown ? slopePull(gx, gy, tx * b.dir, ty * b.dir) * (b.def.hillAssist ?? HILL_ASSIST) : 0;
        if (vt * b.dir < top) vt = b.dir * Math.min(top, vt * b.dir + b.def.accel * b.push * dt2 + pull * b.push);
      }
      if (keys.brake && !b.crashed) { // a firm, limited stop, shared by both wheels
        const dv = b.def.brake * b.mass / 2 * dt2;
        vt = Math.abs(vt) <= dv ? 0 : vt - Math.sign(vt) * dv;
      }
      vt *= ROLL;
      if (c.honey) vt = honeyed(vt); // after the motor, so gas can't push through it
      p.spin = vt / p.r;
      p.ang += p.spin;
    } else {
      vt *= 1 - (p.kind === 'skid' || p.kind === 'hover' ? SLIDE : RUB);
      if (c.honey) vt = honeyed(vt);
    }
    p.ox = p.x - (nx * vn + tx * vt) - c.mx;
    p.oy = p.y - (ny * vn + ty * vt) - c.my;
  }
  if (grounded) ground(b, gnx, gny);
  b.t += DT;
}

/** Something under the wheels (or the pads) this step: remember the way off it, for jumping. */
function ground(b: Ride, nx: number, ny: number): void {
  const l = Math.hypot(nx, ny);
  if (l < 1e-6) return;
  b.groundT = b.t + DT;
  b.gnx = nx / l; b.gny = ny / l;
}

/** Speed of the centre of mass, px per step. */
function comVel(b: Ride): Vec {
  let x = 0, y = 0, m = 0;
  for (const p of b.pts) { const w = 1 / p.im; x += (p.x - p.ox) * w; y += (p.y - p.oy) * w; m += w; }
  return { x: x / m, y: y / m };
}

/**
 * Add a velocity (px/s) to the ride: by default the same to every point, so
 * it's thrown without a twist; `share` gives each point its part of it (a
 * crashed rider thrown off the vehicle). It never takes the centre of mass
 * past 0.9 MAX_V, or past the speed it had if that was more: a kick may slow
 * you, never cap you.
 */
export function addVelocity(b: Ride, vx: number, vy: number, share: (p: BodyPoint) => number = () => 1): void {
  const v = comVel(b), most = Math.max(1, ...b.pts.map(share));
  // Capped for the point given the most of it, so none goes past the cap.
  let nx = v.x + vx * DT * most, ny = v.y + vy * DT * most;
  const sp = Math.hypot(nx, ny), cap = Math.max(MAX_V * DT * 0.9, Math.hypot(v.x, v.y));
  if (sp > cap) { nx *= cap / sp; ny *= cap / sp; }
  const dx = (nx - v.x) / most, dy = (ny - v.y) / most;
  for (const p of b.pts) { const k = share(p); p.ox -= dx * k; p.oy -= dy * k; }
}

/** Stood on something within `coyote` seconds? */
export const onGround = (b: Ride, coyote: number): boolean => b.t - b.groundT <= coyote;

/**
 * Jump at `speed` px/s off what we last stood on (the way its surface faces,
 * so a loop or a slope throws you off it, not straight up); off nothing,
 * against gravity, or the vehicle's own up in zero-G.
 */
export function jump(b: Ride, speed: number, grounded: boolean): void {
  let nx = b.gnx, ny = b.gny;
  if (!grounded) {
    const gl = Math.hypot(b.gx, b.gy);
    if (Math.abs(b.gHere) > 0.05 && gl) { const k = Math.sign(b.gHere); nx = (-b.gx / gl) * k; ny = (-b.gy / gl) * k; }
    else {
      // Wheels to head (or the truck's roof): the vehicle's up.
      const [R, F] = b.pts, c = centre(b.pts), mx = (R.x + F.x) / 2, my = (R.y + F.y) / 2, l = Math.hypot(c.x - mx, c.y - my) || 1;
      nx = (c.x - mx) / l; ny = (c.y - my) / l;
    }
  }
  // Cancel any fall into the surface first, so the hop is the same size every time.
  const v = comVel(b), into = (v.x * nx + v.y * ny) / DT;
  addVelocity(b, nx * (speed - Math.min(0, into)), ny * (speed - Math.min(0, into)));
  b.groundT = -1;
}
