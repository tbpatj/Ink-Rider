// The select tool on screen (editor/select.ts): what's selected lit up, the
// one object's handles, and the rectangle being dragged.
import { prop } from '../track/objProps';
import { coarsePointer, ctx } from '../dom';
import { editor } from '../editor/editor';
import { ARM_PX, handleObj, handlesOf, pruneSelection, sel, selectedObjs, selectedSegs, type Handle } from '../editor/select';
import { rideRunning } from '../game/ride';
import { rules } from '../mode/rules';
import { cam } from './camera';

const BLUE = '#2563eb';
const TAU = Math.PI * 2;

/** What's selected, in the world (under the riders, over the track and objects). */
export function drawSelection(): void {
  pruneSelection();
  if (!sel.objs.size && !sel.segs.size) return;
  const z = cam.zoom;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(37,99,235,0.4)';
  ctx.lineWidth = 3 + 8 / z;
  ctx.beginPath();
  for (const s of selectedSegs()) { ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); }
  ctx.stroke();
  ctx.strokeStyle = BLUE;
  ctx.lineWidth = 1.5 / z;
  ctx.setLineDash([5 / z, 4 / z]);
  for (const o of selectedObjs()) {
    ctx.beginPath(); ctx.arc(o.x1, o.y1, 20 / z, 0, TAU); ctx.stroke();
    if (o.x2 !== o.x1 || o.y2 !== o.y1) { ctx.beginPath(); ctx.moveTo(o.x1, o.y1); ctx.lineTo(o.x2, o.y2); ctx.stroke(); }
    // A missile launcher: how near its missiles lock on.
    if (o.kind === 'missile') {
      ctx.strokeStyle = 'rgba(220,38,38,0.55)';
      ctx.beginPath(); ctx.arc(o.x1, o.y1, prop(o, 'lock'), 0, TAU); ctx.stroke();
      ctx.strokeStyle = BLUE;
    }
  }
  ctx.setLineDash([]);
  if (editor.tool === 'select' && rules.select && !rideRunning()) drawHandles();
}

const COLORS: Record<Handle, string> = { move: BLUE, x: '#dc2626', y: '#16a34a', end: BLUE, knob: '#d97706' };

function drawHandles(): void {
  const o = handleObj();
  if (!o) return;
  const z = cam.zoom, r = (coarsePointer() ? 14 : 7) / z, hs = handlesOf(o), a = hs.move!;
  const active = sel.drag?.h;
  // Axis arrows: along the world's X and Y.
  for (const h of ['x', 'y'] as const) {
    const p = hs[h]!, ux = (p.x - a.x) / (ARM_PX / z), uy = (p.y - a.y) / (ARM_PX / z);
    ctx.strokeStyle = COLORS[h];
    ctx.fillStyle = COLORS[h];
    ctx.lineWidth = (active === h ? 3.5 : 2.5) / z;
    ctx.beginPath(); ctx.moveTo(a.x + ux * r, a.y + uy * r); ctx.lineTo(p.x, p.y); ctx.stroke();
    const s = 9 / z;
    ctx.beginPath();
    ctx.moveTo(p.x + ux * s, p.y + uy * s);
    ctx.lineTo(p.x - uy * s * 0.6, p.y + ux * s * 0.6);
    ctx.lineTo(p.x + uy * s * 0.6, p.y - ux * s * 0.6);
    ctx.closePath(); ctx.fill();
  }
  if (hs.knob) {
    const k = hs.knob;
    ctx.strokeStyle = 'rgba(217,119,6,0.5)';
    ctx.lineWidth = 1.5 / z;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(k.x, k.y); ctx.stroke();
    dot(k.x, k.y, r, COLORS.knob, active === 'knob');
    // A curved arrow in it: "turn me".
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5 / z;
    ctx.beginPath(); ctx.arc(k.x, k.y, r * 0.5, -2.2, 1.2); ctx.stroke();
  }
  if (hs.end) {
    const e = hs.end;
    ctx.fillStyle = active === 'end' ? BLUE : '#fff';
    ctx.strokeStyle = BLUE;
    ctx.lineWidth = 2 / z;
    ctx.beginPath(); ctx.rect(e.x - r, e.y - r, r * 2, r * 2); ctx.fill(); ctx.stroke();
  }
  dot(a.x, a.y, r, COLORS.move, active === 'move');
  // Four little ticks on the move handle: "drag me anywhere".
  ctx.strokeStyle = active === 'move' ? '#fff' : BLUE;
  ctx.lineWidth = 1.5 / z;
  ctx.beginPath();
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(a.x + dx * r * 0.3, a.y + dy * r * 0.3); ctx.lineTo(a.x + dx * r * 0.7, a.y + dy * r * 0.7); }
  ctx.stroke();
}

function dot(x: number, y: number, r: number, color: string, on: boolean): void {
  ctx.fillStyle = on ? color : '#fff';
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5 / cam.zoom;
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); ctx.stroke();
}

/** The rectangle being dragged, on screen (after the world's transform is undone). */
export function drawSelectRect(): void {
  const r = sel.rect;
  if (!r) return;
  const x = Math.min(r.x0, r.x1), y = Math.min(r.y0, r.y1), w = Math.abs(r.x1 - r.x0), h = Math.abs(r.y1 - r.y0);
  ctx.fillStyle = 'rgba(37,99,235,0.08)';
  ctx.strokeStyle = BLUE;
  ctx.lineWidth = 1;
  ctx.setLineDash([5, 4]);
  ctx.fillRect(x, y, w, h);
  ctx.strokeRect(x + 0.5, y + 0.5, w, h);
  ctx.setLineDash([]);
}
