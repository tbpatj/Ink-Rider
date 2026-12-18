// The world behind the riders: dot grid, start flag, the track, and the
// preview of the line being drawn.
import { START } from '../config';
import { ctx } from '../dom';
import { editor } from '../editor/editor';
import { LINE_TYPES, type LineTypeId } from '../track/lineTypes';
import { segs, type Seg } from '../track/track';
import { cam, toWorld, view } from './camera';

/** Below this zoom the grid and line markings are left out. */
const DETAIL_ZOOM = 0.35;
/** Draw order: scenery underneath. */
const DRAW_ORDER: LineTypeId[] = ['s', 'n', 'k', 'g', 'o', 'b'];

export function drawGrid(): void {
  if (cam.zoom < DETAIL_ZOOM) return;
  const step = 50, tl = toWorld(0, 0), br = toWorld(view.w, view.h), r = 1.2 / cam.zoom;
  ctx.fillStyle = '#e8e8e8';
  for (let x = Math.floor(tl.x / step) * step; x < br.x; x += step)
    for (let y = Math.floor(tl.y / step) * step; y < br.y; y += step) ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

export function drawStart(): void {
  ctx.strokeStyle = '#9ca3af';
  ctx.lineWidth = 2 / cam.zoom;
  ctx.beginPath(); ctx.moveTo(START.x, START.y + 12); ctx.lineTo(START.x, START.y - 40); ctx.stroke();
  ctx.fillStyle = '#16a34a';
  ctx.beginPath(); ctx.moveTo(START.x, START.y - 40); ctx.lineTo(START.x + 20, START.y - 33); ctx.lineTo(START.x, START.y - 26); ctx.fill();
}

/**
 * Lines by type, scenery underneath. Boost lines get chevrons pointing the way
 * they push, gravity lines ticks, sticky lines dots, bouncy lines a wave.
 */
export function drawTrack(): void {
  const tl = toWorld(0, 0), br = toWorld(view.w, view.h), pad = 10;
  const byType: Partial<Record<LineTypeId, Seg[]>> = {};
  for (const s of segs.values()) {
    if (Math.max(s.x1, s.x2) < tl.x - pad || Math.min(s.x1, s.x2) > br.x + pad ||
        Math.max(s.y1, s.y2) < tl.y - pad || Math.min(s.y1, s.y2) > br.y + pad) continue;
    (byType[s.type] ||= []).push(s);
  }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const detail = cam.zoom > DETAIL_ZOOM;
  for (const t of DRAW_ORDER) {
    const list = byType[t];
    if (!list) continue;
    ctx.strokeStyle = ctx.fillStyle = LINE_TYPES[t].color;
    ctx.lineWidth = t === 's' ? 2.5 : 3;
    ctx.beginPath();
    for (const s of list) { ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); }
    ctx.stroke();
    if (!detail || t === 'n' || t === 's') continue;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (const s of list) lineMarks(s, t);
    if (t === 'k') ctx.fill(); else ctx.stroke();
  }
}

/**
 * Marks along one line, added to the current path. Spacing carries on along
 * the line's own length, so freehand strokes look even.
 */
function lineMarks(s: Seg, t: LineTypeId): void {
  const dx = s.x2 - s.x1, dy = s.y2 - s.y1, l = Math.hypot(dx, dy);
  if (l < 1) return;
  const ux = dx / l, uy = dy / l, nx = -uy, ny = ux, gap = t === 'o' ? 8 : 11;
  for (let d = gap / 2; d < l; d += gap) {
    const x = s.x1 + ux * d, y = s.y1 + uy * d;
    if (t === 'b') { ctx.moveTo(x - ux * 4 + nx * 4.5, y - uy * 4 + ny * 4.5); ctx.lineTo(x + ux * 1.5, y + uy * 1.5); ctx.lineTo(x - ux * 4 - nx * 4.5, y - uy * 4 - ny * 4.5); }
    else if (t === 'g') { ctx.moveTo(x + nx * 4.5, y + ny * 4.5); ctx.lineTo(x - nx * 4.5, y - ny * 4.5); }
    else if (t === 'k') { ctx.moveTo(x + nx * 3.2 + 1.3, y + ny * 3.2); ctx.arc(x + nx * 3.2, y + ny * 3.2, 1.3, 0, Math.PI * 2); ctx.moveTo(x - nx * 3.2 + 1.3, y - ny * 3.2); ctx.arc(x - nx * 3.2, y - ny * 3.2, 1.3, 0, Math.PI * 2); }
    else if (t === 'o') { ctx.moveTo(x - ux * 4, y - uy * 4); ctx.quadraticCurveTo(x + nx * 6, y + ny * 6, x + ux * 4, y + uy * 4); }
  }
}

/** The straight line being drawn, and the snap ring. */
export function drawPreview(): void {
  const { stroke, pointer, tool } = editor;
  if (stroke?.straight) {
    ctx.strokeStyle = LINE_TYPES[editor.lineType].color;
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(stroke.start.x, stroke.start.y); ctx.lineTo(pointer.wx, pointer.wy); ctx.stroke();
    ctx.globalAlpha = 1;
  }
  if (pointer.snap && pointer.inside && (tool === 'draw' || tool === 'line')) {
    ctx.strokeStyle = '#3995fd';
    ctx.lineWidth = 2 / cam.zoom;
    ctx.beginPath(); ctx.arc(pointer.snap.x, pointer.snap.y, 6 / cam.zoom, 0, Math.PI * 2); ctx.stroke();
  }
}
