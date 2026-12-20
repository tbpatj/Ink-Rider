// An outline round whatever a draw function paints: it's drawn on a small
// canvas the size of its box on screen, that drawing's shape is filled with
// one colour and stamped round itself, and the drawing goes back on top. The
// lot then lands on the game canvas at once, so a see-through rider doesn't
// show its outline through itself.
import { ctx, drawOn } from '../dom';
import type { Vec } from '../util/math';

/** How many stamps round the shape (more: rounder corners). */
const STAMPS = 12;

const art = document.createElement('canvas').getContext('2d') as CanvasRenderingContext2D;
const tint = document.createElement('canvas').getContext('2d') as CanvasRenderingContext2D;
const out = document.createElement('canvas').getContext('2d') as CanvasRenderingContext2D;

function fit(c: CanvasRenderingContext2D, w: number, h: number): void {
  if (c.canvas.width < w || c.canvas.height < h) {
    c.canvas.width = Math.max(c.canvas.width, w);
    c.canvas.height = Math.max(c.canvas.height, h);
  }
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalAlpha = 1;
  c.globalCompositeOperation = 'source-over';
  c.clearRect(0, 0, w, h);
}

/**
 * Run `draw` (in world space, on `ctx`) with an outline `width` CSS pixels
 * wide in `color`. `pts` and `pad` (world units) bound what it paints.
 */
export function drawOutlined(pts: readonly Vec[], pad: number, color: string, width: number, alpha: number, draw: () => void): void {
  if (!pts.length) return;
  const m = ctx.getTransform(), dpr = window.devicePixelRatio || 1, t = width * dpr;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) for (const [dx, dy] of [[-pad, -pad], [pad, -pad], [-pad, pad], [pad, pad]]) {
    const X = m.a * (p.x + dx) + m.c * (p.y + dy) + m.e, Y = m.b * (p.x + dx) + m.d * (p.y + dy) + m.f;
    x0 = Math.min(x0, X); y0 = Math.min(y0, Y); x1 = Math.max(x1, X); y1 = Math.max(y1, Y);
  }
  const W = ctx.canvas.width, H = ctx.canvas.height;
  x0 = Math.max(0, Math.floor(x0 - t)); y0 = Math.max(0, Math.floor(y0 - t));
  x1 = Math.min(W, Math.ceil(x1 + t)); y1 = Math.min(H, Math.ceil(y1 + t));
  const w = x1 - x0, h = y1 - y0;
  if (w <= 0 || h <= 0) return;

  fit(art, w, h);
  art.setTransform(m.a, m.b, m.c, m.d, m.e - x0, m.f - y0);
  drawOn(art, draw);
  art.setTransform(1, 0, 0, 1, 0, 0);

  fit(tint, w, h);
  tint.drawImage(art.canvas, 0, 0, w, h, 0, 0, w, h);
  tint.globalCompositeOperation = 'source-in';
  tint.fillStyle = color;
  tint.fillRect(0, 0, w, h);

  fit(out, w, h);
  for (let i = 0; i < STAMPS; i++) {
    const a = (i / STAMPS) * Math.PI * 2;
    out.drawImage(tint.canvas, 0, 0, w, h, Math.cos(a) * t, Math.sin(a) * t, w, h);
  }
  out.drawImage(art.canvas, 0, 0, w, h, 0, 0, w, h);

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = alpha;
  ctx.drawImage(out.canvas, 0, 0, w, h, x0, y0, w, h);
  ctx.restore();
}

/** Colours mixed evenly (as #rrggbb in, #rrggbb out). */
export function mixColors(colors: readonly string[]): string {
  if (colors.length === 1) return colors[0];
  let r = 0, g = 0, b = 0;
  for (const c of colors) {
    const n = parseInt(c.slice(1, 7), 16);
    r += (n >> 16) & 255; g += (n >> 8) & 255; b += n & 255;
  }
  const k = colors.length, hex = (v: number): string => Math.round(v / k).toString(16).padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}
