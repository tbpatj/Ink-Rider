// The select tool (free draw): pick objects and lines, then move, turn,
// re-set, retype or delete them. Pointer handling is in input/canvasInput.ts,
// the drawing in render/selection.ts, the panel in ui/selectPanel.ts.
//
// A tap selects what's under it (objects before lines); Shift adds or takes
// away. A drag that isn't on a handle draws a rectangle: lines that touch it
// and objects whose anchor is in it (Shift adds them). With exactly one
// object selected it shows handles, sized for the screen: move (and an X and
// a Y arrow to move along one axis), its end (a platform's trip, a wheel's
// rim, a launcher's aim), and for a tilting kind a knob.
//
// Every change goes through editObj: sanitized here the same way a receiver
// will (so both hold the same numbers), given the next revision, applied,
// and queued for the next flush (net/objEdits.ts).
import { coarsePointer } from '../dom';
import { game, rideRunning } from '../game/ride';
import { rules } from '../mode/rules';
import { queueObjEdit } from '../net/objEdits';
import { cam, toScreen, toWorld } from '../render/camera';
import { room } from '../state';
import { addObj, clampDrag, knobOf, OBJ_INFO, objs, objVersion, pendLen, ropeDir, wheelDir, type Obj } from '../track/objects';
import { prop, PROPS, propRad, sameProps, sanitizeProps, type ObjProps, type PropValue } from '../track/objProps';
import { closestOnSeg, near, segs, segVersion, type Seg } from '../track/track';
import { toast } from '../ui/toast';
import { r1, type Vec } from '../util/math';
import { editor, eraseIds, objBlocked, objDist2 } from './editor';

export const sel = {
  objs: new Set<string>(),
  segs: new Set<string>(),
  /** Bumped when what's selected changes (not when a selected thing changes). */
  version: 0,
  /** The rectangle being dragged, screen px; null when none. */
  rect: null as { x0: number; y0: number; x1: number; y1: number; add: boolean } | null,
  /** The handle being dragged. */
  drag: null as HandleDrag | null,
  /** The last change to what's selected came from someone else's erase (the panel then leaves the camera be). */
  remote: false,
};

export type Handle = 'move' | 'x' | 'y' | 'end' | 'knob';

interface HandleDrag {
  h: Handle;
  /** The object as it was when the drag began (put back if it's cancelled or ends somewhere it can't be). */
  was: Obj;
  /** Where the pointer was, in the world. */
  from: Vec;
  shift: boolean;
}

const changed = (remote = false): void => { sel.version++; sel.remote = remote; };

/** Nothing selected, and no box or handle still being dragged (it would select or move things out of sight). */
export function clearSelection(): void {
  cancelRect();
  cancelHandle();
  if (!sel.objs.size && !sel.segs.size) return;
  sel.objs.clear();
  sel.segs.clear();
  changed();
}

export const selCount = (): number => sel.objs.size + sel.segs.size;

let prunedAt = -1, prunedSegs = -1;

/** Drop what's gone (erased here or by someone else). Cheap when nothing changed. */
export function pruneSelection(): void {
  if (prunedAt === objVersion && prunedSegs === segVersion) return;
  prunedAt = objVersion; prunedSegs = segVersion;
  let gone = false;
  for (const id of sel.objs) if (!objs.has(id)) { sel.objs.delete(id); gone = true; }
  for (const id of sel.segs) if (!segs.has(id)) { sel.segs.delete(id); gone = true; }
  if (gone) changed(true);
}

export const selectedObjs = (): Obj[] => [...sel.objs].map((id) => objs.get(id)).filter((o): o is Obj => !!o);
export const selectedSegs = (): Seg[] => [...sel.segs].map((id) => segs.get(id)).filter((s): s is Seg => !!s);

/**
 * Do the selection's handles show and work? With the select tool, ride or no
 * ride: they sit at the object's anchor, which never moves. Not on a touch
 * screen while a ride is going, where touches can't edit (input/canvasInput.ts).
 */
export const handlesLive = (): boolean => editor.tool === 'select' && rules.select && !(coarsePointer() && rideRunning());

/**
 * Selected objects that move draw at rest while being edited, but not while a
 * ride is still in the world (riding or crashed): it meets them as they really move.
 */
export const heldStill = (o: Obj): boolean => sel.objs.has(o.id) && handlesLive() && !(rideRunning() && !game.ride!.lost && !game.finished);

/** The one object whose handles show: when it's all that's selected. */
export const handleObj = (): Obj | null => (sel.objs.size === 1 && !sel.segs.size ? objs.get([...sel.objs][0]) ?? null : null);

// ---- Picking

/** How near (screen px) a tap has to be to a line or an object. */
const PICK_PX = 10;

/** What's under (x, y): the nearest object within reach, else the nearest line. */
export function pickAt(w: Vec): { obj: string } | { seg: string } | null {
  const reach = PICK_PX / cam.zoom;
  let best: string | null = null, bd = (reach + 14) ** 2;
  for (const o of objs.values()) { const d = objDist2(o, w.x, w.y); if (d < bd) { bd = d; best = o.id; } }
  if (best) return { obj: best };
  let seg: string | null = null, sd = reach * reach;
  near(w.x, w.y, reach, (s) => {
    const [qx, qy] = closestOnSeg(w.x, w.y, s), d = (qx - w.x) ** 2 + (qy - w.y) ** 2;
    if (d < sd) { sd = d; seg = s.id; }
  });
  return seg ? { seg } : null;
}

/** A tap at w: select what's there (nothing there: clear). Shift adds it, or takes it away if it was selected. */
export function tapSelect(w: Vec, shift: boolean): void {
  const hit = pickAt(w);
  if (!shift) { sel.objs.clear(); sel.segs.clear(); }
  if (hit) {
    const set = 'obj' in hit ? sel.objs : sel.segs, id = 'obj' in hit ? hit.obj : hit.seg;
    if (shift && set.has(id)) set.delete(id); else set.add(id);
  }
  changed();
}

/** Start a rectangle at a screen point. */
export function beginRect(sx: number, sy: number, add: boolean): void {
  sel.rect = { x0: sx, y0: sy, x1: sx, y1: sy, add };
}

export function moveRect(sx: number, sy: number): void {
  if (sel.rect) { sel.rect.x1 = sx; sel.rect.y1 = sy; }
}

/** Does the screen segment p-q touch the box? */
function segTouchesBox(p: Vec, q: Vec, x0: number, y0: number, x1: number, y1: number): boolean {
  const inBox = (v: Vec): boolean => v.x >= x0 && v.x <= x1 && v.y >= y0 && v.y <= y1;
  if (inBox(p) || inBox(q)) return true;
  // Liang–Barsky: clip the segment against the box.
  let t0 = 0, t1 = 1;
  const dx = q.x - p.x, dy = q.y - p.y;
  for (const [pp, qq] of [[-dx, p.x - x0], [dx, x1 - p.x], [-dy, p.y - y0], [dy, y1 - p.y]]) {
    if (pp === 0) { if (qq < 0) return false; continue; }
    const r = qq / pp;
    if (pp < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return t0 <= t1;
}

/** Let go of the rectangle: what's in it is selected (added to the selection with Shift). */
export function endRect(): void {
  const r = sel.rect;
  sel.rect = null;
  if (!r) return;
  const x0 = Math.min(r.x0, r.x1), x1 = Math.max(r.x0, r.x1), y0 = Math.min(r.y0, r.y1), y1 = Math.max(r.y0, r.y1);
  if (!r.add) { sel.objs.clear(); sel.segs.clear(); }
  // The world round the box (it may be turned with the view): a circle through its corners.
  const c = toWorld((x0 + x1) / 2, (y0 + y1) / 2), rad = Math.hypot(x1 - x0, y1 - y0) / 2 / cam.zoom + 1;
  near(c.x, c.y, rad, (s) => {
    if (!sel.segs.has(s.id) && segTouchesBox(toScreen(s.x1, s.y1), toScreen(s.x2, s.y2), x0, y0, x1, y1)) sel.segs.add(s.id);
  });
  for (const o of objs.values()) {
    const p = toScreen(o.x1, o.y1);
    if (p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1) sel.objs.add(o.id);
  }
  changed();
}

export const cancelRect = (): void => { sel.rect = null; };

/** More than this many at once asks for a second press before they go. */
const BIG_DELETE = 20;
let deleteArmed = 0;

/** Erase everything selected, here and for everyone (a lot at once: press again to confirm). */
export function deleteSelection(): void {
  const n = selCount();
  if (!n) return;
  if (n > BIG_DELETE && performance.now() - deleteArmed > 3000) {
    deleteArmed = performance.now();
    toast(`Delete all ${n}? Press again to delete them`);
    return;
  }
  deleteArmed = 0;
  eraseIds(new Set([...sel.objs, ...sel.segs]));
  clearSelection();
  toast(n === 1 ? 'Deleted' : `Deleted ${n}`);
}

// ---- Editing

/** A setting as it works now: a wheel with no direction set shows the way it turns (as it was dragged out). */
export function propNow(o: Obj, key: string): PropValue | null {
  if (key === 'dir' && !o.p?.dir) return wheelDir(o) === 1 ? 'cw' : 'ccw';
  return prop<PropValue | null>(o, key);
}

/**
 * A wheel left to turn the way it was drawn would flip if an edit swung its
 * end past the hub: then the way it turned is written into its settings.
 * Any other edit leaves it unset.
 */
function pinDir(o: Obj, next: Obj, p: ObjProps | undefined): ObjProps | undefined {
  if ((o.kind !== 'ferris' && o.kind !== 'slot') || p?.dir) return p;
  const was = wheelDir({ ...o, p: undefined });
  return wheelDir({ ...next, p: undefined }) === was ? p : { ...p, dir: was === 1 ? 'cw' : 'ccw' };
}

export interface EditOpts {
  /** Refuse (with a toast) if it would end up too close to a flag: for panel edits, which have no "let go" to check at. */
  guard?: boolean;
  /** Exactly these settings, no direction pinned: putting an object back as it was. */
  exact?: boolean;
}

/**
 * Change an object, here and for everyone: new points and/or settings,
 * checked as a receiver will check them, as the next revision by us.
 * Returns the object as it now is.
 */
export function editObj(o: Obj, change: Partial<Pick<Obj, 'x1' | 'y1' | 'x2' | 'y2'>> & { p?: ObjProps }, opts: EditOpts = {}): Obj {
  const cur = objs.get(o.id) ?? o;
  const pts = clampDrag({
    id: cur.id, by: cur.by, kind: cur.kind,
    x1: r1(change.x1 ?? cur.x1), y1: r1(change.y1 ?? cur.y1), x2: r1(change.x2 ?? cur.x2), y2: r1(change.y2 ?? cur.y2),
  });
  const want = 'p' in change ? change.p : cur.p;
  const p = sanitizeProps(cur.kind, opts.exact ? want : pinDir(cur, pts, want));
  if (OBJ_INFO[cur.kind].hangs) {
    // b is where it rests: along its rope from a, whichever way the rope is turned.
    // Kept a hair inside the rope's limits, so rounding b can't take it past
    // them: a receiver's clampDrag then leaves it exactly as we have it.
    const { minDrag, maxDrag } = OBJ_INFO[cur.kind];
    const L = Math.min(maxDrag - 0.1, Math.max(minDrag + 0.1, Math.hypot(pts.x2 - pts.x1, pts.y2 - pts.y1))), d = ropeDir({ ...pts, p });
    pts.x2 = r1(pts.x1 + d.x * L); pts.y2 = r1(pts.y1 + d.y * L);
  }
  // Nothing changes: nothing to send (a field left as it was, a handle held still).
  if (pts.x1 === cur.x1 && pts.y1 === cur.y1 && pts.x2 === cur.x2 && pts.y2 === cur.y2 && sameProps(p, cur.p)) return cur;
  const n: Obj = { ...pts, ...(p ? { p } : {}), r: (cur.r ?? 0) + 1, w: room.me as string };
  const why = opts.guard ? objBlocked(n) : null;
  if (why) { toast(why); return cur; }
  addObj(n, false);
  queueObjEdit(n);
  return n;
}

/** Set one setting (null: back to its default). */
export function setProp(o: Obj, key: string, v: number | boolean | string | null): Obj {
  const cur = objs.get(o.id) ?? o, p: ObjProps = { ...cur.p };
  if (v === null) delete p[key]; else p[key] = v;
  return editObj(cur, { p }, { guard: true });
}

/** Its size, as the panel shows it: b's distance from a (a rope's length, a wheel's radius). */
export const sizeOf = (o: Obj): number => (OBJ_INFO[o.kind].hangs ? pendLen(o) : Math.hypot(o.x2 - o.x1, o.y2 - o.y1));

/** Resize: b moves along its spoke; a hanging one keeps where it rests (b) and its pivot (a) moves along the rope. */
export function setSize(o: Obj, v: number): Obj {
  const cur = objs.get(o.id) ?? o;
  if (OBJ_INFO[cur.kind].hangs) { const d = ropeDir(cur); return editObj(cur, { x1: cur.x2 - d.x * v, y1: cur.y2 - d.y * v, x2: cur.x2, y2: cur.y2 }, { guard: true }); }
  const dx = cur.x2 - cur.x1, dy = cur.y2 - cur.y1, l = Math.hypot(dx, dy);
  const ux = l > 1e-6 ? dx / l : 0, uy = l > 1e-6 ? dy / l : -1;
  return editObj(cur, { x2: cur.x1 + ux * v, y2: cur.y1 + uy * v }, { guard: true });
}

/** Size's bounds for a kind (its shortest and longest drag). */
export const sizeRange = (o: Obj): [number, number] => [OBJ_INFO[o.kind].minDrag, OBJ_INFO[o.kind].maxDrag];

// ---- Handles

/** Handle sizes on screen, px: a finger needs more. */
const handlePx = (): number => (coarsePointer() ? 22 : 10);
/** How far the axis arrows sit from the anchor, screen px; the knob this many times further. */
export const ARM_PX = 56;
const KNOB_ARM = 1.8;

/**
 * Where the knob points from a, beyond its angle setting: a slab's knob at its
 * left end (π), a gate's up its axis (−π/2), a rope's along it (π/2).
 */
const knobBase = (o: Obj): number => (knobOf(o) === 'tilt' ? Math.PI : OBJ_INFO[o.kind].hangs ? Math.PI / 2 : -Math.PI / 2);

/** Does this kind have an end handle (a second point that isn't a hanging rope's)? */
const hasEnd = (o: Obj): boolean => OBJ_INFO[o.kind].maxDrag > 0 && !OBJ_INFO[o.kind].hangs;

/** Where each of the object's handles is, in the world. */
export function handlesOf(o: Obj): Partial<Record<Handle, Vec>> {
  const arm = ARM_PX / cam.zoom, out: Partial<Record<Handle, Vec>> = { move: { x: o.x1, y: o.y1 }, x: { x: o.x1 + arm, y: o.y1 }, y: { x: o.x1, y: o.y1 - arm } };
  if (hasEnd(o)) out.end = { x: o.x2, y: o.y2 };
  const key = knobOf(o);
  if (key) {
    // Further out than the arrows, so it stays clear of them at any angle.
    const a = propRad(o, key) + knobBase(o);
    out.knob = { x: o.x1 + Math.cos(a) * arm * KNOB_ARM, y: o.y1 + Math.sin(a) * arm * KNOB_ARM };
  }
  return out;
}

/** The handle under w, if the one object with handles has one there (the end before the move, which it may sit on). */
export function handleAt(w: Vec): Handle | null {
  const o = handlesLive() ? handleObj() : null;
  if (!o) return null;
  const r = handlePx() / cam.zoom, hs = handlesOf(o);
  for (const h of ['knob', 'end', 'x', 'y', 'move'] as Handle[]) {
    const p = hs[h];
    if (p && (p.x - w.x) ** 2 + (p.y - w.y) ** 2 <= r * r) return h;
  }
  return null;
}

/** Start dragging a handle. */
export function beginHandle(h: Handle, w: Vec, shift: boolean): void {
  const o = handleObj();
  if (o) sel.drag = { h, was: o, from: w, shift };
}

const DEG = 180 / Math.PI;

/** Drag the handle to w. */
export function moveHandle(w: Vec, shift: boolean): void {
  const d = sel.drag, o = d && objs.get(d.was.id);
  if (!d || !o) return;
  d.shift = shift;
  const was = d.was, dx = w.x - d.from.x, dy = w.y - d.from.y;
  switch (d.h) {
    case 'move': editObj(o, { x1: was.x1 + dx, y1: was.y1 + dy, x2: was.x2 + dx, y2: was.y2 + dy }); break;
    case 'x': editObj(o, { x1: was.x1 + dx, x2: was.x2 + dx }); break;
    case 'y': editObj(o, { y1: was.y1 + dy, y2: was.y2 + dy }); break;
    case 'end': editObj(o, { x2: was.x2 + dx, y2: was.y2 + dy }); break;
    case 'knob': {
      // Its angle from the anchor, less where the knob sits at 0, snapped. A slab
      // looks the same turned half round, so its tilt folds into ±90: the knob works from either end.
      const key = knobOf(o);
      if (!key) break;
      const snap = shift ? 15 : 5, def = PROPS[o.kind].find((p) => p.key === key);
      let a = (Math.atan2(w.y - o.y1, w.x - o.x1) - knobBase(o)) * DEG;
      a = ((((a + 180) % 360) + 360) % 360) - 180;
      if (key === 'tilt') a = a > 90 ? a - 180 : a < -90 ? a + 180 : a;
      a = Math.max(def?.min ?? -180, Math.min(def?.max ?? 180, Math.round(a / snap) * snap));
      if (a !== prop(o, key)) setProp(o, key, a);
      break;
    }
  }
}

/** Let go of the handle: if the object can't be where it ended (too near a flag), it goes back. */
export function endHandle(): void {
  const d = sel.drag;
  sel.drag = null;
  const o = d && objs.get(d.was.id);
  if (!d || !o) return;
  const why = objBlocked(o);
  if (why) { toast(why); putBack(d, o); }
}

/**
 * The dragged object back as it was: its points, and its settings only if the
 * knob changed them (someone else may have changed another setting meanwhile).
 */
const putBack = (d: HandleDrag, o: Obj): void => {
  editObj(o, { x1: d.was.x1, y1: d.was.y1, x2: d.was.x2, y2: d.was.y2, ...(d.h === 'knob' ? { p: d.was.p } : {}) }, { exact: true });
};

/** A pinch or a lost pointer mid-drag: the object goes back where it was. */
export function cancelHandle(): void {
  const d = sel.drag;
  sel.drag = null;
  const o = d && objs.get(d.was.id);
  if (d && o && o !== d.was) putBack(d, o);
}
