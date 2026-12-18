// Small canvas helpers shared by the vehicle and person drawings.
import { ctx } from '../dom';
import type { Vec } from '../util/math';

export const INK = '#23262d';
export const SKIN = '#f2c9a5';
export const PANTS = '#3a4150';
export const SHOE = '#16181d';

/** A polyline with the current stroke style. */
export function limb(...pts: Vec[]): void {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y);
  ctx.stroke();
}

/** A closed polygon, filled and/or outlined. */
export function poly(pts: Vec[], fill: string | null, stroke?: string | null, width?: number): void {
  ctx.beginPath();
  for (const p of pts) ctx.lineTo(p.x, p.y);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width as number; ctx.stroke(); }
}

export function dot(p: Vec, r: number, fill: string): void {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  ctx.fill();
}

/** Points on an arc in a vehicle's drawing space (angles counterclockwise, y up). */
export function arcPts(Q: (x: number, y: number) => Vec, cx: number, cy: number, r: number, t0: number, t1: number, n = 12): Vec[] {
  const out: Vec[] = [];
  for (let i = 0; i <= n; i++) { const t = t0 + (t1 - t0) * i / n; out.push(Q(cx + Math.cos(t) * r, cy + Math.sin(t) * r)); }
  return out;
}
