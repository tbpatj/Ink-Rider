// Drawing the objects on the track (track/objects.ts) at time τ, and the
// ghost of one being placed.
import { ctx } from '../dom';
import { eachBall, muzzle, poppedOn } from '../game/hazards';
import type { Ride } from '../physics/body';
import {
  BALL_R, GATE_H, gateBar, launchDir, objs, PEND_AMP, pendAt, pendLen, PEND_R, PLAT_LEN, PLAT_TH, platAt, type Obj,
} from '../track/objects';
import { cam, viewBounds } from './camera';

const TAU = Math.PI * 2;

/** Roughly on screen? (r: how far its parts reach from its two points) */
function visible(o: Obj, r: number): boolean {
  const b = viewBounds();
  return Math.max(o.x1, o.x2) + r >= b.x0 && Math.min(o.x1, o.x2) - r <= b.x1 && Math.max(o.y1, o.y2) + r >= b.y0 && Math.min(o.y1, o.y2) - r <= b.y1;
}

/** Spikes: a strip of teeth on the side facing up. */
function spikes(o: Obj): void {
  const dx = o.x2 - o.x1, dy = o.y2 - o.y1, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l;
  let nx = -uy, ny = ux;
  if (ny > 0) { nx = -nx; ny = -ny; } // teeth up, whichever way it was dragged
  const n = Math.max(1, Math.round(l / 11)), w = l / n;
  ctx.fillStyle = '#9ca3af';
  ctx.strokeStyle = '#374151';
  ctx.lineWidth = 1.2;
  ctx.lineJoin = 'miter';
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const ax = o.x1 + ux * w * i, ay = o.y1 + uy * w * i;
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax + ux * w / 2 + nx * 11, ay + uy * w / 2 + ny * 11);
    ctx.lineTo(ax + ux * w, ay + uy * w);
  }
  ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#374151';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(o.x1, o.y1); ctx.lineTo(o.x2, o.y2); ctx.stroke();
}

function platform(o: Obj, t: number): void {
  ctx.strokeStyle = 'rgba(15,118,110,0.35)';
  ctx.lineWidth = 2 / cam.zoom;
  ctx.setLineDash([6 / cam.zoom, 5 / cam.zoom]);
  ctx.beginPath(); ctx.moveTo(o.x1, o.y1); ctx.lineTo(o.x2, o.y2); ctx.stroke();
  ctx.setLineDash([]);
  platBody(platAt(o, t));
}

function platBody(c: { x: number; y: number }): void {
  ctx.fillStyle = '#0f766e';
  ctx.beginPath(); ctx.roundRect(c.x - PLAT_LEN / 2, c.y - PLAT_TH, PLAT_LEN, PLAT_TH * 2, PLAT_TH); ctx.fill();
  ctx.fillStyle = '#5eead4';
  for (let x = -PLAT_LEN / 2 + 12; x < PLAT_LEN / 2 - 8; x += 22) ctx.fillRect(c.x + x, c.y - 1.5, 8, 3);
}

function gate(o: Obj, t: number): void {
  // The rails it slides on, then the bar: striped like a level crossing.
  ctx.strokeStyle = '#d4d4d8';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(o.x1 - 7, o.y1); ctx.lineTo(o.x1 - 7, o.y1 - GATE_H * 2); ctx.moveTo(o.x1 + 7, o.y1); ctx.lineTo(o.x1 + 7, o.y1 - GATE_H * 2); ctx.stroke();
  const [x1, y1, , y2] = gateBar(o, t);
  ctx.lineCap = 'butt';
  ctx.lineWidth = 9;
  ctx.strokeStyle = '#dc2626';
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x1, y2); ctx.stroke();
  ctx.strokeStyle = '#fff';
  ctx.setLineDash([10, 10]);
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x1, y2); ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineCap = 'round';
}

function pendulum(o: Obj, t: number): void {
  const c = pendAt(o, t);
  ctx.strokeStyle = '#52525b';
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(o.x1, o.y1); ctx.lineTo(c.x, c.y); ctx.stroke();
  ctx.fillStyle = '#3f3f46';
  ctx.beginPath(); ctx.arc(o.x1, o.y1, 5, 0, TAU); ctx.fill();
  ctx.fillStyle = '#1f2937';
  ctx.beginPath(); ctx.arc(c.x, c.y, PEND_R, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.beginPath(); ctx.arc(c.x - 5, c.y - 5, 5, 0, TAU); ctx.fill();
}

function launcher(o: Obj, t: number, ride: Ride | null): void {
  const d = launchDir(o), m = muzzle(o);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 11;
  ctx.lineCap = 'butt';
  ctx.beginPath(); ctx.moveTo(o.x1, o.y1); ctx.lineTo(m.x + d.x * 4, m.y + d.y * 4); ctx.stroke();
  ctx.lineCap = 'round';
  ctx.fillStyle = '#475569';
  ctx.beginPath(); ctx.arc(o.x1, o.y1, 12, 0, TAU); ctx.fill();
  const pops = poppedOn(ride);
  ctx.fillStyle = '#d9f99d';
  ctx.strokeStyle = '#65a30d';
  ctx.lineWidth = 1.5;
  eachBall(o, t, (k, x, y) => {
    if (pops?.has(`${o.id}:${k}`)) return;
    ctx.beginPath(); ctx.arc(x, y, BALL_R, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y, BALL_R * 0.55, -0.6, 0.9); ctx.stroke();
  });
}

function drawObj(o: Obj, t: number, ride: Ride | null): void {
  switch (o.kind) {
    case 'spike': spikes(o); break;
    case 'plat': platform(o, t); break;
    case 'gate': gate(o, t); break;
    case 'pend': pendulum(o, t); break;
    case 'launch': launcher(o, t, ride); break;
  }
}

/** Every object near the view, at τ. Balls our own ride popped are left out. */
export function drawObjects(t: number, ride: Ride | null): void {
  if (!objs.size) return;
  for (const o of objs.values()) if (o.kind === 'launch' || visible(o, o.kind === 'pend' ? 260 : o.kind === 'gate' ? 200 : 60)) drawObj(o, t, ride);
}

/**
 * The object being placed, see-through and still: moving parts that change
 * speed with the drag (a pendulum's swing, a platform's trip) would jump about
 * at every pixel. The pendulum hangs at rest with its swing marked; the
 * platform shows at both ends of its trip. The rest are drawn as they are at τ.
 */
export function drawObjGhost(o: Obj, t: number): void {
  ctx.globalAlpha = 0.5;
  if (o.kind === 'pend') {
    const L = pendLen(o);
    ctx.strokeStyle = '#a1a1aa';
    ctx.lineWidth = 1.5 / cam.zoom;
    ctx.setLineDash([5 / cam.zoom, 4 / cam.zoom]);
    ctx.beginPath(); ctx.arc(o.x1, o.y1, L, Math.PI / 2 - PEND_AMP, Math.PI / 2 + PEND_AMP); ctx.stroke();
    ctx.setLineDash([]);
    pendulum(o, 0);
  } else if (o.kind === 'plat') {
    platform(o, 0);
    ctx.globalAlpha = 0.25;
    platBody({ x: o.x2, y: o.y2 });
  } else drawObj(o, t, null);
  ctx.globalAlpha = 1;
}
