// The gate's drawing: its frame, and the bar that slides up it and back.
// Drawn in the gate's own frame (foot at the origin, "up the gate" along -y),
// turned by its angle, so it looks right on its side or upside down.
import { ctx } from '../dom';
import { gateH, gateOpen, type Obj } from '../track/objects';
import { propRad } from '../track/objProps';

const BAR_W = 14;   // the bar's width: its ~4px collision line plus the rider's reach, about
const POST_W = 4;   // each post of the frame, either side of the bar
const STRIPE = 12;  // one hazard band (white), then one red, along the bar

export function drawGate(o: Obj, t: number): void {
  const h = gateH(o), lift = gateOpen(o, t) * (h - 4), top = -h * 2;
  const bw = BAR_W / 2, ox = bw + POST_W;
  ctx.save();
  ctx.translate(o.x1, o.y1);
  const r = propRad(o, 'rot');
  if (r) ctx.rotate(r);

  // The frame: a pale channel the bar runs in, with a solid post down each side.
  ctx.fillStyle = '#e4e4e7';
  ctx.fillRect(-bw, top, BAR_W, -top);
  ctx.fillStyle = '#71717a';
  ctx.beginPath();
  ctx.roundRect(-ox, top, POST_W, -top, 1.5);
  ctx.roundRect(bw, top, POST_W, -top, 1.5);
  ctx.fill();
  // A cap across the top of the frame, and a foot plate where it meets the track.
  ctx.fillStyle = '#3f3f46';
  ctx.beginPath();
  ctx.roundRect(-ox - 2, top - 5, (ox + 2) * 2, 6, 2);
  ctx.roundRect(-ox - 6, -4, (ox + 6) * 2, 6, 2);
  ctx.fill();

  // The bar: red, with white diagonal bands clipped inside it, and a dark rim.
  const y0 = -h - lift;
  ctx.beginPath();
  ctx.roundRect(-bw, y0, BAR_W, h, 3);
  ctx.fillStyle = '#dc2626';
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  for (let y = y0 - BAR_W; y < y0 + h; y += STRIPE * 2) {
    ctx.moveTo(-bw, y + BAR_W);
    ctx.lineTo(bw, y);
    ctx.lineTo(bw, y + STRIPE);
    ctx.lineTo(-bw, y + STRIPE + BAR_W);
    ctx.closePath();
  }
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = '#7f1d1d';
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.roundRect(-bw, y0, BAR_W, h, 3);
  ctx.stroke();
  ctx.restore();
}
