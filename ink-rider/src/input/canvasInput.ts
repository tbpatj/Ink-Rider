// Mouse, pen and touch on the canvas: draw, erase, pan, pinch and wheel zoom.
//
// Touch: one finger draws (or erases, replaces, places, or pans with the pan
// tool), but only once it is clearly one finger: a press waits (TOUCH_WAIT_MS)
// and acts when it is let go (a tap) or dragged past TAP_PX. A second finger
// before then makes it a pinch and nothing happens to the track. A second
// finger later still turns it into a pinch: zoom and pan with both, take back
// the first finger's stroke or object (an erase or a replace already done
// stays), and draw nothing until every finger is up.
//
// While a ride is going, touches (and pens) never draw or place: the toolbar
// is hidden then. A tap uses the item in our hands; a pinch zooms.
import { canvas } from '../dom';
import { cancelStroke, editor, eraseAt, hasInk, newSeg, placeFlag, placeObj, replaceAt, snap } from '../editor/editor';
import { toast } from '../ui/toast';
import { hands } from '../game/pickups';
import { rideRunning, riding, useHeldItem } from '../game/ride';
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
/** A press that moves less than this (screen px) is a tap, more a drag. */
const TAP_PX = 10;
/** A touch drags the track no sooner than this after it went down: time for a pinch's second finger. */
const TOUCH_WAIT_MS = 120;
/** A tap that uses the item in our hands lets go within this. */
const ITEM_TAP_MS = 250;

let panning: { sx: number; sy: number; cx: number; cy: number } | null = null;
let eraseHeld = false;
/** Lines replaced in this drag, each once; null when not replacing. */
let replacing: Set<string> | null = null;
const touches = new Map<number, Vec>(); // pointerId -> screen position
let pinch: { d0: number; zoom0: number; world: Vec } | null = null; // while two fingers are (or were) down

/**
 * A press waiting to see what it is: a touch (a tap, a drag, or the first
 * finger of a pinch), or one that may be a tap to use the item in our hands.
 * `edit`: the tool acts on it (beginPress, at `w`) once it is a drag or let
 * go. `item`: a quick, still tap uses the item instead. `follow`: the camera's
 * follow before the press (a tap keeps it).
 */
let press: {
  id: number; x: number; y: number; w: Vec; t: number; touch: boolean;
  edit: boolean; item: boolean; follow: boolean; dragged: boolean; timer: ReturnType<typeof setTimeout> | null;
} | null = null;

function dropPress(): void {
  if (press?.timer) clearTimeout(press.timer);
  press = null;
}

/** Touches and pens do nothing to the track while a ride is going. */
const noEditNow = (e: PointerEvent): boolean => e.pointerType !== 'mouse' && rideRunning();

/** End any drag on the track (lines retyped so far go out). The stroke is the caller's. */
function endDrags(): void {
  panning = null;
  eraseHeld = false;
  if (replacing) { replacing = null; flush(); }
  editor.objDrag = null;
  editor.pointer.snap = null;
}

/**
 * What the tool does on a press at w, by the rules as they are now (a
 * waiting press may start after they changed): start a stroke, an erase or
 * replace drag, or an object; put down a flag.
 */
function beginPress(w: Vec): void {
  if (!room.code) return;
  // Placing an object: press, drag to shape or aim it, let go to put it down.
  if (rules.place || (editor.tool === 'object' && rules.draw && rules.objects)) { editor.objDrag = { a: w, b: w }; return; }
  if (!rules.draw) return;
  if (editor.tool === 'erase') { eraseHeld = true; eraseAt(w.x, w.y); return; }
  if (editor.tool === 'replace') { replacing = new Set(); replaceAt(w.x, w.y, replacing, false); return; }
  const p = snap(w);
  if (editor.tool === 'flag') { placeFlag(p); return; }
  if (!hasInk()) { toast('Out of ink'); return; }
  editor.stroke = { start: { x: p.x, y: p.y }, last: { x: p.x, y: p.y }, straight: editor.tool === 'line', ids: [] };
}

/** A waiting press that was dragged starts the tool, once a touch has waited long enough. */
function startDragged(): void {
  const p = press;
  if (!p?.dragged || !p.edit) return;
  const wait = p.touch ? p.t + TOUCH_WAIT_MS - performance.now() : 0;
  if (wait > 0) { if (!p.timer) p.timer = setTimeout(() => { if (press === p) { p.timer = null; startDragged(); } }, wait); return; }
  dropPress();
  beginPress(p.w);
}

function touchMid(): Vec & { d: number } {
  const [a, b] = [...touches.values()];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
}

function startPinch(): void {
  cancelStroke(); // take back the first finger's stroke
  dropPress(); // and whatever it hadn't started
  endDrags(); // an object being placed too
  const m = touchMid();
  pinch = { d0: m.d, zoom0: cam.zoom, world: toWorld(m.x, m.y) };
  // Riding: zoom, and the camera keeps following.
  if (!rideRunning()) cam.follow = false;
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
  const touch = e.pointerType === 'touch';
  if (touch) {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size >= 2) { if (touches.size === 2) startPinch(); return; }
    if (pinch) return;
  }
  dropPress();
  const w = toWorld(e.clientX, e.clientY), follow = cam.follow;
  // Holding an item while riding: a press uses it, aimed there. A mouse
  // while racing (no drawing) at once; otherwise only a tap, so strokes still
  // draw and a pinch or a pan doesn't spend it.
  const item = !!hands.held && riding() && e.button === 0 && !!room.code;
  if (item && !rules.draw && e.pointerType === 'mouse') { useHeldItem(w); return; }
  const noEdit = noEditNow(e);
  if (noEdit) editor.pointer.inside = false; // no tool preview under a finger while riding
  const pan = !noEdit && (editor.tool === 'pan' || e.button === 1 || e.button === 2);
  if (pan) {
    panning = { sx: e.clientX, sy: e.clientY, cx: cam.x, cy: cam.y };
    cam.follow = false;
  }
  const edit = !noEdit && !pan;
  // A touch waits to see if it's a tap, a drag or a pinch; so does a press that may be an item tap.
  if (item || (edit && touch)) press = { id: e.pointerId, x: e.clientX, y: e.clientY, w, t: performance.now(), touch, edit, item, follow, dragged: false, timer: null };
  else if (edit) beginPress(w);
}

function onPointerMove(e: PointerEvent): void {
  if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch) { movePinch(pinch); return; }
  if (press?.id === e.pointerId && !press.dragged && Math.hypot(e.clientX - press.x, e.clientY - press.y) >= TAP_PX) {
    press.dragged = true;
    startDragged();
  }
  if (noEditNow(e)) { editor.pointer.inside = false; return; }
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
  const p = press?.id === e.pointerId ? press : null;
  if (p) dropPress();
  if (p?.item && performance.now() - p.t < ITEM_TAP_MS && Math.hypot(e.clientX - p.x, e.clientY - p.y) < TAP_PX) {
    // A tap: no stroke from it, the camera keeps following, and the item goes.
    cancelStroke();
    endDrags();
    cam.follow = p.follow;
    useHeldItem(toWorld(e.clientX, e.clientY));
    return;
  }
  // Let go before it started: a tap, so the tool acts on it now (and finishes below).
  if (p?.edit) beginPress(p.w);
  const drag = editor.objDrag;
  endDrags();
  if (drag) placeObj(drag.a, toWorld(e.clientX, e.clientY));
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

/** The browser took the pointer away (a system gesture, a palm): nothing it was doing counts. */
function onPointerCancel(e: PointerEvent): void {
  if (touches.delete(e.pointerId) && pinch) {
    if (!touches.size) pinch = null;
    return;
  }
  if (press?.id === e.pointerId) dropPress();
  cancelStroke();
  endDrags();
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
  dropPress(); // a press still waiting acts by the old rules: drop it
  if (!rules.place && !(rules.draw && rules.objects)) editor.objDrag = null;
  if (rules.draw) return;
  eraseHeld = false;
  if (replacing) { replacing = null; flush(); }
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
  canvas.addEventListener('pointercancel', onPointerCancel);
  canvas.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') editor.pointer.inside = false; });
  canvas.addEventListener('wheel', onWheel, { passive: false });
}
