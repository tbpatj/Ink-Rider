// What is solid near the runner: the lines and the movers (platforms, belts,
// wheels...) as one list of surfaces, gathered once a step, and the questions
// the controller asks of it. Nothing is allocated per step once the lists
// have grown.
import { BALL, BOUNCES, crumbled, DISC, discDist, HITS, KILL, movers, SEG, SOFT, type Mover } from '../physics/body';
import { rideType } from '../track/content';
import type { LineTypeId } from '../track/lineTypes';
import { near, type Seg } from '../track/track';

/** A surface near a circle: the way off it, and how far its centre is from it. */
export interface Hit {
  /** Unit, from the surface to the circle's centre. */
  nx: number;
  ny: number;
  /** From the surface to the centre (a mover's thickness taken off). Less than the radius: touching. */
  d: number;
  /** The spot on the surface. */
  qx: number;
  qy: number;
  type: LineTypeId;
  /** The line, or null for a mover. */
  seg: Seg | null;
  mover: Mover | null;
  /** How far the surface moves there this step, px (belts and spinning wheels included). */
  vx: number;
  vy: number;
  bouncy: boolean;
  /** Its end (a corner, a line's tip), not its face: the normal is no slope to stand on. */
  vertex: boolean;
}

const blankHit = (): Hit => ({ nx: 0, ny: 0, d: 0, qx: 0, qy: 0, type: 'n', seg: null, mover: null, vx: 0, vy: 0, bouncy: false, vertex: false });

const lines: Seg[] = [];
const seen = new Set<Seg>();
const parts: Mover[] = [];

/** Fill the lists with everything solid within r of (x, y). */
export function gather(x: number, y: number, r: number): void {
  lines.length = 0; parts.length = 0;
  seen.clear();
  near(x, y, r, (s) => {
    if (seen.has(s)) return;
    seen.add(s);
    if (Math.max(s.x1, s.x2) < x - r || Math.min(s.x1, s.x2) > x + r || Math.max(s.y1, s.y2) < y - r || Math.min(s.y1, s.y2) > y + r) return;
    if (rideType(s.type) === 's' || crumbled(s)) return;
    lines.push(s);
  });
  for (let i = 0; i < movers.n; i++) parts.push(movers.list[i]);
}

/** Is this line still there to stand on or hang from? */
export const lineSolid = (s: Seg): boolean => lines.includes(s);

/** The hits of the last `touching`: the first `hitN` are live. */
export const hits: Hit[] = [];
export let hitN = 0;

function put(): Hit { return (hits[hitN++] ??= blankHit()); }

/** Every surface whose distance from (x, y) is under `reach`, into `hits`. Returns how many. */
export function touching(x: number, y: number, reach: number): number {
  hitN = 0;
  for (const s of lines) {
    const ex = s.x2 - s.x1, ey = s.y2 - s.y1, l2 = ex * ex + ey * ey;
    let u = l2 ? ((x - s.x1) * ex + (y - s.y1) * ey) / l2 : 0;
    u = u < 0 ? 0 : u > 1 ? 1 : u;
    const qx = s.x1 + ex * u, qy = s.y1 + ey * u, dx = x - qx, dy = y - qy, d2 = dx * dx + dy * dy;
    if (d2 >= reach * reach || d2 < 1e-12) continue;
    const d = Math.sqrt(d2), h = put();
    h.nx = dx / d; h.ny = dy / d; h.d = d; h.qx = qx; h.qy = qy;
    h.type = rideType(s.type); h.seg = s; h.mover = null; h.vx = h.vy = 0; h.bouncy = h.type === 'o'; h.vertex = u === 0 || u === 1;
  }
  for (const m of parts) hitMover(m, x, y, reach);
  return hitN;
}

function hitMover(m: Mover, x: number, y: number, reach: number): void {
  if (m.shape === DISC) {
    const { d, ux, uy } = discDist(m, x, y);
    if (d >= reach) return;
    const h = put(), qx = x - ux * d, qy = y - uy * d;
    h.nx = ux; h.ny = uy; h.d = d; h.qx = qx; h.qy = qy;
    h.type = 'n'; h.seg = null; h.mover = m; h.bouncy = h.vertex = false;
    h.vx = -(qy - m.y1) * m.spin; h.vy = (qx - m.x1) * m.spin; // it turns about its hub
    return;
  }
  let u = 0.5, ex = 0, ey = 0, el = 0, qx = m.x1, qy = m.y1;
  if (m.shape === SEG) {
    ex = m.x2 - m.x1; ey = m.y2 - m.y1;
    const l2 = ex * ex + ey * ey;
    el = Math.sqrt(l2);
    u = l2 ? ((x - m.x1) * ex + (y - m.y1) * ey) / l2 : 0;
    u = u < 0 ? 0 : u > 1 ? 1 : u;
    qx += ex * u; qy += ey * u;
  }
  const dx = x - qx, dy = y - qy, dd = Math.hypot(dx, dy);
  if (dd - m.th >= reach) return;
  const h = put();
  if (dd < 1e-6) { h.nx = 0; h.ny = -1; } else { h.nx = dx / dd; h.ny = dy / dd; }
  h.d = dd - m.th; h.qx = qx + h.nx * m.th; h.qy = qy + h.ny * m.th;
  h.type = 'n'; h.seg = null; h.mover = m; h.bouncy = (m.flags & BOUNCES) !== 0; h.vertex = m.shape === SEG && (u === 0 || u === 1);
  h.vx = m.vx1 + (m.vx2 - m.vx1) * u; h.vy = m.vy1 + (m.vy2 - m.vy1) * u;
  if (m.belt && el > 0) { h.vx += (ex / el) * m.belt; h.vy += (ey / el) * m.belt; }
}

/** Deadly to touch (spikes). */
export const kills = (h: Hit): boolean => h.mover !== null && (h.mover.flags & KILL) !== 0;
/** Knocks us over (a wrecking ball, a tennis ball). */
export const knocks = (h: Hit): boolean => h.mover !== null && (h.mover.flags & HITS) !== 0;
/** Is it this part of this object? */
export const isPart = (h: Hit, src: string, part: number): boolean => h.mover !== null && h.mover.src === src && h.mover.part === part;
/** A bumper: it throws you off by itself, never ground. */
export const soft = (h: Hit): boolean => h.mover !== null && (h.mover.flags & SOFT) !== 0;

/** What the last `ray` met. */
export const rayHit = blankHit();

/**
 * How far a ray from (x, y) along the unit (dx, dy) goes before it meets a
 * surface, up to `max` (Infinity: none). `rayHit` has the surface, its normal
 * towards where the ray came from.
 */
export function ray(x: number, y: number, dx: number, dy: number, max: number): number {
  let best = max, found = false;
  const against = (ax: number, ay: number, bx: number, by: number, s: Seg | null, m: Mover | null): void => {
    const ex = bx - ax, ey = by - ay, den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-9) return;
    const fx = ax - x, fy = ay - y, u = (fx * ey - fy * ex) / den, v = (fx * dy - fy * dx) / den;
    if (u < 0 || u >= best || v < 0 || v > 1) return;
    best = u; found = true;
    const l = Math.hypot(ex, ey) || 1;
    let nx = -ey / l, ny = ex / l;
    if (nx * dx + ny * dy > 0) { nx = -nx; ny = -ny; }
    rayHit.nx = nx; rayHit.ny = ny; rayHit.seg = s; rayHit.mover = m;
    rayHit.type = s ? rideType(s.type) : 'n'; rayHit.bouncy = s ? rayHit.type === 'o' : ((m as Mover).flags & BOUNCES) !== 0;
    rayHit.vx = m ? m.vx1 + (m.vx2 - m.vx1) * v : 0; rayHit.vy = m ? m.vy1 + (m.vy2 - m.vy1) * v : 0;
  };
  for (const s of lines) against(s.x1, s.y1, s.x2, s.y2, s, null);
  for (const m of parts) {
    if (m.shape === SEG) {
      // The face towards the ray's start, and the two ends.
      const ex = m.x2 - m.x1, ey = m.y2 - m.y1, l = Math.hypot(ex, ey) || 1;
      let nx = -ey / l, ny = ex / l;
      if (nx * dx + ny * dy > 0) { nx = -nx; ny = -ny; }
      nx *= m.th; ny *= m.th;
      against(m.x1 + nx, m.y1 + ny, m.x2 + nx, m.y2 + ny, null, m);
    } else {
      // A ball or a wheel: its circle (a wheel's notches left out).
      if (m.shape === BALL && m.flags & SOFT) continue;
      const fx = x - m.x1, fy = y - m.y1, b = fx * dx + fy * dy, c = fx * fx + fy * fy - m.th * m.th, q = b * b - c;
      if (q < 0) continue;
      const u = -b - Math.sqrt(q);
      if (u < 0 || u >= best) continue;
      best = u; found = true;
      rayHit.nx = (fx + dx * u) / m.th; rayHit.ny = (fy + dy * u) / m.th;
      rayHit.seg = null; rayHit.mover = m; rayHit.type = 'n'; rayHit.bouncy = false; rayHit.vx = m.vx1; rayHit.vy = m.vy1;
    }
  }
  if (!found) return Infinity;
  rayHit.d = best; rayHit.qx = x + dx * best; rayHit.qy = y + dy * best;
  return best;
}

/** Does a circle at (x, y) overlap anything solid (bumpers aside) by more than `slack`? `but`: not counting this moving thing. */
export function blocked(x: number, y: number, r: number, slack = 0.5, but?: { ledgeMover: boolean; ledgeSrc: string; ledgePart: number }): boolean {
  const n = touching(x, y, r - slack);
  for (let i = 0; i < n; i++) if (!soft(hits[i]) && !(but?.ledgeMover && isPart(hits[i], but.ledgeSrc, but.ledgePart))) return true;
  return false;
}

/** Is anything solid between two points? */
export function crosses(ax: number, ay: number, bx: number, by: number): boolean {
  const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy);
  return l > 1e-6 && ray(ax, ay, dx / l, dy / l, l) < l;
}

// ---- Sweeps: the exact first contact of a moving circle

/** What the last `sweep` met. `vertex`: the end of a line, not its face. */
export const swept: Hit = blankHit();

/** Closing slower than this (share of the way moved) is sliding along it, not meeting it. */
const GRAZE = 1e-3;

/**
 * How far a circle at (x, y) can go along the unit (dx, dy) before it touches
 * something, up to `max`: Infinity if it doesn't. Already touching and moving
 * into it: 0. Moving off it or along it: not a contact. `swept` says what.
 */
export function sweep(x: number, y: number, r: number, dx: number, dy: number, max: number): number {
  let best = max, found = false;
  const met = (L: number, nx: number, ny: number, vertex: boolean, s: Seg | null, m: Mover | null, th: number): void => {
    best = L; found = true;
    swept.nx = nx; swept.ny = ny; swept.vertex = vertex; swept.seg = s; swept.mover = m; swept.d = th;
  };
  /** Meeting the point (px, py) at distance R. */
  const point = (px: number, py: number, R: number, vertex: boolean, s: Seg | null, m: Mover | null, th: number): void => {
    const ax = x - px, ay = y - py, b = ax * dx + ay * dy;
    if (b >= 0) return; // moving off
    const cc = ax * ax + ay * ay - R * R;
    let L = 0;
    if (cc > 0) { const q = b * b - cc; if (q < 0) return; L = -b - Math.sqrt(q); if (L >= best) return; }
    const nx = ax + dx * L, ny = ay + dy * L, l = Math.hypot(nx, ny) || 1;
    if ((nx * dx + ny * dy) / l > -GRAZE || L >= best) return;
    met(L, nx / l, ny / l, vertex, s, m, th);
  };
  const line = (x1: number, y1: number, x2: number, y2: number, R: number, s: Seg | null, m: Mover | null, th: number): void => {
    // Too far to matter?
    if (Math.max(x1, x2) < Math.min(x, x + dx * best) - R || Math.min(x1, x2) > Math.max(x, x + dx * best) + R ||
      Math.max(y1, y2) < Math.min(y, y + dy * best) - R || Math.min(y1, y2) > Math.max(y, y + dy * best) + R) return;
    const ex = x2 - x1, ey = y2 - y1, l = Math.hypot(ex, ey);
    if (l > 1e-6) {
      const tx = ex / l, ty = ey / l;
      let nx = -ty, ny = tx, sd = (x - x1) * nx + (y - y1) * ny;
      if (sd < 0) { nx = -nx; ny = -ny; sd = -sd; }
      const a = -(dx * nx + dy * ny);
      if (a > GRAZE) {
        const L = sd <= R ? 0 : (sd - R) / a, u = (x + dx * L - x1) * tx + (y + dy * L - y1) * ty;
        if (u >= 0 && u <= l) { if (L < best) met(L, nx, ny, false, s, m, th); return; }
      }
    }
    point(x1, y1, R, true, s, m, th);
    point(x2, y2, R, true, s, m, th);
  };
  for (const s of lines) line(s.x1, s.y1, s.x2, s.y2, r, s, null, 0);
  for (const m of parts) {
    if (m.shape === SEG) line(m.x1, m.y1, m.x2, m.y2, r + m.th, null, m, m.th);
    else if (m.shape === BALL) point(m.x1, m.y1, r + m.th, false, null, m, m.th);
    else {
      // The notched wheel: walk up to it. (Its outside first: most steps are nowhere near.)
      if (Math.hypot(x - m.x1, y - m.y1) > m.th + r + max) continue;
      for (let L = 0; ; L = Math.min(best, L + 2)) {
        const { d, ux, uy } = discDist(m, x + dx * L, y + dy * L);
        if (d < r && ux * dx + uy * dy < -GRAZE) { const back = Math.max(0, L - (r - d)); if (back < best) met(back, ux, uy, false, null, m, 0); break; }
        if (L >= best) break;
      }
    }
  }
  if (!found) return Infinity;
  const h = swept, cx = x + dx * best, cy = y + dy * best;
  h.qx = cx - h.nx * r; h.qy = cy - h.ny * r;
  h.d = r;
  h.type = h.seg ? rideType(h.seg.type) : 'n';
  h.bouncy = h.seg ? h.type === 'o' : ((h.mover as Mover).flags & BOUNCES) !== 0;
  surfaceV(h);
  return best;
}

/** How far a hit's mover moves at the hit this step, into its vx, vy. */
export function surfaceV(h: Hit): void {
  const m = h.mover;
  h.vx = h.vy = 0;
  if (!m) return;
  if (m.shape === DISC) { h.vx = -(h.qy - m.y1) * m.spin; h.vy = (h.qx - m.x1) * m.spin; return; }
  let u = 0;
  if (m.shape === SEG) {
    const ex = m.x2 - m.x1, ey = m.y2 - m.y1, l2 = ex * ex + ey * ey;
    u = l2 ? ((h.qx - m.x1) * ex + (h.qy - m.y1) * ey) / l2 : 0;
    u = u < 0 ? 0 : u > 1 ? 1 : u;
    if (m.belt && l2) { const l = Math.sqrt(l2); h.vx = (ex / l) * m.belt; h.vy = (ey / l) * m.belt; }
  }
  h.vx += m.vx1 + (m.vx2 - m.vx1) * u; h.vy += m.vy1 + (m.vy2 - m.vy1) * u;
}

/**
 * The most walkable face that ends at a corner (qx, qy): its normal on the
 * side (cx, cy) is on, the one nearest (ux, uy). For landing on an edge.
 */
export const corner = { nx: 0, ny: 0, dot: -2 };
export function faceAt(qx: number, qy: number, cx: number, cy: number, ux: number, uy: number): boolean {
  corner.dot = -2;
  const face = (x1: number, y1: number, x2: number, y2: number, th: number): void => {
    if (Math.hypot(x1 - qx, y1 - qy) > 2 + th && Math.hypot(x2 - qx, y2 - qy) > 2 + th) return;
    const ex = x2 - x1, ey = y2 - y1, l = Math.hypot(ex, ey);
    if (l < 1e-6) return;
    let nx = -ey / l, ny = ex / l;
    const side = (cx - x1) * nx + (cy - y1) * ny;
    if (side < 0) { nx = -nx; ny = -ny; }
    if (Math.abs(side) < 1) return; // edge on: no face towards us
    const dot = nx * ux + ny * uy;
    if (dot > corner.dot) { corner.dot = dot; corner.nx = nx; corner.ny = ny; }
  };
  for (const s of lines) face(s.x1, s.y1, s.x2, s.y2, 0);
  for (const m of parts) if (m.shape === SEG) face(m.x1, m.y1, m.x2, m.y2, m.th);
  return corner.dot > -2;
}
