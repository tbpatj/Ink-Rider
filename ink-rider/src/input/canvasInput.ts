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
// The select tool (editor/select.ts) waits like a touch, mouse or not: a tap
// selects, a drag draws a selection rectangle. A press on one of the
// selection's handles starts dragging it at once.
//
// While a ride is going on a touch screen, touches (and pens) never draw or
// place: the toolbar is hidden then, and a gesture under way when the ride
// starts is dropped (dropTouchEdits). A tap uses the item in our hands; a pinch
// zooms, and the camera keeps following.
import { canvas, coarsePointer } from '../dom';
import { cancelStroke, dropObjFirst, editor, eraseAt, hasInk, newSeg, placeFlag, releaseObj, replaceAt, snap } from '../editor/editor';
import { toast } from '../ui/toast';
import { hands } from '../game/pickups';
import { inCannonNow, queueJump, rideRunning, riding, useHeldItem } from '../game/ride';
import { onRulesChange, rules } from '../mode/rules';
import { flush } from '../net/sync';
import { cam, clampZoom, screenToWorldDelta, toScreen, toWorld, view } from '../render/camera';
import { beginHandle, beginRect, cancelHandle, cancelRect, endHandle, endRect, handleAt, moveHandle, moveRect, sel, tapSelect } from '../editor/select';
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
/** At most this many moves kept while a press waits, to replay once it starts. */
const MAX_PATH = 64;

let panning: { sx: number; sy: number; cx: number; cy: number } | null = null;
let eraseHeld = false;
/** Lines replaced in this drag, each once; null when not replacing. */
let replacing: Set<string> | null = null;
const touches = new Map<number, Vec>(); // pointerId -> screen position
let pinch: { d0: number; zoom0: number; world: Vec } | null = null; // while two fingers are (or were) down
/**
 * A one-finger edit was called off because another finger came down off the
 * canvas (on a panel or a button): nothing more from the canvas's fingers
 * until they are all up, as after a pinch.
 */
let voided = false;

/**
 * A press waiting to see what it is: a touch (a tap, a drag, or the first
 * finger of a pinch), or one that may be a tap to use the item in our hands.
 * `edit`: the tool acts on it (beginPress, at `w`) once it is a drag or let
 * go. `item`: a quick, still tap uses the item instead. `follow`: the camera's
 * follow before the press (a tap keeps it). `path`: where it moved while
 * waiting (world), replayed once it starts, so a fast drag loses nothing.
 */
let press: {
  id: number; x: number; y: number; w: Vec; t: number; touch: boolean; path: Vec[];
  edit: boolean; item: boolean; follow: boolean; dragged: boolean; timer: ReturnType<typeof setTimeout> | null;
  /** Shift was down when it went down (the select tool: add to the selection). */
  shift: boolean;
} | null = null;
/** On a Mac, Ctrl+click is a right click. */
const MAC = /Mac|iPhone|iPad/.test(navigator.platform);
/** Shift, as of the last pointer event (the select tool's knob snaps coarser with it). */
let shiftHeld = false;

/** May the select tool act now (free draw, in a room)? */
const selecting = (): boolean => editor.tool === 'select' && rules.select && rules.draw && !!room.code;
/** The pointer type of the one-pointer gesture under way (or last), for dropTouchEdits. */
let gestureType = '';

function dropPress(): void {
  if (press?.timer) clearTimeout(press.timer);
  press = null;
}

/** Touches and pens do nothing to the track while a ride is going on a touch screen (its toolbar is hidden). */
const noEditFor = (pointerType: string): boolean => pointerType !== 'mouse' && rideRunning() && coarsePointer();
const noEditNow = (e: PointerEvent): boolean => noEditFor(e.pointerType);

/**
 * End any drag on the track (lines retyped so far go out). The stroke is the
 * caller's. A selection rectangle or handle still going is dropped (the
 * handle's object goes back): a pointer let go ends them first (onPointerEnd).
 */
function endDrags(): void {
  cancelRect();
  cancelHandle();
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
function beginPress(w: Vec, shift = false): void {
  if (!room.code) return;
  if (editor.tool === 'select') { if (selecting()) { const p = toScreen(w.x, w.y); beginRect(p.x, p.y, shift); } return; }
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

/**
 * A ride started (ui/rideUi.ts): a touch gesture under way does nothing more.
 * A waiting press is dropped, a stroke taken back, an object not put down;
 * what an erase or replace already did stays.
 */
export function dropTouchEdits(): void {
  if (!noEditFor(gestureType)) return;
  if (press && !press.item) dropPress(); // a tap may still use the item in our hands
  else if (press) press.edit = false;
  cancelStroke();
  endDrags();
  editor.pointer.inside = false;
}

/** A waiting press that was dragged starts the tool, once a touch has waited long enough, and catches up with the path. */
function startDragged(): void {
  const p = press;
  if (!p?.dragged || !p.edit) return;
  const wait = p.touch ? p.t + TOUCH_WAIT_MS - performance.now() : 0;
  if (wait > 0) { if (!p.timer) p.timer = setTimeout(() => { if (press === p) { p.timer = null; startDragged(); } }, wait); return; }
  dropPress();
  beginPress(p.w, p.shift);
  for (const w of p.path) dragTo(w);
  pointAt(p.path[p.path.length - 1] ?? p.w); // the previews catch up too
}

/** Where the pointer is, for the tool previews and our shared cursor. Erase, replace and objects work where it is, the rest at the line end it snaps to. */
function pointAt(w: Vec): void {
  const pointer = editor.pointer, stroke = editor.stroke;
  const p = editor.tool === 'erase' || editor.tool === 'replace' || editor.tool === 'object' || editor.tool === 'select' ? { ...w, snapped: false } : snap(w, stroke?.straight ? stroke.start : null);
  pointer.inside = true;
  pointer.wx = p.x; pointer.wy = p.y; pointer.snap = p.snapped ? p : null; pointer.dirty = true;
}

/** The pointer moved to w with the tool going: shape the object, erase, replace or draw along. */
function dragTo(w: Vec): void {
  if (editor.objDrag) { editor.objDrag.b = w; return; }
  if (sel.drag) { moveHandle(w, shiftHeld); return; }
  if (sel.rect) { const p = toScreen(w.x, w.y); moveRect(p.x, p.y); return; }
  if (!rules.draw) return;
  if (eraseHeld) { eraseAt(w.x, w.y); return; }
  if (replacing) { replaceAt(w.x, w.y, replacing, true); return; }
  const stroke = editor.stroke;
  if (!stroke || stroke.straight) return;
  // Freehand: a new segment every ~14 px, like the old version.
  if ((w.x - stroke.last.x) ** 2 + (w.y - stroke.last.y) ** 2 >= FREEHAND_STEP2) {
    newSeg(stroke.last, w);
    stroke.last = { x: w.x, y: w.y };
  }
}

/** A one-finger edit under way on the canvas: waiting, drawing, erasing, placing, or a selection box or handle. */
const editing = (): boolean =>
  !!press?.edit || !!editor.stroke || !!editor.objDrag || eraseHeld || !!replacing || !!sel.rect || !!sel.drag;

/**
 * Call off the edit under way: the stroke and the object being placed are
 * taken back, a waiting press does nothing (a tap may still use the item in
 * our hands), and a two-tap object's first point is dropped (this may have
 * been its second tap). An erase or replace already done stays.
 */
function callOff(): void {
  if (!editing() && !editor.objFirst) return;
  cancelStroke();
  if (press?.item) press.edit = false; else dropPress();
  endDrags();
  dropObjFirst();
}

/** Fingers that came down within this of each other are one gesture (a pinch that started half on a panel). */
const TOGETHER_MS = 250;
/** When each finger on the screen came down (touch identifiers) and whether off the canvas, rebuilt from every touchstart's full list. */
const fingerAt = new Map<number, { t: number; off: boolean }>();

/** Did a finger come down off the canvas just now (a browser may tell us before or after the canvas's own pointerdown)? */
const offCanvasSoon = (t: number): boolean => [...fingerAt.values()].some((f) => f.off && Math.abs(t - f.t) < TOGETHER_MS);

/** Forget every finger (one may have lifted unheard: the app went to the background). */
function resetTouches(): void {
  touches.clear();
  fingerAt.clear();
  pinch = null;
  voided = false;
}

/**
 * Every finger on the screen, wherever it landed: a second one that came down
 * on a panel or a button (which the canvas never hears of, so it can't be a
 * pinch) calls off a one-finger edit, so it isn't drawn or put down; so does a
 * canvas finger that came down with one there. A finger that was already
 * resting off the canvas (a thumb holding the tablet) doesn't.
 */
function onTouchStart(e: TouchEvent): void {
  const now = e.timeStamp, live = new Set<number>();
  for (const t of e.touches) live.add(t.identifier);
  for (const id of fingerAt.keys()) if (!live.has(id)) fingerAt.delete(id);
  for (const t of e.changedTouches) fingerAt.set(t.identifier, { t: now, off: t.target !== canvas });
  if (e.touches.length < 2 || pinch || !touches.size) return;
  const offCanvas = [...e.changedTouches].some((t) => t.target !== canvas);
  // Riding: a finger coming down on a button or the item chip makes it two fingers, not a tap that uses the item.
  if (!editing()) { if (press?.item && offCanvas) dropPress(); return; }
  const withOther = [...e.touches].some((t) => now - (fingerAt.get(t.identifier)?.t ?? -Infinity) < TOGETHER_MS && ![...e.changedTouches].some((c) => c.identifier === t.identifier));
  if (!offCanvas && !withOther) return;
  const item = !!press?.item;
  callOff();
  // An item tap still to come is left to finish (a thumb may be on a button); anything else waits for every finger up.
  if (!item) voided = true;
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
  if (cam.follow) return; // following the ride: zoom only, or the camera would be pulled two ways
  const d = screenToWorldDelta(m.x - view.w / 2, m.y - view.h / 2); // keep the pinched spot under the fingers
  cam.x = p.world.x - d.x;
  cam.y = p.world.y - d.y;
}

function onPointerDown(e: PointerEvent): void {
  canvas.setPointerCapture(e.pointerId);
  closeMenus();
  const touch = e.pointerType === 'touch';
  if (touch) {
    if (e.isPrimary) resetTouches(); // no other finger is down: any we still hold lifted unheard
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size >= 2) { if (touches.size === 2) { voided = false; startPinch(); } return; }
    if (pinch || voided) return;
    // Down together with a finger on a panel or a button: two fingers, not a tap or a stroke.
    if (offCanvasSoon(e.timeStamp)) { voided = true; return; }
  }
  dropPress();
  gestureType = e.pointerType;
  const w = toWorld(e.clientX, e.clientY), follow = cam.follow;
  // Holding an item while riding: a press uses it, aimed there. A mouse
  // while racing (no drawing) at once; otherwise only a tap, so strokes still
  // draw and a pinch or a pan doesn't spend it.
  // In a cannon: a click fires it at once; a touch fires on a tap (not the first finger of a pinch).
  const cannon = inCannonNow() && e.button === 0 && !(MAC && e.ctrlKey);
  if (cannon && e.pointerType === 'mouse') { queueJump(); return; }
  const item = cannon || (!!hands.held && riding() && e.button === 0 && !(MAC && e.ctrlKey) && !!room.code);
  if (item && !rules.draw && e.pointerType === 'mouse') { useHeldItem(w); return; }
  const noEdit = noEditNow(e);
  if (noEdit) editor.pointer.inside = false; // no tool preview under a finger while riding
  // A Mac's Ctrl+click is a right click: it pans too, never draws or places.
  const ctrlClick = MAC && e.pointerType === 'mouse' && e.button === 0 && e.ctrlKey;
  const pan = !noEdit && (editor.tool === 'pan' || e.button === 1 || e.button === 2 || ctrlClick);
  if (pan) {
    panning = { sx: e.clientX, sy: e.clientY, cx: cam.x, cy: cam.y };
    cam.follow = false;
  }
  const edit = !noEdit && !pan;
  shiftHeld = e.shiftKey;
  if (edit && editor.tool === 'select') {
    if (!selecting()) return;
    // On a handle of the selection: drag it now.
    const h = handleAt(w);
    if (h) { beginHandle(h, w, e.shiftKey); return; }
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, w, t: performance.now(), touch, path: [], edit, item, follow, dragged: false, timer: null, shift: e.shiftKey };
    return;
  }
  // A touch waits to see if it's a tap, a drag or a pinch; so does a press that may be an item tap.
  if (item || (edit && touch)) press = { id: e.pointerId, x: e.clientX, y: e.clientY, w, t: performance.now(), touch, path: [], edit, item, follow, dragged: false, timer: null, shift: false };
  else if (edit) beginPress(w);
}

function onPointerMove(e: PointerEvent): void {
  shiftHeld = e.shiftKey;
  if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  // A right button pressed during a left-button drag (a chord): what the left one was doing is called off.
  if (e.pointerType === 'mouse' && e.button === 2 && (e.buttons & 1)) { callOff(); dropPress(); return; } // an item tap too
  if (pinch) { movePinch(pinch); return; }
  if (voided && touches.has(e.pointerId)) return;
  const w = toWorld(e.clientX, e.clientY);
  if (press?.id === e.pointerId && press.edit) {
    // Waiting: remember the way (replayed when it starts), start once it's a drag.
    if (press.path.length < MAX_PATH) press.path.push(w);
    if (!press.dragged && Math.hypot(e.clientX - press.x, e.clientY - press.y) >= TAP_PX) { press.dragged = true; startDragged(); }
    if (press?.id === e.pointerId) { pointAt(w); return; } // still waiting: nothing to the track yet, but the previews follow
  }
  if (noEditNow(e)) { editor.pointer.inside = false; return; }
  if (panning) {
    editor.pointer.inside = true;
    const d = screenToWorldDelta(e.clientX - panning.sx, e.clientY - panning.sy);
    cam.x = panning.cx - d.x;
    cam.y = panning.cy - d.y;
    return;
  }
  pointAt(w);
  dragTo(w);
}

function onPointerEnd(e: PointerEvent): void {
  if (touches.delete(e.pointerId) && (pinch || voided)) {
    if (!touches.size) { pinch = null; voided = false; }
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
    if (inCannonNow()) queueJump(); // a tap fires the cannon we're in
    else useHeldItem(toWorld(e.clientX, e.clientY));
    return;
  }
  if (p?.edit && editor.tool === 'select') {
    // The select tool: a tap selects; a drag let go before it started is a rectangle to here.
    if (!p.dragged) { if (selecting()) tapSelect(p.w, p.shift); endDrags(); return; }
    beginPress(p.w, p.shift);
    moveRect(e.clientX, e.clientY);
  }
  // Let go before it started: a tap, so the tool acts on it now (and finishes below).
  else if (p?.edit) beginPress(p.w);
  if (sel.rect) { moveRect(e.clientX, e.clientY); endRect(); }
  if (sel.drag) endHandle();
  const drag = editor.objDrag;
  endDrags();
  if (drag) releaseObj(drag.a, toWorld(e.clientX, e.clientY));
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
  if (touches.delete(e.pointerId) && (pinch || voided)) {
    if (!touches.size) { pinch = null; voided = false; }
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
  // A press still waiting would act by the old rules: drop it (a tap may still use the item in our hands).
  if (press?.item) press.edit = false;
  else dropPress();
  if (!rules.place && !(rules.draw && rules.objects)) { editor.objDrag = null; dropObjFirst(); }
  if (!rules.select || !rules.draw) { cancelRect(); cancelHandle(); }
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
  document.addEventListener('touchstart', onTouchStart, { capture: true, passive: true });
  // iOS may skip pointerup and pointercancel when the app goes to the background.
  addEventListener('blur', resetTouches);
  addEventListener('pagehide', resetTouches);
  document.addEventListener('visibilitychange', () => { if (document.hidden) resetTouches(); });
}
