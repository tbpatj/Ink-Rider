// Drawing and erasing the track. Tool buttons are in ui/toolbar.ts, pointer
// handling in input/canvasInput.ts.
import { MAP_OWNER, MAX_SEGS } from '../config';
import { INK_EPS, rules } from '../mode/rules';
import { gameMsg } from '../net/socket';
import { cam } from '../render/camera';
import { room } from '../state';
import { flags, flagsMsg, MAX_CPS, poleDist2, type FlagKind } from '../track/flags';
import { LINE_TYPES, type LineTypeId } from '../track/lineTypes';
import { objOn } from '../track/content';
import { addObj, clampDrag, dragLen, OBJ_INFO, objClears, objs, objWire, removeObj, type Obj, type ObjKind } from '../track/objects';
import { addSeg, clearSegs, closestOnSeg, near, noteMapType, removeSeg, segs, type Seg } from '../track/track';
import { toast } from '../ui/toast';
import { r1, type Vec } from '../util/math';

export type Tool = 'pan' | 'draw' | 'line' | 'erase' | 'replace' | 'flag' | 'object' | 'select';

/** A line being drawn: freehand, or straight from `start` to the pointer. */
export interface Stroke {
  start: Vec;
  last: Vec;
  straight: boolean;
  /** Segments it has added so far. */
  ids: string[];
}

export interface SnapResult extends Vec {
  snapped: boolean;
}

export const editor = {
  tool: 'draw' as Tool,
  lineType: 'n' as LineTypeId,
  /** What the flag tool puts down. */
  flagKind: 'cp' as FlagKind,
  /** What the object tool puts down (rules.place overrides it). */
  objKind: 'spike' as ObjKind,
  /** The object being placed: pressed at a, the pointer at b. */
  objDrag: null as { a: Vec; b: Vec } | null,
  /** A two-tap object's first point, put down, waiting for its second tap (a teleporter's exit). */
  /** A two-tap object's first tap, and objClears then (the objects cleared since, a new map or round: forgotten). */
  objFirst: null as (Vec & { clears: number }) | null,
  snapOn: true,
  axisOn: false,
  stroke: null as Stroke | null,
  /** Where the pointer is in the world (snapped), for the preview and our shared cursor. */
  pointer: { wx: 0, wy: 0, snap: null as SnapResult | null, dirty: false, inside: false },
  /** Segments drawn but not yet sent. */
  pending: [] as Seg[],
  /** Segments given a new type but not yet sent: id -> type. */
  retyped: new Map<string, LineTypeId>(),
};

/** The type new and replaced lines get now. */
export const lineTypeNow = (): LineTypeId => rules.forceType ?? (rules.lineTypes ? editor.lineType : 'n');

/**
 * A line no tool touches or snaps to: the map's own scenery in versus
 * (rules.fixedMapScenery). No versus item draws scenery, so a map line of
 * that type is always one the map came with.
 */
export const fixedLine = (s: Seg): boolean => rules.fixedMapScenery && s.by === MAP_OWNER && s.type === 's';

/**
 * Snap to the nearest line end within 20 screen px (never a fixed line's), or (Axis) line up with
 * the start of the line being drawn.
 */
export function snap(w: Vec, from?: Vec | null): SnapResult {
  if (!editor.snapOn) return { x: w.x, y: w.y, snapped: false };
  const reach = 20 / cam.zoom;
  let best: Vec | null = null, bd = reach * reach;
  near(w.x, w.y, reach, (s) => {
    if (fixedLine(s)) return;
    for (const [x, y] of [[s.x1, s.y1], [s.x2, s.y2]]) {
      const d = (x - w.x) ** 2 + (y - w.y) ** 2;
      if (d < bd) { bd = d; best = { x, y }; }
    }
  });
  if (!best && editor.axisOn && from) {
    if (Math.abs(w.x - from.x) < reach) best = { x: from.x, y: w.y };
    else if (Math.abs(w.y - from.y) < reach) best = { x: w.x, y: from.y };
  }
  const b = best as Vec | null;
  return b ? { x: b.x, y: b.y, snapped: true } : { x: w.x, y: w.y, snapped: false };
}

/** Length of a segment, for ink. Plain Euclidean: squared lengths would not add up along a stroke. */
export const segLen = (s: { x1: number; y1: number; x2: number; y2: number }): number => Math.hypot(s.x2 - s.x1, s.y2 - s.y1);

/** Spend ink, and say when it has run out. */
function spendInk(n: number): void {
  const ink = rules.ink;
  if (!ink) return;
  const was = ink.left;
  ink.left = Math.max(0, ink.left - n);
  if (was >= INK_EPS && ink.left < INK_EPS) rules.onInkOut?.();
}

/** Is there ink to draw with (always, without an ink limit)? */
export const hasInk = (): boolean => !rules.ink || rules.ink.left >= INK_EPS;

/**
 * Where a line from a towards b has to stop with the ink left: b itself
 * without an ink limit.
 */
export function inkClip(a: Vec, b: Vec): Vec {
  const ink = rules.ink, l = Math.hypot(b.x - a.x, b.y - a.y);
  if (!ink || l <= ink.left) return b;
  const k = ink.left / l;
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

/** A keep-clear zone: round the start or the finish. */
export interface ClearZone extends Vec { r: number }

/** How far inside the zone's edge a map line's open end has to stay, so it can be drawn from. */
const OPEN_END_GAP = 20;
/** The smallest a zone gets. */
const MIN_CLEAR = 40;

/** Does a map line end at (x, y) with no other map line going on from it? Fixed lines (versus scenery) don't count. */
function openMapEnd(x: number, y: number): boolean {
  const ends = new Set<Seg>(); // near() may visit a line more than once
  near(x, y, 1, (s) => {
    if (s.by === MAP_OWNER && !fixedLine(s) && ((Math.abs(s.x1 - x) < 0.5 && Math.abs(s.y1 - y) < 0.5) || (Math.abs(s.x2 - x) < 0.5 && Math.abs(s.y2 - y) < 0.5))) ends.add(s);
  });
  return ends.size <= 1;
}

/**
 * The zones rules.keepClear keeps free of new lines and objects: round the
 * start and the finish, each shrunk to stay short of the nearest open end of
 * a map line, so a short start ledge or finish island can still be drawn onto.
 */
export function clearSpots(): ClearZone[] {
  const R = rules.keepClear;
  if (!R) return [];
  return [flags.start, ...(flags.finish ? [flags.finish] : [])].map((f) => {
    let r = R;
    near(f.x, f.y, R, (s) => {
      if (s.by !== MAP_OWNER || fixedLine(s)) return; // nothing can be drawn onto a fixed line's end
      for (const [x, y] of [[s.x1, s.y1], [s.x2, s.y2]]) {
        const d = Math.hypot(x - f.x, y - f.y);
        if (d < R && d - OPEN_END_GAP < r && openMapEnd(x, y)) r = Math.max(MIN_CLEAR, d - OPEN_END_GAP);
      }
    });
    return { x: f.x, y: f.y, r };
  });
}

/**
 * The pieces of the line from a to b that lie outside every keep-clear zone,
 * in order (none if it is all inside one). The line itself without zones.
 */
export function clearClip(a: Vec, b: Vec): [Vec, Vec][] {
  const spots = clearSpots();
  if (!spots.length) return [[a, b]];
  const dx = b.x - a.x, dy = b.y - a.y, A = dx * dx + dy * dy;
  // Where along the line (0..1) it is inside each zone.
  const inside: [number, number][] = [];
  for (const f of spots) {
    const fx = a.x - f.x, fy = a.y - f.y, C = fx * fx + fy * fy - f.r * f.r;
    if (A < 1e-9) { if (C < 0) return []; continue; }
    const B = fx * dx + fy * dy, disc = B * B - A * C;
    if (disc <= 0) continue;
    const q = Math.sqrt(disc), t0 = (-B - q) / A, t1 = (-B + q) / A;
    if (t1 > 0 && t0 < 1) inside.push([Math.max(0, t0), Math.min(1, t1)]);
  }
  if (!inside.length) return [[a, b]];
  inside.sort((p, q) => p[0] - q[0]);
  const at = (t: number): Vec => ({ x: a.x + dx * t, y: a.y + dy * t });
  const out: [Vec, Vec][] = [];
  let from = 0;
  for (const [t0, t1] of inside) {
    if (t0 > from + 1e-6) out.push([at(from), at(t0)]);
    from = Math.max(from, t1);
  }
  if (from < 1 - 1e-6) out.push([at(from), b]);
  return out;
}

let clearToastAt = 0;

/** Say (now and then, not every segment) that lines can't go here. */
function clearToast(): void {
  const now = performance.now();
  if (now - clearToastAt < 2500) return;
  clearToastAt = now;
  toast('No drawing near the start or the finish');
}

/**
 * Add one of our own segments from a to b, to be sent with the next flush.
 * With an ink limit it is cut short to the ink left (none left: nothing added);
 * a keep-clear zone cuts it too.
 */
export function newSeg(a: Vec, b: Vec): void {
  const pieces = clearClip(a, b);
  if (pieces.length !== 1 || pieces[0][0] !== a || pieces[0][1] !== b) clearToast();
  for (const [p, q] of pieces) if ((q.x - p.x) ** 2 + (q.y - p.y) ** 2 >= 1) addOwnSeg(p, q);
}

/** newSeg for one piece outside the keep-clear zones. */
function addOwnSeg(a: Vec, b: Vec): void {
  if (segs.size >= MAX_SEGS) { toast('The track is full'); return; }
  if (!hasInk()) return;
  b = inkClip(a, b);
  const s: Seg = { id: `${room.me}:${(++room.seq).toString(36)}`, by: room.me as string, x1: r1(a.x), y1: r1(a.y), x2: r1(b.x), y2: r1(b.y), type: lineTypeNow() };
  addSeg(s);
  editor.pending.push(s);
  if (editor.stroke) editor.stroke.ids.push(s.id);
  spendInk(segLen(s));
}

/** Getting rid of a special line (erasing it, or replacing it with plain track) takes this many times its length in ink. */
const SPECIAL_UNDO_COST = 2;

/** A special line: any type but track and scenery. */
const isSpecial = (s: Seg): boolean => s.type !== 'n' && s.type !== 's';

/** Ink to erase a line: its length, more for a special one. */
const eraseCost = (s: Seg): number => segLen(s) * (isSpecial(s) ? SPECIAL_UNDO_COST : 1);

/** Ink to replace a line with type t: its length, more to turn a special one back into plain track. */
const replaceCost = (s: Seg, t: LineTypeId): number => segLen(s) * (t === 'n' && isSpecial(s) ? SPECIAL_UNDO_COST : 1);

/** Is there ink enough to replace this line with type t (always, without an ink limit)? */
export const canReplace = (s: Seg, t: LineTypeId): boolean => !rules.ink || replaceCost(s, t) <= rules.ink.left;

/** Remove segments (and objects) by id, here and for everyone. */
export function eraseIds(gone: Set<string>): void {
  for (const id of gone) { removeSeg(id); removeObj(id); }
  editor.pending = editor.pending.filter((s) => !gone.has(s.id));
  if (gone.size) gameMsg({ k: 'erase', ids: [...gone] });
}

/**
 * Can this line be erased? Anyone's can, whoever drew it; with an ink limit
 * (versus) the map's lines stay (they can still be retyped).
 */
export const erasable = (s: Seg): boolean => !rules.ink || s.by !== MAP_OWNER;

/**
 * Erase every line within 8 screen px of (x, y), and any checkpoint or finish
 * flag there, and objects. With an ink limit any player's line can go (never
 * the map's: erasable()), each costs eraseCost (a special line double its
 * length), and one that costs more than the ink left stays; an object costs
 * the whole ink bar and needs it untouched.
 */
export function eraseAt(x: number, y: number): void {
  const reach = 8 / cam.zoom, gone = new Set<string>(), ink = rules.ink;
  let short: Seg | null = null;
  // With an ink limit an object (anyone's) costs a whole, untouched ink bar:
  // the nearest one goes, all the ink with it, and nothing else this time.
  if (ink) {
    let best: Obj | null = null, bd = (reach + 14) ** 2;
    for (const o of objs.values()) { const d = objDist2(o, x, y); if (d < bd) { bd = d; best = o; } }
    if (best && ink.left < ink.max - INK_EPS) toast('Erasing an object takes a full ink bar'); // lines here still go
    else if (best) {
      spendInk(ink.max);
      eraseIds(new Set([best.id]));
      toast(`${OBJ_INFO[best.kind].name} erased: that took all your ink`);
      return;
    }
  }
  near(x, y, reach, (s) => {
    if (gone.has(s.id)) return;
    const [qx, qy] = closestOnSeg(x, y, s);
    if ((qx - x) ** 2 + (qy - y) ** 2 >= reach * reach || !erasable(s)) return;
    if (ink) {
      const l = eraseCost(s);
      if (l > ink.left) { short = s; return; }
      spendInk(l);
    }
    gone.add(s.id);
  });
  // Objects too, freely without an ink limit.
  if (!ink) for (const o of objs.values()) if (objDist2(o, x, y) < (reach + 14) ** 2) gone.add(o.id);
  if (gone.size) eraseIds(gone);
  if (short) toast(eraseCost(short) > segLen(short) ? 'Not enough ink left: erasing special lines takes double ink' : 'Not enough ink left to erase that');
  if (!rules.flags) return;
  const p = { x, y }, hit = (f: { x: number; y: number }): boolean => poleDist2(p, f) < reach * reach;
  const cps = flags.cps.filter((c) => !hit(c));
  if (cps.length === flags.cps.length && !(flags.finish && hit(flags.finish))) return;
  flags.cps = cps;
  if (flags.finish && hit(flags.finish)) flags.finish = null;
  gameMsg(flagsMsg());
}

/** How near the pointer a line has to be to replace it, in screen px. */
export const REPLACE_REACH = 10;

/** Does a map line run into a keep-clear zone (round the start or the finish)? */
const mapLineInZone = (s: Seg, spots: ClearZone[]): boolean =>
  s.by === MAP_OWNER && spots.some((f) => { const [qx, qy] = closestOnSeg(f.x, f.y, s); return (qx - f.x) ** 2 + (qy - f.y) ** 2 < f.r * f.r; });

/**
 * Would replacing this line change it? Any line can be retyped, the map's too
 * (it can't be erased), except a map line in a keep-clear zone (`spots`, from
 * clearSpots()): the run-up and the finish stay as the map made them. Nor a
 * fixed line (the map's scenery in versus).
 */
export const replaceable = (s: Seg, t: LineTypeId, spots: ClearZone[]): boolean =>
  s.type !== t && !fixedLine(s) && !mapLineInZone(s, spots);

let zoneToastAt = 0, sameToastAt = 0;
/** The drag (its `done` set) the "already that type" toast last showed for: once a drag. */
let sameToastFor: Set<string> | null = null;

/**
 * Replace: turn lines near (x, y) into the current type, keeping their shape,
 * id and author. `all` takes every line in reach (dragging), otherwise only
 * the nearest (a tap). Lines in `done` were already handled this drag. With
 * an ink limit each costs replaceCost (its length; double to turn a special
 * line into plain track), and one that costs more than the ink left stays. Map lines can be retyped (not erased),
 * but not in the keep-clear zones round the start and the finish.
 */
export function replaceAt(x: number, y: number, done: Set<string>, all: boolean): void {
  const reach = REPLACE_REACH / cam.zoom, t = lineTypeNow(), spots = clearSpots();
  const hits: [Seg, number][] = [];
  let zoned = false, same = false;
  near(x, y, reach, (s) => {
    if (done.has(s.id) || hits.some(([h]) => h === s)) return;
    const [qx, qy] = closestOnSeg(x, y, s), d = (qx - x) ** 2 + (qy - y) ** 2;
    if (d >= reach * reach) return;
    if (replaceable(s, t, spots)) hits.push([s, d]);
    else if (s.type === t) same = true;
    else if (!fixedLine(s) && mapLineInZone(s, spots)) zoned = true;
  });
  const now = performance.now();
  if (zoned && !hits.length) {
    if (now - zoneToastAt > 2500) { zoneToastAt = now; toast("The map's lines near the start and the finish stay as they are"); }
  } else if (same && !hits.length && !done.size && sameToastFor !== done && now - sameToastAt > 2500) {
    // Nothing to change: say so, rather than seem not to work (versus without a line item replaces with plain track).
    sameToastAt = now;
    sameToastFor = done;
    const what = t === 'n' ? 'plain track' : LINE_TYPES[t].name.toLowerCase();
    toast(rules.lineTypes || rules.forceType ? `That's ${what} already` : `That's ${what} already: a line item lets you replace it with something else`);
  }
  if (!all && hits.length > 1) hits.sort((a, b) => a[1] - b[1]).length = 1;
  retypeSegs(hits.map(([s]) => s), t, done);
}

/**
 * Give lines type t, keeping their shape, id and author, here and (with the
 * next flush) for everyone: the replace tool's and the select tool's. With an
 * ink limit each costs replaceCost, and one that costs more than the ink left
 * stays. Each line changed goes into `done`. Returns how many changed.
 */
export function retypeSegs(list: Iterable<Seg>, t: LineTypeId, done = new Set<string>()): number {
  const ink = rules.ink;
  let short: Seg | null = null, n = 0;
  for (const s of list) {
    if (s.type === t) continue;
    if (ink) {
      const l = replaceCost(s, t);
      if (l > ink.left) { short = s; continue; }
      spendInk(l);
    }
    done.add(s.id);
    n++;
    const ns: Seg = { ...s, type: t };
    addSeg(ns);
    if (ink && s.by === MAP_OWNER) noteMapType(s.id, t); // versus (the only ink limit): for late joiners
    const i = editor.pending.indexOf(s);
    if (i >= 0) editor.pending[i] = ns; // not sent yet: it goes with its new type
    else editor.retyped.set(s.id, t);
  }
  if (short) toast(replaceCost(short, t) > segLen(short) ? 'Not enough ink left: turning special lines into track takes double ink' : 'Not enough ink left to replace that');
  return n;
}

/** Squared distance from (x, y) to an object: along its strip, trip, rope or bar, inside its wheel, or to its spot. */
export const objDist2 = (o: Obj, x: number, y: number): number => OBJ_INFO[o.kind].dist2(o, x, y);

/** The object kind to put down now. */
export const objKindNow = (): ObjKind => rules.place ?? editor.objKind;

/** No object this close to the start, a checkpoint or the finish. */
const FLAG_CLEAR = 110;

/**
 * The object a press at a, dragged to b, makes: a tap (no real drag) gets
 * the kind's default shape. A hanging one rests at the press, and the drag
 * lifts its pivot (never below the tap's rope, so starting to drag doesn't jump).
 */
export function objFrom(a: Vec, b: Vec, exact = false): Obj {
  const kind = objKindNow(), info = OBJ_INFO[kind], by = room.me as string;
  const d = Math.hypot(b.x - a.x, b.y - a.y), tap = !exact && d < 12 / cam.zoom;
  if (info.hangs) {
    const x = r1(a.x), y = r1(a.y), L = dragLen(kind, Math.max(Math.hypot(info.tap.x, info.tap.y), tap ? 0 : d));
    // Through clampDrag like a receiver's parseObj, so both end up with the same numbers.
    return clampDrag({ id: '', by, kind, x1: x, y1: r1(y - L), x2: x, y2: y });
  }
  const e = tap ? { x: a.x + info.tap.x, y: a.y + info.tap.y } : b;
  return clampDrag({ id: '', by, kind, x1: r1(a.x), y1: r1(a.y), x2: r1(e.x), y2: r1(e.y) });
}

/** Why an object can't go here, or null. */
export function objBlocked(o: Obj): string | null {
  if (!objOn(o.kind)) return `${OBJ_INFO[o.kind].name} is switched off for this match`;
  // Where it reaches: its two points, and whatever its kind says its parts sweep (a swing, a raised bar, a wheel's rim).
  const reach: Vec[] = [{ x: o.x2, y: o.y2 }, ...OBJ_INFO[o.kind].reach(o)];
  const near = (f: Vec): boolean => objDist2(o, f.x, f.y) < FLAG_CLEAR ** 2 || reach.some((p) => (p.x - f.x) ** 2 + (p.y - f.y) ** 2 < FLAG_CLEAR ** 2);
  if ([flags.start, ...flags.cps, ...(flags.finish ? [flags.finish] : [])].some(near)) return 'Too close to a flag';
  // The keep-clear zones reach further than that.
  if (clearSpots().some((f) => objDist2(o, f.x, f.y) < f.r * f.r || reach.some((p) => (p.x - f.x) ** 2 + (p.y - f.y) ** 2 < f.r * f.r))) return 'Too close to the start or the finish';
  return null;
}

/** A two-tap object's first tap, waiting (null if none, or the kind to place now isn't two-tap). */
export const objFirstNow = (): Vec | null => {
  const f = editor.objFirst;
  return f && f.clears === objClears && OBJ_INFO[objKindNow()].place === 'twoTap' ? f : null;
};

/** Forget a two-tap object's first tap (Esc, another tool or kind). */
export const dropObjFirst = (): void => { editor.objFirst = null; };

/**
 * A press at a let go at b, placing an object. Most kinds go down at once.
 * A two-tap kind (a teleporter): a drag puts down both ends at once; a tap
 * is its first point, and the next press's release is its second, wherever
 * that is (the view can move in between).
 */
export function releaseObj(a: Vec, b: Vec): boolean {
  if (OBJ_INFO[objKindNow()].place !== 'twoTap') return placeObj(a, b);
  const first = objFirstNow();
  if (first) { editor.objFirst = null; return placeObj(first, b, true); }
  if (Math.hypot(b.x - a.x, b.y - a.y) >= 12 / cam.zoom) return placeObj(a, b, true);
  editor.objFirst = { x: a.x, y: a.y, clears: objClears };
  toast(`Now tap where it comes out (Esc to start again)`);
  return false;
}

/** Put down an object pressed at a and dragged to b (`exact`: b as it is, even close to a), here and for everyone. */
export function placeObj(a: Vec, b: Vec, exact = false): boolean {
  const o = objFrom(a, b, exact), why = objBlocked(o);
  if (why) { toast(why); return false; }
  o.id = `${room.me}:${(++room.seq).toString(36)}`;
  if (!addObj(o)) { toast('That is as many objects as the track can hold'); return false; }
  gameMsg({ k: 'obj', o: [objWire(o)] });
  rules.onPlace?.(o);
  return true;
}

/** Put down a flag of the chosen kind at p: the start and finish move, checkpoints add up. */
export function placeFlag(p: Vec): void {
  if (!rules.flags) return;
  const at = { x: r1(p.x), y: r1(p.y) };
  if (editor.flagKind === 'start') flags.start = at;
  else if (editor.flagKind === 'finish') flags.finish = at;
  else if (flags.cps.length >= MAX_CPS) { toast('That is the most checkpoints a track can have'); return; }
  else flags.cps.push({ id: `${room.me}:${(++room.seq).toString(36)}`, ...at });
  gameMsg(flagsMsg());
}

/** Take back the stroke in progress (a second finger turned it into a pinch). */
export function cancelStroke(): void {
  if (!editor.stroke) return;
  // Ink spent on it comes back.
  if (rules.ink) for (const id of editor.stroke.ids) { const s = segs.get(id); if (s) rules.ink.left = Math.min(rules.ink.max, rules.ink.left + segLen(s)); }
  eraseIds(new Set(editor.stroke.ids));
  editor.stroke = null;
}

/** The host only: remove every line, here and for everyone. */
export function clearAll(): void {
  if (room.host !== room.me) return;
  clearSegs();
  flags.opts = {}; // a blank canvas: the last map's settings go with it
  editor.pending = [];
  gameMsg({ k: 'wipe' });
}

/** Remove every line we drew, here and for everyone. */
export function clearMine(): void {
  let n = 0;
  for (const [id, s] of segs) if (s.by === room.me) { removeSeg(id); n++; }
  for (const [id, o] of objs) if (o.by === room.me) { removeObj(id); n++; }
  editor.pending = [];
  if (n) gameMsg({ k: 'clear' });
}
