// Mouse, pen and touch on the canvas: draw, erase, pan, pinch and wheel zoom.
//
// Touch: one finger draws (or erases, or pans with the pan tool). A second
// finger turns it into a pinch: zoom and pan with both, take back whatever the
// first finger had started, and draw nothing until every finger is up.
import { canvas } from '../dom';
import { cancelStroke, editor, eraseAt, hasInk, newSeg, placeFlag, placeObj, replaceAt, snap } from '../editor/editor';
import { toast } from '../ui/toast';
import { hands } from '../game/pickups';
import { riding, useHeldItem } from '../game/ride';
import { onRulesChange, rules } from '../mode/rules';
import { flush } from '../net/sync';
import { cam, clampZoom, screenToWorldDelta, toWorld, view } from '../render/camera';
import { room } from '../state';
import { closeMenus } from '../ui/rideUi';
import type { Vec } from '../util/math';

/** Freehand adds a segment once the pointer is this far (squared, ~14 px) from the last. */
const FREEHAND_STEP2 = 200;
/** Shortest segment kept when a stroke ends (squared): straight lines, freehand. */
const MIN_STRAIGHT2 = 50;
const MIN_FREEHAND2 = 16;

let panning: { sx: number; sy: number; cx: number; cy: number } | null = null;
let eraseHeld = false;
/** Lines replaced in this drag, each once; null when not replacing. */
let replacing: Set<string> | null = null;
const touches = new Map<number, Vec>(); // pointerId -> screen position
let pinch: { d0: number; zoom0: number; world: Vec } | null = null; // while two fingers are (or were) down
/**
 * A press that may be a tap to use the item in our hands (a touch, or free
 * draw, where pressing also draws, erases or places): it is one if it lets
 * go soon, where it began. `flag`: a flag it would place if it isn't.
 */
let itemTap: { id: number; x: number; y: number; t: number; follow: boolean; flag: Vec | null } | null = null;
const ITEM_TAP_MS = 250;
const ITEM_TAP_PX = 8;

function touchMid(): Vec & { d: number } {
  const [a, b] = [...touches.values()];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
}

function startPinch(): void {
  cancelStroke(); // take back the first finger's stroke
  panning = null;
  eraseHeld = false;
  replacing = null;
  itemTap = null;
  editor.objDrag = null; // a second finger cancels placing
  editor.pointer.snap = null;
  const m = touchMid();
  pinch = { d0: m.d, zoom0: cam.zoom, world: toWorld(m.x, m.y) };
  cam.follow = false;
}

function movePinch(p: NonNullable<typeof pinch>): void {
  if (touches.size < 2) return;
  const m = touchMid();
  cam.zoom = clampZoom(p.zoom0 * m.d / p.d0);
  const d = screenToWorldDelta(m.x - view.w / 2, m.y - view.h / 2); // keep the pinched spot under the fingers
  cam.x = p.world.x - d.x;
  cam.y = p.world.y - d.y;
}

function onPointerDown(e: PointerEvent): void {
  canvas.setPointerCapture(e.pointerId);
  closeMenus();
  if (e.pointerType === 'touch') {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size >= 2) { if (touches.size === 2) startPinch(); return; }
    if (pinch) return;
  }
  const w = toWorld(e.clientX, e.clientY);
  // Holding an item while riding: a press uses it, aimed there. A mouse
  // while racing (no drawing) at once; otherwise only a tap, so strokes still
  // draw and a pinch or a pan doesn't spend it.
  itemTap = null;
  if (hands.held && riding() && e.button === 0 && room.code) {
    if (!rules.draw && e.pointerType === 'mouse') { useHeldItem(w); return; }
    // Whatever the tool: a quick, still tap is the item, never a dot, an erase, a flag or an object.
    itemTap = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), follow: cam.follow, flag: null };
  }
  if (editor.tool === 'pan' || e.button === 1 || e.button === 2) {
    panning = { sx: e.clientX, sy: e.clientY, cx: cam.x, cy: cam.y };
    cam.follow = false;
    return;
  }
  if (!room.code) return;
  // Placing an object: press, drag to shape or aim it, let go to put it down.
  if (rules.place || (editor.tool === 'object' && rules.draw && rules.objects)) { editor.objDrag = { a: w, b: w }; return; }
  if (!rules.draw) return;
  // Maybe an item tap: erase and replace start once the pointer moves, a flag goes down on letting go.
  const maybeTap = itemTap?.id === e.pointerId;
  if (editor.tool === 'erase') { eraseHeld = true; if (!maybeTap) eraseAt(w.x, w.y); return; }
  if (editor.tool === 'replace') { replacing = new Set(); if (!maybeTap) replaceAt(w.x, w.y, replacing, false); return; }
  const p = snap(w);
  if (editor.tool === 'flag') { if (maybeTap) itemTap!.flag = p; else placeFlag(p); return; }
  if (!hasInk()) { toast('Out of ink'); return; }
  editor.stroke = { start: { x: p.x, y: p.y }, last: { x: p.x, y: p.y }, straight: editor.tool === 'line', ids: [] };
}

function onPointerMove(e: PointerEvent): void {
  if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch) { movePinch(pinch); return; }
  const w = toWorld(e.clientX, e.clientY), pointer = editor.pointer, stroke = editor.stroke;
  pointer.inside = true;
  if (panning) {
    const d = screenToWorldDelta(e.clientX - panning.sx, e.clientY - panning.sy);
    cam.x = panning.cx - d.x;
    cam.y = panning.cy - d.y;
    return;
  }
  // Erase and replace work where the pointer is, not at the line end it would snap to.
  const p = editor.tool === 'erase' || editor.tool === 'replace' || editor.tool === 'object' ? { ...w, snapped: false } : snap(w, stroke?.straight ? stroke.start : null);
  pointer.wx = p.x; pointer.wy = p.y; pointer.snap = p.snapped ? p : null; pointer.dirty = true;
  if (editor.objDrag) { editor.objDrag.b = w; return; }
  if (!rules.draw) return;
  if (eraseHeld) { eraseAt(w.x, w.y); return; }
  if (replacing) { replaceAt(w.x, w.y, replacing, true); return; }
  if (!stroke || stroke.straight) return;
  // Freehand: a new segment every ~14 px, like the old version.
  if ((w.x - stroke.last.x) ** 2 + (w.y - stroke.last.y) ** 2 >= FREEHAND_STEP2) {
    newSeg(stroke.last, w);
    stroke.last = { x: w.x, y: w.y };
  }
}

function onPointerEnd(e: PointerEvent): void {
  if (touches.delete(e.pointerId) && pinch) {
    if (!touches.size) pinch = null;
    return; // fingers lifting after a pinch never draw
  }
  if (pinch) return;
  const tap = itemTap;
  itemTap = null;
  if (tap && tap.id === e.pointerId && performance.now() - tap.t < ITEM_TAP_MS && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < ITEM_TAP_PX) {
    // A tap: no stroke from it, the camera keeps following, and the item goes.
    panning = null;
    cancelStroke();
    eraseHeld = false;
    replacing = null;
    editor.objDrag = null;
    cam.follow = tap.follow;
    useHeldItem(toWorld(e.clientX, e.clientY));
    return;
  }
  if (tap?.flag) placeFlag(tap.flag); // not a tap after all: the flag it pressed for
  panning = null;
  eraseHeld = false;
  if (replacing) { replacing = null; flush(); }
  const drag = editor.objDrag;
  if (drag) { editor.objDrag = null; placeObj(drag.a, toWorld(e.clientX, e.clientY)); }
  const stroke = editor.stroke;
  if (stroke) {
    const end = snap(toWorld(e.clientX, e.clientY), stroke.straight ? stroke.start : null);
    const from = stroke.straight ? stroke.start : stroke.last;
    const min = stroke.straight ? MIN_STRAIGHT2 : MIN_FREEHAND2;
    if ((end.x - from.x) ** 2 + (end.y - from.y) ** 2 >= min) newSeg(from, end);
    editor.stroke = null;
    flush();
  }
}

function onWheel(e: WheelEvent): void {
  e.preventDefault();
  if (panning) return; // a nudged wheel while middle-dragging should not zoom
  const before = toWorld(e.clientX, e.clientY);
  cam.zoom = clampZoom(cam.zoom * Math.exp(-e.deltaY * 0.0015));
  const after = toWorld(e.clientX, e.clientY);
  cam.x += before.x - after.x; cam.y += before.y - after.y;
}

/** End any stroke or erase drag the rules no longer allow (a phase or screen changed under it). */
function onRules(): void {
  if (!rules.place && !(rules.draw && rules.objects)) editor.objDrag = null;
  if (rules.draw) return;
  eraseHeld = false;
  replacing = null;
  if (editor.stroke) { editor.stroke = null; flush(); }
}

export function initCanvasInput(): void {
  onRulesChange(onRules);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  // Middle button: no autoscroll (it sends scrolls, which would zoom) and no paste.
  canvas.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });
  canvas.addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault(); });
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerEnd);
  canvas.addEventListener('pointercancel', onPointerEnd);
  canvas.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') editor.pointer.inside = false; });
  canvas.addEventListener('wheel', onWheel, { passive: false });
}
