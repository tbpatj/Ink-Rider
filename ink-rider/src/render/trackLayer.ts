// The world behind the riders: dot grid, flags, the track, and the preview
// of the line being drawn.
import { ctx } from '../dom';
import { canReplace, clearClip, clearSpots, editor, lineTypeNow, objBlocked, objFirstNow, objFrom, REPLACE_REACH, replaceable } from '../editor/editor';
import { drawObjGhost } from './objects';
import { rules } from '../mode/rules';
import { passedCheckpoints } from '../game/ride';
import { crumbleK } from '../physics/body';
import { sharedNow } from '../net/claims';
import { rideType } from '../track/content';
import { flags, POLE } from '../track/flags';
import type { Vec } from '../util/math';
import { LINE_TYPES, type LineTypeId } from '../track/lineTypes';
import { closestOnSeg, near, segs, type Seg } from '../track/track';
import { cam, viewBounds } from './camera';

/** Below this zoom the grid and line markings are left out. */
const DETAIL_ZOOM = 0.35;
/** Draw order: scenery underneath. */
const DRAW_ORDER: LineTypeId[] = ['s', 'n', 't', 'h', 'k', 'g', 'o', 'b'];

export function drawGrid(): void {
  if (cam.zoom < DETAIL_ZOOM) return;
  const step = 50, b = viewBounds(), r = 1.2 / cam.zoom;
  ctx.fillStyle = '#e8e8e8';
  for (let x = Math.floor(b.x0 / step) * step; x < b.x1; x += step)
    for (let y = Math.floor(b.y0 / step) * step; y < b.y1; y += step) ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

function pole(f: Vec): void {
  ctx.strokeStyle = '#9ca3af';
  ctx.lineWidth = 2 / cam.zoom;
  ctx.beginPath(); ctx.moveTo(f.x, f.y + 12); ctx.lineTo(f.x, f.y - POLE); ctx.stroke();
}

/** A pennant on a pole: the start is green. */
function pennant(f: Vec, color: string, fill: boolean): void {
  pole(f);
  ctx.beginPath(); ctx.moveTo(f.x, f.y - POLE); ctx.lineTo(f.x + 20, f.y - POLE + 7); ctx.lineTo(f.x, f.y - POLE + 14); ctx.closePath();
  if (fill) { ctx.fillStyle = color; ctx.fill(); }
  else { ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = color; ctx.lineWidth = 2 / cam.zoom; ctx.stroke(); }
}

/** A checkered flag. */
function finishFlag(f: Vec): void {
  pole(f);
  const s = 5, x0 = f.x, y0 = f.y - POLE;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
    ctx.fillStyle = (i + j) % 2 ? '#fff' : '#111';
    ctx.fillRect(x0 + i * s, y0 + j * s, s, s);
  }
  ctx.strokeStyle = '#111'; ctx.lineWidth = 1 / cam.zoom; ctx.strokeRect(x0, y0, 4 * s, 3 * s);
}

/** The zones round the start and the finish where nothing new can go (versus drawing): shaded, dashed edge. */
function drawKeepClear(): void {
  if (!rules.keepClear) return; // the drawing phase, flyover included
  ctx.lineWidth = 2 / cam.zoom;
  ctx.setLineDash([8 / cam.zoom, 6 / cam.zoom]);
  for (const f of clearSpots()) {
    ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(220,38,38,.06)'; ctx.fill();
    ctx.strokeStyle = 'rgba(220,38,38,.45)'; ctx.stroke();
  }
  ctx.setLineDash([]);
}

/** Start, checkpoints (filled once you have passed them this run) and finish. */
export function drawFlags(): void {
  drawKeepClear();
  pennant(flags.start, '#16a34a', true);
  for (const c of flags.cps) pennant(c, '#2563eb', passedCheckpoints().has(c.id));
  if (flags.finish) finishFlag(flags.finish);
}

/**
 * Lines by type, scenery underneath. Boost lines get chevrons pointing the way
 * they push, gravity lines ticks, sticky lines dots, bouncy lines a wave,
 * honey drips below, traps cracks across.
 */
export function drawTrack(): void {
  const b = viewBounds(), pad = 10, tl = { x: b.x0, y: b.y0 }, br = { x: b.x1, y: b.y1 };
  const byType: Partial<Record<LineTypeId, Seg[]>> = {};
  const fading: [Seg, number][] = [], now = sharedNow();
  for (const s of segs.values()) {
    if (Math.max(s.x1, s.x2) < tl.x - pad || Math.min(s.x1, s.x2) > br.x + pad ||
        Math.max(s.y1, s.y2) < tl.y - pad || Math.min(s.y1, s.y2) > br.y + pad) continue;
    const type = rideType(s.type); // a type switched off for this match is plain track
    if (type === 't') { // traps fade out under whoever rode them first, then are gone for a while
      const k = crumbleK(s, now);
      if (k >= 1) continue;
      if (k > 0) { fading.push([s, k]); continue; }
    }
    (byType[type] ||= []).push(s);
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
    if (t === 'k' || t === 'h') ctx.fill(); else ctx.stroke();
  }
  ctx.strokeStyle = LINE_TYPES.t.color;
  ctx.lineWidth = 3;
  for (const [s, k] of fading) {
    ctx.globalAlpha = 1 - k * 0.8;
    ctx.setLineDash([5, 4 + k * 8]);
    ctx.beginPath(); ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
}

/**
 * Marks along one line, added to the current path. Spacing carries on along
 * the line's own length, so freehand strokes look even.
 */
function lineMarks(s: Seg, t: LineTypeId): void {
  const dx = s.x2 - s.x1, dy = s.y2 - s.y1, l = Math.hypot(dx, dy);
  if (l < 1) return;
  const ux = dx / l, uy = dy / l, nx = -uy, ny = ux, gap = t === 'o' ? 8 : t === 'h' ? 9 : 11;
  for (let d = gap / 2; d < l; d += gap) {
    const x = s.x1 + ux * d, y = s.y1 + uy * d;
    if (t === 'b') { ctx.moveTo(x - ux * 4 + nx * 4.5, y - uy * 4 + ny * 4.5); ctx.lineTo(x + ux * 1.5, y + uy * 1.5); ctx.lineTo(x - ux * 4 - nx * 4.5, y - uy * 4 - ny * 4.5); }
    else if (t === 'g') { ctx.moveTo(x + nx * 4.5, y + ny * 4.5); ctx.lineTo(x - nx * 4.5, y - ny * 4.5); }
    else if (t === 'k') { ctx.moveTo(x + nx * 3.2 + 1.3, y + ny * 3.2); ctx.arc(x + nx * 3.2, y + ny * 3.2, 1.3, 0, Math.PI * 2); ctx.moveTo(x - nx * 3.2 + 1.3, y - ny * 3.2); ctx.arc(x - nx * 3.2, y - ny * 3.2, 1.3, 0, Math.PI * 2); }
    else if (t === 'h') { // a drip hanging off the line, longer every third one
      const len = 3 + ((d / gap) % 3 < 1 ? 3 : 1);
      ctx.moveTo(x - ux * 1.6, y - uy * 1.6); ctx.lineTo(x + ux * 1.6, y + uy * 1.6); const k = ny >= 0 ? len : -len; ctx.lineTo(x + nx * k, y + ny * k); ctx.closePath(); // down, whichever way it was drawn
    } else if (t === 't') { ctx.moveTo(x + nx * 3 - ux * 2, y + ny * 3 - uy * 2); ctx.lineTo(x - nx * 3 + ux * 2, y - ny * 3 + uy * 2); }
    else if (t === 'o') { ctx.moveTo(x - ux * 4, y - uy * 4); ctx.quadraticCurveTo(x + nx * 6, y + ny * 6, x + ux * 4, y + uy * 4); }
  }
}

/** The straight line being drawn, and the snap ring. */
export function drawPreview(t: number): void {
  const { stroke, pointer, tool } = editor;
  if ((rules.place || (tool === 'object' && rules.draw && rules.objects)) && (editor.objDrag || pointer.inside || objFirstNow())) objPreview(t);
  if (stroke?.straight) {
    ctx.strokeStyle = LINE_TYPES[lineTypeNow()].color;
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = 3;
    // Not in a keep-clear zone, and only as far as the ink goes.
    let ink = rules.ink ? rules.ink.left : Infinity;
    ctx.beginPath();
    for (const [a, b] of clearClip(stroke.start, { x: pointer.wx, y: pointer.wy })) {
      if (ink <= 0) break;
      const l = Math.hypot(b.x - a.x, b.y - a.y), k = Math.min(1, ink / l);
      ink -= l;
      ctx.moveTo(a.x, a.y); ctx.lineTo(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  if (tool === 'replace' && pointer.inside && rules.draw) replacePreview(pointer.wx, pointer.wy);
  if (pointer.snap && pointer.inside && (tool === 'draw' || tool === 'line' || tool === 'flag')) {
    ctx.strokeStyle = '#3995fd';
    ctx.lineWidth = 2 / cam.zoom;
    ctx.beginPath(); ctx.arc(pointer.snap.x, pointer.snap.y, 6 / cam.zoom, 0, Math.PI * 2); ctx.stroke();
  }
}

/** Lines already looked at this frame (near() can repeat one); reused, not reallocated each frame. */
const previewSeen = new Set<Seg>();

/** Replace: a ring in the new type's colour, and the lines in it that would change (with the ink left), lit up. */
function replacePreview(x: number, y: number): void {
  const reach = REPLACE_REACH / cam.zoom, t = lineTypeNow(), color = LINE_TYPES[t].color, seen = previewSeen, spots = clearSpots();
  seen.clear();
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 7;
  ctx.beginPath();
  near(x, y, reach, (s) => {
    if (seen.has(s)) return;
    seen.add(s);
    const [qx, qy] = closestOnSeg(x, y, s);
    if ((qx - x) ** 2 + (qy - y) ** 2 < reach * reach && replaceable(s, t, spots) && canReplace(s, t)) { ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); }
  });
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.lineWidth = 2 / cam.zoom;
  ctx.setLineDash([4 / cam.zoom, 3 / cam.zoom]);
  ctx.beginPath(); ctx.arc(x, y, reach, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
}

/**
 * The object about to go down: dragged out, or (a mouse hovering, nothing
 * pressed) its default shape under the pointer. Red ring where it can't go.
 */
function objPreview(t: number): void {
  const d = editor.objDrag, p = { x: editor.pointer.wx, y: editor.pointer.wy }, first = objFirstNow();
  // A two-tap object with its first point down: from there to the pointer, as it would go.
  const at = first ?? (d ? d.a : p), o = objFrom(at, d ? d.b : p, !!first);
  drawObjGhost(o, t);
  if (objBlocked(o)) {
    // Under the press (for a hanging object, its end rather than its pivot).
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 2 / cam.zoom;
    ctx.beginPath(); ctx.arc(at.x, at.y, 14 / cam.zoom, 0, Math.PI * 2); ctx.moveTo(at.x - 10 / cam.zoom, at.y - 10 / cam.zoom); ctx.lineTo(at.x + 10 / cam.zoom, at.y + 10 / cam.zoom); ctx.stroke();
  }
}
