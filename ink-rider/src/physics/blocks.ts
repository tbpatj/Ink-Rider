// Loose blocks: boxes with a size and a mass that fall, slide, tip over,
// stack and get shoved about (docs/plan-push-blocks.md). A small rigid body
// engine, on the same 1/240 s step as the rides:
//
//   1. gravity, bubbles and wind change each block's speed;
//   2. what touches what: lines, other blocks, the objects' moving parts;
//   3. impulses at those contacts, gone over a few times, starting from last
//      step's (so a stack stands still), with friction;
//   4. everything moves, and what still overlaps is eased apart.
//
// A ride doesn't take part in that. It meets a block as one of the movers
// (body.ts), as it does a platform, and gives back what it does to it:
// giveWay (a ride overlaps one, both move by their masses), shove (the runner
// pushes one along) and press (weight on it).
//
// This module knows nothing of the objects or the network: game/blocks.ts does.
import { crumbled, fieldWeight, GIVEN, movers, PUSH, SEG, type Field, type Mover } from './body';
import { BOOST, DT, G } from './constants';
import { rideType } from '../track/content';
import { near, type Seg } from '../track/track';

export interface BlockDef {
  id: string;
  /** Its middle and turn where it was put down. */
  x: number;
  y: number;
  a: number;
  w: number;
  h: number;
  mass: number;
}

export interface Block {
  id: string;
  def: BlockDef;
  hw: number;
  hh: number;
  m: number;
  /** One over its mass, and over its moment of inertia. */
  im: number;
  ii: number;
  x: number;
  y: number;
  a: number;
  c: number;
  s: number;
  /** px/s, and radians/s. */
  vx: number;
  vy: number;
  w: number;
  /** Where it was a step ago, for the drawing and for how far it moved. */
  px: number;
  py: number;
  pa: number;
  /** Where it was put down, and not let go yet: nothing moves it but a touch. */
  home: boolean;
  /** Fell out of the world: back home, and staying there till it's touched or put back. */
  lost: boolean;
  awake: boolean;
  /** How long it has hardly moved, seconds. */
  quiet: number;
  /** Ways it's held: normals of what it rests on that can't move. */
  braces: number[];
  /** Who moved it last (a player's id, '' nobody), and when they did (performance.now(); long before UNTOUCHED: it only fell to them to tell of it). */
  owner: string;
  mine: number;
  /** Shown this far off from where it is, dying away (a correction from someone else). */
  ex: number;
  ey: number;
  ea: number;
}

export const blocks = new Map<string, Block>();

/** Friction, of a block on anything: the share of the load it can hold sideways. */
export const FRICTION = 0.5;
/** On sticky and honey lines. */
const TACKY = 1.3;
/** The runner's mass (a ride's: RIDE_UNIT in body.ts). */
export const RUNNER_M = 70;
/** The runner's push: its force standing still, fading to nothing at this speed. So the heavier, the slower; over ~320 it won't budge. */
const PUSH_F = 160000;
const PUSH_TOP = 260;
/** Faster than this into a block is a knock, not a push, px/s. */
const KNOCK = 40;
/** Nothing here goes faster, px/s. */
const MAX_SPEED = 1500, MAX_TURN = 25;
const ITERATIONS = 10;
/** Overlap left alone, px, and the share of the rest put right each step. */
const SLOP = 0.1, EASE = 0.2;
/** Slower than this (px/s, rad/s) for this long, and it goes to sleep. */
const STILL = 5, STILL_W = 0.08, SLEEP_T = 0.5;
/** Half the thickness of the sides, as the rides meet them (inside its size). */
const SIDE_TH = 2;

function turnTo(b: Block, a: number): void { b.a = a; b.c = Math.cos(a); b.s = Math.sin(a); }

/** Block.mine below this: whoever it belongs to never touched it. */
export const UNTOUCHED = -1e8;

/** It's about to be put somewhere else: what sleeps against it may have nothing under it then. */
export function wakeRound(b: Block): void {
  for (const o of blocks.values()) if (o !== b && !o.awake && !o.home && !apart(o, b)) wake(o);
}

/** Is (x, y) within it? */
export function within(b: Block, x: number, y: number): boolean {
  const dx = x - b.x, dy = y - b.y;
  return Math.abs(dx * b.c + dy * b.s) < b.hw && Math.abs(dy * b.c - dx * b.s) < b.hh;
}

/** Back where it was put down, still. */
export function sendHome(b: Block): void {
  const d = b.def;
  if (!b.home) wakeRound(b);
  b.x = b.px = d.x; b.y = b.py = d.y; turnTo(b, d.a); b.pa = d.a;
  b.vx = b.vy = b.w = 0; b.quiet = 0; b.braces.length = 0;
  b.home = true; b.lost = false; b.awake = false; b.owner = ''; b.mine = -1e9; b.ex = b.ey = b.ea = 0;
}

export function newBlock(def: BlockDef): Block {
  const m = def.mass, b: Block = {
    id: def.id, def, hw: def.w / 2, hh: def.h / 2, m, im: 1 / m, ii: 12 / (m * (def.w * def.w + def.h * def.h)),
    x: 0, y: 0, a: 0, c: 1, s: 0, vx: 0, vy: 0, w: 0, px: 0, py: 0, pa: 0,
    home: true, lost: false, awake: false, quiet: 0, braces: [], owner: '', mine: -1e9, ex: 0, ey: 0, ea: 0,
  };
  sendHome(b);
  return b;
}

export function wake(b: Block): void { b.home = b.lost = false; b.awake = true; b.quiet = 0; }

/** How far its box reaches either side of its middle. */
export const reachX = (b: Block): number => Math.abs(b.c) * b.hw + Math.abs(b.s) * b.hh;
export const reachY = (b: Block): number => Math.abs(b.s) * b.hw + Math.abs(b.c) * b.hh;

// ---- Contacts

/** A rectangle, turned: a block, or a slab of an object. */
interface Box { x: number; y: number; c: number; s: number; hw: number; hh: number }

interface Contact {
  /** What pushes (null: a line or an object's part), and the block pushed, along (nx, ny). */
  a: Block | null;
  b: Block;
  nx: number;
  ny: number;
  x: number;
  y: number;
  /** Overlap, px; below 0 a gap it may close this step. */
  depth: number;
  mu: number;
  /** The speed it's to leave at (a bouncy line). */
  out: number;
  /** The surface's own speed there, px/s. */
  sx: number;
  sy: number;
  key: string;
  /** Impulses so far: along the normal, and across it. */
  jn: number;
  jt: number;
  kn: number;
  kt: number;
}

let contacts: Contact[] = [];
let kept = new Map<string, Contact>();

function touch(a: Block | null, b: Block, nx: number, ny: number, x: number, y: number, depth: number, key: string): Contact {
  const c: Contact = { a, b, nx, ny, x, y, depth, mu: FRICTION, out: 0, sx: 0, sy: 0, key, jn: 0, jt: 0, kn: 0, kt: 0 };
  contacts.push(c);
  return c;
}

const seen = new Set<Seg>();

/** A block against the lines: its corners behind them, and their ends inside it. */
function againstLines(b: Block): boolean {
  let trap = false;
  const R = Math.hypot(b.hw, b.hh), gap = 0.5 + Math.hypot(b.vx, b.vy) * DT + Math.abs(b.w) * R * DT;
  seen.clear();
  near(b.x, b.y, R + gap, (s) => {
    if (seen.has(s)) return;
    seen.add(s);
    const type = rideType(s.type);
    if (type === 's') return;
    if (type === 't') trap = true; // may give way: no sleeping on it
    if (crumbled(s)) return;
    const ex = s.x2 - s.x1, ey = s.y2 - s.y1, l = Math.hypot(ex, ey);
    if (l < 1e-6) return;
    const tx = ex / l, ty = ey / l;
    // Which side of it we're on: the one our middle is.
    let nx = -ty, ny = tx, mid = (b.x - s.x1) * nx + (b.y - s.y1) * ny;
    if (mid < 0) { nx = -nx; ny = -ny; mid = -mid; }
    if (mid > R + gap) return;
    const from = contacts.length;
    // Its ends inside us: out through the nearest side.
    let least = Infinity;
    for (let e = 0; e < 2; e++) {
      const x = e ? s.x2 : s.x1, y = e ? s.y2 : s.y1, dx = x - b.x, dy = y - b.y;
      const u = dx * b.c + dy * b.s, v = -dx * b.s + dy * b.c, du = b.hw - Math.abs(u), dv = b.hh - Math.abs(v);
      if (du <= 0 || dv <= 0) continue;
      const d = Math.min(du, dv);
      least = Math.min(least, d);
      if (du < 0.6 && dv < 0.6) continue; // a joint grazing a corner: the corner's own contact holds it
      const g = du < dv ? Math.sign(u) || 1 : Math.sign(v) || 1;
      if (du < dv) touch(null, b, -b.c * g, -b.s * g, x, y, d, `${b.id}|${s.id}|e${e}`);
      else touch(null, b, b.s * g, -b.c * g, x, y, d, `${b.id}|${s.id}|e${e}`);
    }
    for (let i = 0; i < 4; i++) {
      const u = i & 1 ? b.hw : -b.hw, v = i & 2 ? b.hh : -b.hh, x = b.x + u * b.c - v * b.s, y = b.y + u * b.s + v * b.c;
      const along = (x - s.x1) * tx + (y - s.y1) * ty, d = -((x - s.x1) * nx + (y - s.y1) * ny);
      if (along < 0 || along > l || d < -gap || d > least + 0.6) continue; // (shorter out past the line's end)
      if ((along < 0.6 && hooked(b, s, s.x1, s.y1, -tx, -ty)) || (along > l - 0.6 && hooked(b, s, s.x2, s.y2, tx, ty))) continue;
      touch(null, b, nx, ny, x, y, d, `${b.id}|${s.id}|${i}`);
    }
    for (let i = from; i < contacts.length; i++) {
      const c = contacts[i];
      if (type === 'k' || type === 'h') c.mu = TACKY;
      else if (type === 'o') { const vn = pointV(b, c.x, c.y, c.nx, c.ny); if (vn < -80) c.out = -vn * 0.8; }
      else if (type === 'b' && c.depth > -0.3) { b.vx += tx * BOOST * DT * 0.5; b.vy += ty * BOOST * DT * 0.5; c.mu = 0.05; }
    }
  });
  return trap;
}

/**
 * A corner a hair past a line's end, the rest of the block out beyond it: the
 * cliff under a floor it's sliding off, not a wall in its way. Unless the
 * line goes on from there: then it's just a joint.
 */
function hooked(b: Block, s: Seg, x: number, y: number, tx: number, ty: number): boolean {
  if ((b.x - x) * tx + (b.y - y) * ty < 1) return false;
  let on = false;
  near(x, y, 1, (q) => {
    if (on || q === s || rideType(q.type) === 's') return;
    for (const g of [1, -1]) {
      const px = g > 0 ? q.x1 : q.x2, py = g > 0 ? q.y1 : q.y2, ex = (q.x2 - q.x1) * g, ey = (q.y2 - q.y1) * g;
      if (Math.abs(px - x) + Math.abs(py - y) < 1 && (ex * tx + ey * ty) > 0.7 * Math.hypot(ex, ey)) on = true;
    }
  });
  return !on;
}

/** The speed along (nx, ny) of the spot (x, y) of a block. */
const pointV = (b: Block, x: number, y: number, nx: number, ny: number): number =>
  (b.vx - b.w * (y - b.y)) * nx + (b.vy + b.w * (x - b.x)) * ny;

/** Two boxes: `on` gets each point they touch at, with the way from A to B. Up to two. */
function boxes(A: Box, B: Box, on: (nx: number, ny: number, x: number, y: number, depth: number, n: number) => void): void {
  const dx = B.x - A.x, dy = B.y - A.y;
  // The side they overlap least across. A's, then B's, unless B's is clearly better: so it doesn't flicker.
  let best = -Infinity, ref = 0;
  for (let i = 0; i < 4; i++) {
    const P = i < 2 ? A : B, Q = i < 2 ? B : A, ax = i & 1 ? -P.s : P.c, ay = i & 1 ? P.c : P.s;
    const r = (i & 1 ? P.hh : P.hw) + Math.abs(ax * Q.c + ay * Q.s) * Q.hw + Math.abs(-ax * Q.s + ay * Q.c) * Q.hh;
    const sep = Math.abs(dx * ax + dy * ay) - r;
    if (sep > 0.3) return;
    if (sep > best + 0.05) { best = sep; ref = i; }
  }
  const P = ref < 2 ? A : B, Q = ref < 2 ? B : A, flip = ref < 2 ? 1 : -1, up = ref & 1;
  let nx = up ? -P.s : P.c, ny = up ? P.c : P.s;
  const ox = Q.x - P.x, oy = Q.y - P.y;
  if (ox * nx + oy * ny < 0) { nx = -nx; ny = -ny; }
  const face = up ? P.hh : P.hw, wide = up ? P.hw : P.hh, tx = -ny, ty = nx;
  // The other's side that faces it, cut to its width.
  const u = nx * Q.c + ny * Q.s, v = -nx * Q.s + ny * Q.c;
  let x1: number, y1: number, x2: number, y2: number;
  if (Math.abs(u) > Math.abs(v)) { const g = u > 0 ? -Q.hw : Q.hw; x1 = g; y1 = -Q.hh; x2 = g; y2 = Q.hh; }
  else { const g = v > 0 ? -Q.hh : Q.hh; x1 = -Q.hw; y1 = g; x2 = Q.hw; y2 = g; }
  const wx1 = ox + x1 * Q.c - y1 * Q.s, wy1 = oy + x1 * Q.s + y1 * Q.c, wx2 = ox + x2 * Q.c - y2 * Q.s, wy2 = oy + x2 * Q.s + y2 * Q.c;
  const t1 = wx1 * tx + wy1 * ty, t2 = wx2 * tx + wy2 * ty, n1 = wx1 * nx + wy1 * ny, n2 = wx2 * nx + wy2 * ny;
  for (let i = 0; i < 2; i++) {
    const end = i ? t2 : t1, t = Math.max(-wide, Math.min(wide, end)), span = t2 - t1;
    if (Math.max(t1, t2) < -wide || Math.min(t1, t2) > wide) return;
    const n = Math.abs(span) < 1e-9 ? (i ? n2 : n1) : n1 + ((n2 - n1) * (t - t1)) / span, depth = face - n;
    if (depth < -0.3) continue;
    on(nx * flip, ny * flip, P.x + nx * n + tx * t, P.y + ny * n + ty * t, depth, ref * 2 + i);
  }
}

const slabBox: Box = { x: 0, y: 0, c: 1, s: 0, hw: 0, hh: 0 };

/** A block against an object's part (a platform, a wrecking ball): it isn't moved by it. */
function againstPart(m: Mover, b: Block): void {
  const key = `${b.id}|${m.src}|${m.part}|`;
  if (m.shape === SEG) {
    const ex = m.x2 - m.x1, ey = m.y2 - m.y1, l = Math.hypot(ex, ey);
    if (l < 1e-6) return;
    Object.assign(slabBox, { x: (m.x1 + m.x2) / 2, y: (m.y1 + m.y2) / 2, c: ex / l, s: ey / l, hw: l / 2 + m.th * 0.5, hh: m.th });
    boxes(slabBox, b, (nx, ny, x, y, depth, n) => {
      const c = touch(null, b, nx, ny, x, y, depth, key + n), u = Math.max(0, Math.min(1, ((x - m.x1) * ex + (y - m.y1) * ey) / (l * l)));
      c.sx = (m.vx1 + (m.vx2 - m.vx1) * u) / DT + ((ex / l) * m.belt) / DT; c.sy = (m.vy1 + (m.vy2 - m.vy1) * u) / DT + ((ey / l) * m.belt) / DT;
    });
    return;
  }
  // A ball (and a notched wheel, as if it had none).
  const dx = m.x1 - b.x, dy = m.y1 - b.y, u = dx * b.c + dy * b.s, v = -dx * b.s + dy * b.c;
  const cu = Math.max(-b.hw, Math.min(b.hw, u)), cv = Math.max(-b.hh, Math.min(b.hh, v)), ou = cu - u, ov = cv - v, d = Math.hypot(ou, ov);
  if (d >= m.th || d < 1e-6) return;
  const nu = ou / d, nv = ov / d, nx = nu * b.c - nv * b.s, ny = nu * b.s + nv * b.c, x = b.x + cu * b.c - cv * b.s, y = b.y + cu * b.s + cv * b.c;
  const c = touch(null, b, nx, ny, x, y, m.th - d, key);
  c.sx = (m.vx1 - (y - m.y1) * m.spin) / DT; c.sy = (m.vy1 + (x - m.x1) * m.spin) / DT;
}

// ---- The step

function impulse(b: Block, x: number, y: number, jx: number, jy: number): void {
  b.vx += jx * b.im; b.vy += jy * b.im;
  b.w += ((x - b.x) * jy - (y - b.y) * jx) * b.ii;
}
/** One over the mass felt pushing along (nx, ny) at (x, y). */
function give1(b: Block, x: number, y: number, nx: number, ny: number): number {
  const r = (x - b.x) * ny - (y - b.y) * nx;
  return b.im + r * r * b.ii;
}

function apply(c: Contact, jn: number, jt: number): void {
  const jx = c.nx * jn - c.ny * jt, jy = c.ny * jn + c.nx * jt;
  impulse(c.b, c.x, c.y, jx, jy);
  if (c.a) impulse(c.a, c.x, c.y, -jx, -jy);
}

/** Closing (or parting) speed at a contact along (nx, ny). */
const relV = (c: Contact, nx: number, ny: number): number =>
  pointV(c.b, c.x, c.y, nx, ny) - (c.a ? pointV(c.a, c.x, c.y, nx, ny) : c.sx * nx + c.sy * ny);

/** Can it not move along (dx, dy), for something fixed in the way? */
function braced(b: Block, dx: number, dy: number): boolean {
  const n = b.braces;
  for (let i = 0; i < n.length; i += 2) if (n[i] * dx + n[i + 1] * dy < -0.5) return true;
  return false;
}

const moving = (b: Block): boolean => Math.abs(b.vx) + Math.abs(b.vy) > STILL * 2 || Math.abs(b.w) > STILL_W * 2;
const apart = (a: Block, b: Block): boolean =>
  Math.abs(a.x - b.x) > reachX(a) + reachX(b) + 1 || Math.abs(a.y - b.y) > reachY(a) + reachY(b) + 1;

/**
 * On by one step, for the blocks that are awake. `parts`: the first `n` of
 * the objects' moving parts near any of them; `fields`: bubbles and wind.
 */
export function stepBlocks(parts: Mover[], n: number, fields: Field[]): void {
  const all = [...blocks.values()];
  for (const b of all) { b.px = b.x; b.py = b.y; b.pa = b.a; }
  // Something moving into one that sleeps wakes it.
  for (let i = 0; i < n; i++) {
    const m = parts[i];
    if (!(m.vx1 || m.vy1 || m.vx2 || m.vy2 || m.belt || m.spin)) continue;
    for (const b of all) {
      if (b.awake) continue;
      const rx = reachX(b) + m.th, ry = reachY(b) + m.th;
      if (Math.max(m.x1, m.x2) > b.x - rx && Math.min(m.x1, m.x2) < b.x + rx && Math.max(m.y1, m.y2) > b.y - ry && Math.min(m.y1, m.y2) < b.y + ry) wake(b);
    }
  }
  for (const a of all) if (a.awake && moving(a)) for (const b of all) if (!b.awake && !apart(a, b)) { wake(b); b.owner = a.owner; b.mine = a.mine; }
  const live = all.filter((b) => b.awake);
  if (!live.length) { contacts.length = 0; kept.clear(); return; }

  for (const b of live) {
    let g = 1;
    for (const f of fields) {
      const w = fieldWeight(f, b.x, b.y);
      if (!w) continue;
      g *= 1 - w * (1 - f.g);
      if (f.wind) { const k = (1 - Math.exp(-f.drag * DT)) * w * Math.min(1, 60 / b.m), dv = (f.wind - (b.vx * f.ux + b.vy * f.uy)) * k; b.vx += f.ux * dv; b.vy += f.uy * dv; }
    }
    b.vy += G * g * DT;
    b.w *= 1 - 0.4 * DT;
    const v = Math.hypot(b.vx, b.vy);
    if (v > MAX_SPEED) { b.vx *= MAX_SPEED / v; b.vy *= MAX_SPEED / v; }
    b.w = Math.max(-MAX_TURN, Math.min(MAX_TURN, b.w));
  }

  contacts = [];
  const restless = new Set<Block>();
  live.forEach((b, i) => {
    if (againstLines(b)) restless.add(b);
    for (let k = 0; k < n; k++) {
      const had = contacts.length;
      againstPart(parts[k], b);
      if (contacts.length > had && (parts[k].vx1 || parts[k].vy1 || parts[k].vx2 || parts[k].vy2 || parts[k].belt || parts[k].spin)) restless.add(b);
    }
    for (let k = 0; k < i; k++) pair(live[k], b);
    for (const a of all) if (!a.awake && !apart(a, b)) pair(a, b);
  });

  // Start from last step's impulses.
  for (const c of contacts) {
    const a = c.a, k = a && a.awake ? 1 : 0, was = kept.get(c.key);
    c.kn = 1 / (give1(c.b, c.x, c.y, c.nx, c.ny) + (k ? give1(a!, c.x, c.y, c.nx, c.ny) : 0));
    c.kt = 1 / (give1(c.b, c.x, c.y, -c.ny, c.nx) + (k ? give1(a!, c.x, c.y, -c.ny, c.nx) : 0));
    if (!k) c.a = null; // asleep: as good as fixed
    if (was && was.nx * c.nx + was.ny * c.ny > 0.9) { c.jn = was.jn * 0.9; c.jt = was.jt * 0.9; apply(c, c.jn, c.jt); }
  }
  for (let it = 0; it < ITERATIONS; it++) {
    for (const c of contacts) {
      const most = c.mu * c.jn, jt = Math.max(-most, Math.min(most, c.jt - relV(c, -c.ny, c.nx) * c.kt)), dt = jt - c.jt;
      c.jt = jt;
      apply(c, 0, dt);
      const jn = Math.max(0, c.jn - (relV(c, c.nx, c.ny) - c.out + Math.min(0, c.depth) * -1 / DT) * c.kn), dn = jn - c.jn;
      c.jn = jn;
      apply(c, dn, 0);
    }
  }
  kept = new Map();
  for (const c of contacts) kept.set(c.key, c);

  // What each is held by, passed on through what leans on it.
  for (const b of live) b.braces.length = 0;
  for (const c of contacts) if (!c.a && c.depth > -0.3) c.b.braces.push(c.nx, c.ny);
  for (let it = 0; it < 3; it++) for (const c of contacts) {
    if (!c.a || c.depth <= -0.3) continue;
    if (!braced(c.b, c.nx, c.ny) || !braced(c.a, -c.nx, -c.ny)) {
      if (braced(c.a, -c.nx, -c.ny) && !braced(c.b, -c.nx, -c.ny)) c.b.braces.push(c.nx, c.ny);
      if (braced(c.b, c.nx, c.ny) && !braced(c.a, c.nx, c.ny)) c.a.braces.push(-c.nx, -c.ny);
    }
    // One we moved moves others: they're ours to tell of too.
    if (c.a.mine !== c.b.mine && Math.max(c.a.mine, c.b.mine) > UNTOUCHED && moving(c.a) && moving(c.b)) { const [f, t] = c.a.mine > c.b.mine ? [c.a, c.b] : [c.b, c.a]; t.mine = f.mine; t.owner = f.owner; }
  }

  for (const b of live) { b.x += b.vx * DT; b.y += b.vy * DT; turnTo(b, b.a + b.w * DT); }
  for (const c of contacts) {
    const d = (c.depth - SLOP) * EASE;
    if (d <= 0) continue;
    const { a, b } = c, by = Math.min(d, 4), k = !a || braced(a, -c.nx, -c.ny) ? 1 : braced(b, c.nx, c.ny) ? 0 : b.im / (a.im + b.im);
    b.x += c.nx * by * k; b.y += c.ny * by * k;
    if (a) { a.x -= c.nx * by * (1 - k); a.y -= c.ny * by * (1 - k); }
  }
  for (const b of live) {
    const slow = Math.hypot(b.vx, b.vy) < STILL && Math.abs(b.w) < STILL_W && b.braces.length > 0 && !restless.has(b);
    b.quiet = slow ? b.quiet + DT : 0;
    if (b.quiet > SLEEP_T) { b.awake = false; b.vx = b.vy = b.w = 0; b.px = b.x; b.py = b.y; b.pa = b.a; }
  }
}

function pair(a: Block, b: Block): void {
  if (apart(a, b)) return;
  boxes(a, b, (nx, ny, x, y, depth, n) => { touch(a, b, nx, ny, x, y, depth, `${a.id}|${b.id}|${n}`); });
}

// ---- As the rides meet them

/** Its four sides as movers for a ride: put into `emit()`'s, with how far each end moved this step. */
export function blockParts(b: Block, emit: () => Mover): void {
  const hw = b.hw - SIDE_TH, hh = b.hh - SIDE_TH, c0 = Math.cos(b.pa), s0 = Math.sin(b.pa);
  for (let i = 0; i < 4; i++) {
    const m = emit();
    // Round from the top left: top, right, bottom, left.
    const u1 = i === 0 || i === 3 ? -hw : hw, v1 = i < 2 ? -hh : hh, u2 = i < 2 ? hw : -hw, v2 = i === 1 || i === 2 ? hh : -hh;
    m.x1 = b.x + u1 * b.c - v1 * b.s; m.y1 = b.y + u1 * b.s + v1 * b.c; m.x2 = b.x + u2 * b.c - v2 * b.s; m.y2 = b.y + u2 * b.s + v2 * b.c;
    m.vx1 = m.x1 - (b.px + u1 * c0 - v1 * s0); m.vy1 = m.y1 - (b.py + u1 * s0 + v1 * c0);
    m.vx2 = m.x2 - (b.px + u2 * c0 - v2 * s0); m.vy2 = m.y2 - (b.py + u2 * s0 + v2 * c0);
    m.th = SIDE_TH; m.flags = GIVEN | PUSH; m.src = b.id; m.part = i;
  }
}

/** A block changed while a ride is being stepped: its sides moved by (dx, dy), and go (dvx, dvy) px a step faster. */
function shiftParts(b: Block, dx: number, dy: number, dvx: number, dvy: number): void {
  for (let i = 0; i < movers.n; i++) {
    const m = movers.list[i];
    if (m.src !== b.id) continue;
    m.x1 += dx; m.y1 += dy; m.x2 += dx; m.y2 += dy;
    m.vx1 += dvx; m.vy1 += dvy; m.vx2 += dvx; m.vy2 += dvy;
  }
}

function ours(b: Block): void { wake(b); b.mine = performance.now(); b.owner = '*'; }

/** The block a mover is a side of. */
export const blockOf = (m: Mover | null): Block | undefined => (m && m.flags & PUSH ? blocks.get(m.src) : undefined);

/**
 * A ride of mass `mass` (Infinity: it can't move) overlaps a block's side m at
 * (x, y) by `depth`; (nx, ny) is the way out for the ride, which goes `vn`
 * px/s along it. The block takes its part of moving apart: how much is
 * returned, px, and the rest is the ride's. Its speed changes as in a knock
 * that doesn't bounce.
 */
export function giveWay(m: Mover, x: number, y: number, nx: number, ny: number, depth: number, mass: number, vn: number): number {
  const b = blockOf(m);
  if (!b) return 0;
  const closing = pointV(b, x, y, nx, ny) - vn, im = 1 / mass, held = braced(b, -nx, -ny);
  if (!held || closing > 3) ours(b);
  const vx = b.vx, vy = b.vy;
  if (closing > 0) { const j = Math.min(closing / (im + give1(b, x, y, nx, ny)), b.m * 600); impulse(b, x, y, -nx * j, -ny * j); }
  const by = held ? 0 : (depth * b.im) / (b.im + im);
  b.x -= nx * by; b.y -= ny * by;
  // Held by something, it isn't going anywhere, whatever its speed says till the next step.
  shiftParts(b, -nx * by, -ny * by, held ? 0 : (b.vx - vx) * DT, held ? 0 : (b.vy - vy) * DT);
  return by;
}

/**
 * The runner goes into a block's side at `v` px/s along (dx, dy), pushing it
 * on if `push`. Returns how fast the block goes that way now, or null if
 * something's behind it.
 */
export function shove(m: Mover, dx: number, dy: number, v: number, push: boolean): number | null {
  const b = blockOf(m);
  if (!b || braced(b, dx, dy)) return null;
  const vb = b.vx * dx + b.vy * dy;
  if (v <= vb && !push) return vb;
  let j = v - vb > KNOCK ? (v - vb) / (1 / RUNNER_M + b.im) : 0;
  if (push) j += PUSH_F * Math.max(0, 1 - Math.max(vb, 0) / PUSH_TOP) * DT;
  // Low down, so what's tall slides rather than tips; what's thin still goes over.
  const vx = b.vx, vy = b.vy;
  ours(b);
  impulse(b, b.x, b.y + reachY(b) * 0.5, dx * j, dy * j);
  shiftParts(b, 0, 0, (b.vx - vx) * DT, (b.vy - vy) * DT);
  return Math.max(0, b.vx * dx + b.vy * dy);
}

/** Weight (or a landing) on a block at (x, y): an impulse against its normal there. */
export function press(m: Mover, x: number, y: number, nx: number, ny: number, j: number): void {
  const b = blockOf(m);
  if (!b) return;
  // Resting flat under us it takes it without moving: no need to wake it.
  if (!b.awake && !b.home && j < RUNNER_M * 30 && steady(b, x, nx, ny)) return;
  ours(b);
  j = Math.min(j, b.m * 600);
  impulse(b, x, y, -nx * j, -ny * j);
}

/** Asleep, and pressed on inside what holds it up? (Past it, it tips.) */
function steady(b: Block, x: number, nx: number, ny: number): boolean {
  return braced(b, -nx, -ny) && Math.abs(x - b.x) < reachX(b) * 0.4;
}

/** An explosion at (x, y): what's within `reach` is thrown, the lighter the further. */
export function blastBlocks(x: number, y: number, reach: number): void {
  for (const b of blocks.values()) {
    const dx = b.x - x, dy = b.y - y, d = Math.hypot(dx, dy) || 1, near = d - Math.min(b.hw, b.hh);
    if (near > reach) continue;
    const j = Math.min(60000 * (1 - Math.max(0, near) / reach), b.m * 900);
    wake(b);
    impulse(b, b.x - (dx / d) * b.hw * 0.3, b.y + b.hh * 0.3, (dx / d) * j, (dy / d) * j - j * 0.35);
  }
}

movers.give = giveWay;
