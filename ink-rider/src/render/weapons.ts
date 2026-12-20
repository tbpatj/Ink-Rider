// Drawing what items make (bolts, bombs), explosions, and the outline colour
// that shows a rider's effects (ours and, from their poses, everyone's).
import { ctx } from '../dom';
import { BLAST_MS, blasts, pruneBlasts } from '../game/blasts';
import { FX, FX_IDS } from '../game/effects';
import { BOMB_R, bombFuse, bolts, boltAt, bombs, type BoltKind } from '../game/items';
import { mixColors } from './outline';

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

/** How long each blink of a running-out effect's colour is on, then off (ms). */
const BLINK_MS = 130;

/**
 * The outline colour for a rider's effects (the pose's `f`, see fxPoseBits):
 * their colours mixed, or null with none. One that's running out blinks: on
 * its off beats its colour drops out of the mix (and with nothing else on,
 * the outline goes).
 */
export function fxOutline(bits: number): string | null {
  if (!(bits & 15)) return null;
  const off = Math.floor(performance.now() / BLINK_MS) % 2 === 1;
  const colors = FX_IDS.filter((id) => bits & FX[id].bit && !(off && bits & (FX[id].bit << 4))).map((id) => FX[id].color);
  return colors.length ? mixColors(colors) : null;
}
