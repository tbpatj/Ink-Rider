// Drawing what items make (bolts, bombs), explosions, and the auras that
// show a rider's effects (ours and, from their poses, everyone's).
import { ctx } from '../dom';
import { BLAST_MS, blasts, pruneBlasts } from '../game/blasts';
import { FX, FX_IDS } from '../game/effects';
import { BOMB_R, bombFuse, bolts, boltAt, bombs, type BoltKind } from '../game/items';
import type { PosePoint } from './vehicles';

const TAU = Math.PI * 2;
const BOLT_COLOR: Record<BoltKind, string> = { laser: '#ef4444', zgblast: '#8b5cf6', freeze: '#38bdf8' };
const TAIL = 70;

/** Bolts in flight, bombs rolling, blasts fading. */
export function drawWeapons(): void {
  const now = performance.now();
  ctx.lineCap = 'round';
  for (const b of bolts) {
    if (b.hit) continue;
    const d = boltAt(b, now);
    if (d >= b.len) continue;
    const t0 = Math.max(0, d - TAIL), hx = b.x + b.dx * d, hy = b.y + b.dy * d;
    ctx.strokeStyle = BOLT_COLOR[b.w];
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 9;
    ctx.beginPath(); ctx.moveTo(b.x + b.dx * t0, b.y + b.dy * t0); ctx.lineTo(hx, hy); ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 3;
    ctx.strokeStyle = b.w === 'laser' ? '#fee2e2' : '#fff';
    const t1 = Math.max(0, d - TAIL * 0.6);
    ctx.beginPath(); ctx.moveTo(b.x + b.dx * t1, b.y + b.dy * t1); ctx.lineTo(hx, hy); ctx.stroke();
  }
  for (const m of bombs) {
    const k = bombFuse(m);
    // Flashes red, faster and faster as it nears the bang.
    const flash = Math.sin(now / 1000 * TAU * (1.5 + k * k * 9)) > 0 && k > 0.2;
    ctx.fillStyle = flash ? '#ef4444' : '#1f2937';
    ctx.beginPath(); ctx.arc(m.x, m.y, BOMB_R, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.beginPath(); ctx.arc(m.x - 3, m.y - 3, 2.5, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#a16207';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(m.x, m.y - BOMB_R); ctx.quadraticCurveTo(m.x + 4, m.y - BOMB_R - 6, m.x + 7, m.y - BOMB_R - 4); ctx.stroke();
    ctx.fillStyle = Math.random() > 0.5 ? '#fde047' : '#fb923c'; // the fuse's spark
    ctx.beginPath(); ctx.arc(m.x + 7, m.y - BOMB_R - 4, 2.2, 0, TAU); ctx.fill();
  }
  pruneBlasts();
  for (const b of blasts) {
    const k = Math.min(1, (now - b.t0) / BLAST_MS), r = b.r * (0.3 + 0.7 * Math.sqrt(k));
    ctx.globalAlpha = 1 - k;
    ctx.fillStyle = '#fdba74';
    ctx.beginPath(); ctx.arc(b.x, b.y, r * 0.7, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#f97316';
    ctx.lineWidth = 5 * (1 - k) + 1;
    ctx.beginPath(); ctx.arc(b.x, b.y, r, 0, TAU); ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** A soft ring round a rider for each effect on them (bitmask, as in the pose). */
export function drawAura(pts: readonly PosePoint[], bits: number, alpha: number): void {
  if (!bits || !pts.length) return;
  let x = 0, y = 0;
  for (const p of pts.slice(0, 3)) { x += p.x; y += p.y; }
  x /= Math.min(3, pts.length); y /= Math.min(3, pts.length);
  const pulse = 1 + Math.sin(performance.now() / 160) * 0.06;
  let r = 40;
  for (const id of FX_IDS) {
    if (!(bits & FX[id].bit)) continue;
    ctx.globalAlpha = alpha * 0.22;
    ctx.fillStyle = FX[id].color;
    ctx.beginPath(); ctx.arc(x, y - 12, r * pulse, 0, TAU); ctx.fill();
    ctx.globalAlpha = alpha * 0.7;
    ctx.strokeStyle = FX[id].color;
    ctx.lineWidth = 2;
    ctx.setLineDash(id === 'reverse' ? [6, 5] : []);
    ctx.beginPath(); ctx.arc(x, y - 12, r * pulse, 0, TAU); ctx.stroke();
    ctx.setLineDash([]);
    r += 7;
  }
  ctx.globalAlpha = 1;
}
