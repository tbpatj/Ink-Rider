// Physics: points joined by sticks, Verlet integration.
import type { Vec } from '../util/math';
import { closestOnSeg, near, type Seg } from '../track/track';
import {
  AIR, BOOST, BOUNCE, BOUNCY, DT, G, GRIP, HONEY, HONEY_TOP, ITER, MAX_SPIN, MAX_V, POP, ROLL, RUB, SLIDE, STICK, STICK_REACH, TRAP_DELAY,
} from './constants';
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
  /** Touched something deadly (spikes), or got crushed by something moving. */
  kill: boolean;
}

/**
 * Something solid besides the lines, as it is this step: a thick segment (a
 * moving platform, a gate's bar, a strip of spikes) or a ball (a pendulum's,
 * a tennis ball). Filled by game/hazards.ts before each step; physics only
 * reads it. The list is reused step to step: the first `n` are live.
 */
export interface Mover {
  ball: boolean;
  /** A segment's ends, or a ball's centre (x1, y1). */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Half the segment's thickness, or the ball's radius. */
  th: number;
  /** How far it moved this step. */
  vx: number;
  vy: number;
  kill: boolean;
  bouncy: boolean;
  /** A tennis ball's tag: it pops on hitting us (onPop). -1 for anything else. */
  tag: number;
}

export const movers = { list: [] as Mover[], n: 0, onPop: (_tag: number): void => {} };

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
  /**
   * Trap lines this ride has touched, and its time then: they give way
   * TRAP_DELAY later. Per ride, so every respawn (and round) has them back.
   */
  crumble: Map<Seg, number>;
}

/** Has this trap line given way under this ride? */
export const crumbled = (b: Ride, s: Seg): boolean => {
  if (s.type !== 't') return false;
  const t0 = b.crumble.get(s);
  return t0 !== undefined && b.t - t0 >= TRAP_DELAY;
};

/** How far a touched trap is through giving way (0 untouched, 1 gone), for drawing. */
export const crumbleK = (b: Ride, s: Seg): number => {
  const t0 = b.crumble.get(s);
  return t0 === undefined ? 0 : Math.min(1, (b.t - t0) / TRAP_DELAY);
};

export interface Controls {
  gas: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
}

/** What the sled's rider can do: nothing. */
const NO_KEYS: Readonly<Controls> = { gas: false, brake: false, left: false, right: false };

export function newPoint(i: number, x: number, y: number, ox: number, oy: number, r: number, im: number, kind: PointKind): BodyPoint {
  return { i, x, y, ox, oy, r, im, kind, ang: 0, spin: 0, cn: null, vx: 0, vy: 0, px: x, py: y, pang: 0 };
}

/** Whether a point overlaps a solid line. */
function touchesLine(p: BodyPoint): boolean {
  let hit = false;
  near(p.x, p.y, p.r, (s) => {
    if (hit || s.type === 's') return;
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
  return { v, def, pts, sticks, push, mass, dir: 1, gx, gy, crashed: false, paused, lost: false, t: 0, crashes, crumble: new Map() };
}

/** Speed along honey after a step on it: always a little slower, much slower above HONEY_TOP. */
function honeyed(vt: number): number {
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
function collide(b: Ride, p: BodyPoint, last: boolean): Contact | null {
  let nx = 0, ny = 0, hit = false, bx = 0, by = 0, bouncy = false, grav = false, honey = false;
  let mx = 0, my = 0, deep = 0, kill = false;
  near(p.x, p.y, p.r, (s) => {
    if (s.type === 's' || crumbled(b, s)) return;
    const [qx, qy] = closestOnSeg(p.x, p.y, s);
    const dx = p.x - qx, dy = p.y - qy, d2 = dx * dx + dy * dy;
    if (d2 >= p.r * p.r || d2 < 1e-12) return;
    const d = Math.sqrt(d2), ux = dx / d, uy = dy / d;
    p.x += ux * (p.r - d); p.y += uy * (p.r - d);
    nx += ux; ny += uy; hit = true;
    if (s.type === 't') { if (!b.crumble.has(s)) b.crumble.set(s, b.t); }
    else if (s.type === 'h') honey = true;
    else if (s.type === 'b') {
      const l = Math.hypot(s.x2 - s.x1, s.y2 - s.y1) || 1;
      bx += (s.x2 - s.x1) / l; by += (s.y2 - s.y1) / l;
    } else if (s.type === 'o') bouncy = true;
    else if (s.type === 'g') grav = true;
  });
  // Movers, after the lines: a point caught between one and a line ends up
  // pushed into the line, and on the last pass that is a crush.
  for (let i = 0; i < movers.n; i++) {
    const m = movers.list[i];
    let qx = m.x1, qy = m.y1;
    if (!m.ball) {
      const ex = m.x2 - m.x1, ey = m.y2 - m.y1, l2 = ex * ex + ey * ey;
      let t = l2 ? ((p.x - m.x1) * ex + (p.y - m.y1) * ey) / l2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      qx = m.x1 + ex * t; qy = m.y1 + ey * t;
    }
    const R = p.r + m.th;
    let dx = p.x - qx, dy = p.y - qy;
    const d2 = dx * dx + dy * dy;
    if (d2 >= R * R) continue;
    let d = Math.sqrt(d2);
    if (d < 1e-6) { // dead centre: back out the way it came, relative to the mover
      dx = p.ox - (qx - m.vx); dy = p.oy - (qy - m.vy); d = Math.hypot(dx, dy);
      if (d < 1e-6) { dx = 0; dy = -1; d = 1; }
    }
    const ux = dx / d, uy = dy / d, depth = R - Math.min(d, R);
    p.x += ux * depth; p.y += uy * depth;
    nx += ux; ny += uy; hit = true;
    if (depth > deep) { deep = depth; mx = m.vx; my = m.vy; }
    if (m.kill) kill = true;
    if (m.bouncy) bouncy = true;
    if (m.tag >= 0) movers.onPop(m.tag);
    if (last && depth > p.r * 0.6 && (m.vx || m.vy)) kill = true; // crushed
  }
  if (!hit) return null;
  const l = Math.hypot(nx, ny) || 1;
  return { x: nx / l, y: ny / l, bx, by, bouncy, grav, honey, mx, my, kill };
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

/** Sticky lines pull nearby points (not the head) onto the nearest of them. */
function stick(b: Ride, dt2: number): void {
  for (const p of b.pts) {
    if (p.kind === 'head') continue;
    const reach = p.r + STICK_REACH;
    let best: [number, number] | null = null, bd = reach * reach;
    near(p.x, p.y, reach, (s) => {
      if (s.type !== 'k') return;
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
  const load = (b.mass * G) / pads.length;
  let held = false;
  for (const p of pads) {
    let best: Seg | null = null, bx = 0, by = 0, bd = h.height * h.height;
    near(p.x, p.y, h.height, (s) => {
      if (s.type === 's' || crumbled(b, s)) return;
      const [qx, qy] = closestOnSeg(p.x, p.y, s), d = (qx - p.x) ** 2 + (qy - p.y) ** 2;
      if (d < bd) { bd = d; best = s; bx = qx; by = qy; }
    });
    if (!best) continue;
    const s = best as Seg;
    held = true;
    const d = Math.sqrt(bd) || 1e-6, nx = (p.x - bx) / d, ny = (p.y - by) / d;
    const vn = (p.vx * nx + p.vy * ny) / DT;
    const f = Math.max(0, load * (h.lift * (1 - d / h.height) - (h.damp * vn) / G));
    p.x += nx * f * p.im * dt2; p.y += ny * f * p.im * dt2;
    if (s.type === 'b') {
      const l = Math.hypot(s.x2 - s.x1, s.y2 - s.y1) || 1;
      p.x += ((s.x2 - s.x1) / l) * BOOST * dt2; p.y += ((s.y2 - s.y1) / l) * BOOST * dt2;
    } else if (s.type === 'g') { b.gx = -nx * G; b.gy = -ny * G; }
    else if (s.type === 'h') { p.ox = p.x - (p.x - p.ox) * (1 - HONEY * 2); p.oy = p.y - (p.y - p.oy) * (1 - HONEY * 2); } // hovering over honey: a drag
  }
  if (!held || b.crashed || !(keys.gas || keys.brake)) return;
  const [R, F] = b.pts, l = Math.hypot(F.x - R.x, F.y - R.y) || 1;
  const fx = ((F.x - R.x) / l) * b.dir, fy = ((F.y - R.y) / l) * b.dir;
  let v = 0; // speed the way it faces, px per step
  for (const p of b.pts) v += (p.vx * fx + p.vy * fy) / p.im;
  v /= b.mass;
  let dv = 0;
  if (keys.gas && v < b.def.topSpeed * DT) dv = Math.min(b.def.topSpeed * DT - v, b.def.accel * dt2);
  if (keys.brake) dv = -Math.sign(v) * Math.min(Math.abs(v), b.def.brake * dt2);
  for (const p of b.pts) { p.x += fx * dv; p.y += fy * dv; }
}

/**
 * Advance the ride one fixed step. `onHeadHit` runs the moment the rider's
 * head touches a line (the caller turns that into a crash).
 */
export function step(b: Ride, held: Readonly<Controls>, onHeadHit: (b: Ride) => void): void {
  const dt2 = DT * DT, cap = MAX_V * DT;
  const keys = hasControls(b.def) ? held : NO_KEYS;
  settle(b);
  for (const p of b.pts) {
    let vx = (p.x - p.ox) * AIR, vy = (p.y - p.oy) * AIR;
    const sp = Math.hypot(vx, vy);
    if (sp > cap) { vx *= cap / sp; vy *= cap / sp; }
    p.ox = p.x; p.oy = p.y;
    p.x += vx + b.gx * dt2; p.y += vy + b.gy * dt2;
    p.vx = vx; p.vy = vy; // before collisions, for bouncy lines
    p.cn = null;
  }
  stick(b, dt2);
  hover(b, keys, dt2);
  if (!b.crashed) {
    const l = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    if (l) lean(b, l);
  }
  for (let it = 0; it < ITER; it++) {
    for (const s of b.sticks) relax(b.pts[s[0]], b.pts[s[1]], s[2], s[3]);
    for (const p of b.pts) { const n = collide(b, p, it === ITER - 1); if (n) p.cn = n; }
  }
  const rear = b.dir > 0 ? 0 : 1;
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
    if (!b.crashed && (c.kill || (p.kind === 'head' && b.def.crash))) onHeadHit(b);
    if (c.grav && p.kind !== 'head') { b.gx = -nx * G; b.gy = -ny * G; } // gravity now pulls into this line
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
    if (c.mx || c.my) vt *= 1 - GRIP; // a moving platform takes you with it (the motor still drives)
    if (wheel) {
      if (driven && keys.gas) {
        const top = b.def.topSpeed * DT;
        if (vt * b.dir < top) vt = b.dir * Math.min(top, vt * b.dir + b.def.accel * b.push * dt2);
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
  b.t += DT;
}
