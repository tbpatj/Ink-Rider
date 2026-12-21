// The gate's drawing: the faint track it slides along, and the bar (a door)
// that slides up it and back. Only the bar is solid: it's all you can hit, so
// nothing else is drawn with hard edges. Drawn in the gate's own frame (foot
// at the origin, "up the gate" along -y), turned by its angle, so it looks
// right on its side or upside down.
import { ctx } from '../dom';
import { gateH, gateOpen, type Obj } from '../track/objects';
import { propRad } from '../track/objProps';

/** The bar's width: its ~4 px collision line plus the rider's reach, about. */
const BAR_W = 14;

export function drawGate(o: Obj, t: number): void {
  const h = gateH(o), lift = gateOpen(o, t) * (h - 4), bw = BAR_W / 2;
  ctx.save();
  ctx.translate(o.x1, o.y1);
  const r = propRad(o, 'rot');
  if (r) ctx.rotate(r);

  // Where it travels: a see-through strip, no edges.
  ctx.fillStyle = 'rgba(113,113,122,0.12)';
  ctx.beginPath(); ctx.roundRect(-bw, -h * 2, BAR_W, h * 2, bw); ctx.fill();

  // The door: a solid panel with an inset frame and a grip in the middle.
  const y0 = -h - lift;
  ctx.fillStyle = '#b91c1c';
  ctx.beginPath(); ctx.roundRect(-bw, y0, BAR_W, h, 3); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.roundRect(-bw + 3, y0 + 4, BAR_W - 6, h - 8, 2); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath(); ctx.roundRect(-1.5, y0 + h / 2 - 6, 3, 12, 1.5); ctx.fill();
  ctx.restore();
}
