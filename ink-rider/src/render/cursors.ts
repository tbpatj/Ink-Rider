// Other players' cursors: the old arrow shape with a name tag. Updates arrive
// ~20 times a second; drawing a little in the past lets us glide between two
// of them instead of jumping to each.
import { ctx } from '../dom';
import { race } from '../mode/race';
import { vs } from '../mode/versus';
import { DELAY_MS } from '../net/remote';
import { room, type CursorTrack } from '../state';
import { colorOf } from '../util/color';
import type { Vec } from '../util/math';
import { cam } from './camera';

/** Cursors that have not moved for this long are hidden. */
const STALE_MS = 8000;

function lerpSnaps(snaps: CursorTrack['snaps'], t: number): Vec {
  for (let i = snaps.length - 1; i > 0; i--) {
    const a = snaps[i - 1], b = snaps[i];
    if (a.t <= t) {
      const k = Math.min(1, (t - a.t) / Math.max(1, b.t - a.t));
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
    }
  }
  return snaps[0];
}

/** Racing shows no cursors: they distract, and pointing out a line helps whoever has a mouse. */
const racing = (): boolean => race.on || (vs.on && vs.phase === 'race');

export function drawCursors(): void {
  if (racing()) return;
  const now = performance.now(), s = 0.5 / cam.zoom;
  ctx.font = `600 ${11 / cam.zoom}px system-ui, sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (const [id, p] of room.peers) {
    if (!p.cursor || p.away || now - p.cursor.t > STALE_MS) continue;
    const at = lerpSnaps(p.cursor.snaps, now - DELAY_MS), color = colorOf(id), name = p.name || 'Rider';
    // Drawn upright on screen however the view is turned, tip at the cursor.
    ctx.save();
    ctx.translate(at.x, at.y);
    ctx.rotate(-cam.rot);
    const x = 0, y = 0;
    ctx.fillStyle = color; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1 / cam.zoom;
    ctx.beginPath();
    ctx.moveTo(x, y); ctx.lineTo(x + 36 * s, y + 24 * s); ctx.lineTo(x + 20 * s, y + 27 * s); ctx.lineTo(x + 12 * s, y + 39 * s);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    const w = ctx.measureText(name).width + 14 / cam.zoom, h = 20 / cam.zoom, lx = x + 22 * s, ly = y + 28 * s;
    ctx.beginPath(); ctx.roundRect(lx, ly, w, h, 6 / cam.zoom); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.fillText(name, lx + 7 / cam.zoom, ly + h / 2);
    ctx.restore();
  }
  ctx.textBaseline = 'alphabetic';
}
