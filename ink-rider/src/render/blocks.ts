// Loose blocks (game/blocks.ts), drawn as what they're made of, so how heavy
// one is shows before you lean on it: pale foam, a wooden crate, cracked
// stone, riveted iron.
import { ctx } from '../dom';
import { blockPose } from '../game/blocks';
import { blocks } from '../physics/blocks';
import { blockBox, blockMat, type BlockMat } from '../track/gadgets';
import type { Obj } from '../track/objects';
import { viewBounds } from './camera';

const LOOK: Record<BlockMat, { fill: string; edge: string; mark: string }> = {
  foam: { fill: '#fbcfe8', edge: '#db2777', mark: 'rgba(219,39,119,.35)' },
  wood: { fill: '#e0a961', edge: '#7c4a16', mark: 'rgba(124,74,22,.6)' },
  stone: { fill: '#a8adb5', edge: '#474d57', mark: 'rgba(71,77,87,.55)' },
  iron: { fill: '#4b5563', edge: '#111827', mark: '#9ca3af' },
};

/** A steady number in 0..1 for i. */
const some = (i: number): number => { const s = Math.sin(i * 91.7 + 13.1) * 4375.85; return s - Math.floor(s); };

function box(w: number, h: number, mat: BlockMat): void {
  const L = LOOK[mat], x = -w / 2 + 1, y = -h / 2 + 1, W = w - 2, H = h - 2, small = Math.min(w, h);
  ctx.fillStyle = L.fill;
  ctx.beginPath(); ctx.roundRect(x, y, W, H, mat === 'foam' ? Math.min(7, small / 3) : mat === 'stone' ? 3 : 1.5); ctx.fill();
  ctx.strokeStyle = L.mark; ctx.fillStyle = L.mark;
  if (mat === 'wood') {
    // A frame and a brace.
    const f = Math.min(8, small / 4);
    ctx.lineWidth = 1.6;
    ctx.strokeRect(x + f, y + f, W - 2 * f, H - 2 * f);
    if (small > 26) { ctx.beginPath(); ctx.moveTo(x + f, y + H - f); ctx.lineTo(x + W - f, y + f); ctx.stroke(); }
  } else if (mat === 'foam') {
    const n = Math.min(40, Math.round((w * h) / 260));
    for (let i = 0; i < n; i++) { ctx.beginPath(); ctx.arc(x + 5 + some(i) * (W - 10), y + 5 + some(i + 70) * (H - 10), 1.3, 0, 7); ctx.fill(); }
  } else if (mat === 'stone') {
    ctx.lineWidth = 1.5;
    const n = Math.max(1, Math.min(9, Math.round((w * h) / 2600)));
    for (let i = 0; i < n; i++) {
      const cx = x + W * (0.12 + some(i) * 0.6), cy = y + H * (0.12 + some(i + 40) * 0.6), r = small * 0.13;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + r, cy + r * 0.7); ctx.lineTo(cx + r * 0.7, cy + r * 1.7); ctx.stroke();
    }
  } else {
    const f = Math.min(7, small / 3.2), r = Math.min(2, small / 12);
    for (const i of [-1, 1]) for (const j of [-1, 1]) { ctx.beginPath(); ctx.arc(i * (w / 2 - f), j * (h / 2 - f), r, 0, 7); ctx.fill(); }
    ctx.lineWidth = 1; ctx.globalAlpha *= 0.4;
    if (small > 34) ctx.strokeRect(x + f * 2, y + f * 2, W - 4 * f, H - 4 * f);
    ctx.globalAlpha /= 0.4;
  }
  ctx.strokeStyle = L.edge; ctx.lineWidth = 2; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.roundRect(x, y, W, H, mat === 'foam' ? Math.min(7, small / 3) : mat === 'stone' ? 3 : 1.5); ctx.stroke();
}

function drawAt(o: Obj, p: { x: number; y: number; a: number }): void {
  const { w, h } = blockBox(o), R = Math.hypot(w, h) / 2, v = viewBounds();
  if (p.x + R < v.x0 || p.x - R > v.x1 || p.y + R < v.y0 || p.y - R > v.y1) return;
  ctx.save();
  ctx.translate(p.x, p.y); ctx.rotate(p.a);
  box(w, h, blockMat(o));
  ctx.restore();
}

/** How far through the last physics step this frame is (render/scene.ts sets it). */
export const between = { alpha: 1 };

/** Where the physics has it. */
export function drawBlock(o: Obj): void { const b = blocks.get(o.id); drawAt(o, b ? blockPose(b, between.alpha) : blockBox(o)); }
/** Where it was put down: being placed or edited. */
export const blockRest = (o: Obj): void => drawAt(o, blockBox(o));
