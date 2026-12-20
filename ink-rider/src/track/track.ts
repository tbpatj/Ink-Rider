import { MAX_SEGS } from '../config';
import { flags } from './flags';
import type { LineTypeId } from './lineTypes';
import { clearObjs } from './objects';

/** One straight piece of track. `by` is the player who drew it. */
export interface Seg {
  id: string;
  by: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  type: LineTypeId;
}

export interface Bounds {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** Every segment of the track, by id. */
export const segs = new Map<string, Seg>();

/** Bumped on every change to the lines, so anything worked out from them knows to redo it. */
export let segVersion = 0;

// A spatial grid over the segments, for physics, snapping and erasing.
const CELL = 64;
const grid = new Map<string, Set<Seg>>(); // "cx,cy" -> segments in that cell

function eachCell(x0: number, y0: number, x1: number, y1: number, fn: (key: string) => void): void {
  const cx0 = Math.floor(Math.min(x0, x1) / CELL), cx1 = Math.floor(Math.max(x0, x1) / CELL);
  const cy0 = Math.floor(Math.min(y0, y1) / CELL), cy1 = Math.floor(Math.max(y0, y1) / CELL);
  for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) fn(cx + ',' + cy);
}

/** Add (or replace) a segment. False when the track is full. */
export function addSeg(s: Seg): boolean {
  if (segs.has(s.id)) removeSeg(s.id);
  else if (segs.size >= MAX_SEGS) return false;
  segs.set(s.id, s);
  segVersion++;
  eachCell(s.x1, s.y1, s.x2, s.y2, (k) => {
    let c = grid.get(k);
    if (!c) grid.set(k, (c = new Set()));
    c.add(s);
  });
  return true;
}

export function removeSeg(id: string): void {
  const s = segs.get(id);
  if (!s) return;
  segs.delete(id);
  segVersion++;
  eachCell(s.x1, s.y1, s.x2, s.y2, (k) => {
    const c = grid.get(k);
    if (c) {
      c.delete(s);
      if (!c.size) grid.delete(k);
    }
  });
}

/** Every line, and every object with them (track/objects.ts). */
export function clearSegs(): void {
  segs.clear();
  grid.clear();
  segVersion++;
  clearObjs();
}

/** Every segment that might be within r of (x, y). May repeat a segment. */
export function near(x: number, y: number, r: number, fn: (s: Seg) => void): void {
  eachCell(x - r, y - r, x + r, y + r, (k) => {
    const c = grid.get(k);
    if (c) for (const s of c) fn(s);
  });
}

/** The point of segment s closest to (px, py). */
export function closestOnSeg(px: number, py: number, s: Seg): [number, number] {
  const ex = s.x2 - s.x1, ey = s.y2 - s.y1, l2 = ex * ex + ey * ey;
  let t = l2 ? ((px - s.x1) * ex + (py - s.y1) * ey) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return [s.x1 + ex * t, s.y1 + ey * t];
}

/** The track's extent, flags included. */
export function trackBounds(): Bounds {
  const { start } = flags;
  const B: Bounds = { x0: start.x, x1: start.x, y0: start.y, y1: start.y };
  for (const f of [...flags.cps, ...(flags.finish ? [flags.finish] : [])]) {
    B.x0 = Math.min(B.x0, f.x); B.x1 = Math.max(B.x1, f.x); B.y0 = Math.min(B.y0, f.y); B.y1 = Math.max(B.y1, f.y);
  }
  for (const s of segs.values()) {
    B.x0 = Math.min(B.x0, s.x1, s.x2); B.x1 = Math.max(B.x1, s.x1, s.x2);
    B.y0 = Math.min(B.y0, s.y1, s.y2); B.y1 = Math.max(B.y1, s.y1, s.y2);
  }
  return B;
}

/**
 * How far a ray from (x, y) along the unit vector (dx, dy) goes before it
 * meets a solid line (scenery doesn't count): `max` if it meets none.
 */
export function rayToLine(x: number, y: number, dx: number, dy: number, max: number, solid: (s: Seg) => boolean): number {
  let best = max;
  const STEP = 48;
  for (let d = 0; d < best; d += STEP) {
    const ax = x + dx * d, ay = y + dy * d, l = Math.min(STEP, best - d);
    near(ax + dx * l / 2, ay + dy * l / 2, l / 2 + 2, (s) => {
      if (!solid(s)) return;
      // Ray against segment: x + dx·u = s1 + (s2 − s1)·v.
      const ex = s.x2 - s.x1, ey = s.y2 - s.y1, den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-9) return;
      const fx = s.x1 - x, fy = s.y1 - y, u = (fx * ey - fy * ex) / den, v = (fx * dy - fy * dx) / den;
      if (u >= 0 && u < best && v >= 0 && v <= 1) best = u;
    });
  }
  return best;
}
