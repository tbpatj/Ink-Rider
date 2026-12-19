// Drawing and erasing the track. Tool buttons are in ui/toolbar.ts, pointer
// handling in input/canvasInput.ts.
import { MAX_SEGS } from '../config';
import { INK_EPS, rules } from '../mode/rules';
import { gameMsg } from '../net/socket';
import { cam } from '../render/camera';
import { room } from '../state';
import { flags, flagsMsg, MAX_CPS, poleDist2, type FlagKind } from '../track/flags';
import type { LineTypeId } from '../track/lineTypes';
import { addSeg, clearSegs, closestOnSeg, near, removeSeg, segs, type Seg } from '../track/track';
import { toast } from '../ui/toast';
import { r1, type Vec } from '../util/math';

export type Tool = 'pan' | 'draw' | 'line' | 'erase' | 'flag';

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
  snapOn: true,
  axisOn: false,
  stroke: null as Stroke | null,
  /** Where the pointer is in the world (snapped), for the preview and our shared cursor. */
  pointer: { wx: 0, wy: 0, snap: null as SnapResult | null, dirty: false, inside: false },
  /** Segments drawn but not yet sent. */
  pending: [] as Seg[],
};

/**
 * Snap to the nearest line end within 20 screen px, or (Axis) line up with
 * the start of the line being drawn.
 */
export function snap(w: Vec, from?: Vec | null): SnapResult {
  if (!editor.snapOn) return { x: w.x, y: w.y, snapped: false };
  const reach = 20 / cam.zoom;
  let best: Vec | null = null, bd = reach * reach;
  near(w.x, w.y, reach, (s) => {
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

/**
 * Add one of our own segments from a to b, to be sent with the next flush.
 * With an ink limit it is cut short to the ink left (none left: nothing added).
 */
export function newSeg(a: Vec, b: Vec): void {
  if (segs.size >= MAX_SEGS) { toast('The track is full'); return; }
  if (!hasInk()) return;
  b = inkClip(a, b);
  const s: Seg = { id: `${room.me}:${(++room.seq).toString(36)}`, by: room.me as string, x1: r1(a.x), y1: r1(a.y), x2: r1(b.x), y2: r1(b.y), type: rules.lineTypes ? editor.lineType : 'n' };
  addSeg(s);
  editor.pending.push(s);
  if (editor.stroke) editor.stroke.ids.push(s.id);
  spendInk(segLen(s));
}

/** Remove segments by id, here and for everyone. */
function eraseIds(gone: Set<string>): void {
  for (const id of gone) removeSeg(id);
  editor.pending = editor.pending.filter((s) => !gone.has(s.id));
  if (gone.size) gameMsg({ k: 'erase', ids: [...gone] });
}

/**
 * Erase every line within 8 screen px of (x, y), and any checkpoint or finish
 * flag there. With an ink limit only your own lines can go (never the map's),
 * each costs its length, and one longer than the ink left stays.
 */
export function eraseAt(x: number, y: number): void {
  const reach = 8 / cam.zoom, gone = new Set<string>(), ink = rules.ink;
  let short = false;
  near(x, y, reach, (s) => {
    if (gone.has(s.id)) return;
    const [qx, qy] = closestOnSeg(x, y, s);
    if ((qx - x) ** 2 + (qy - y) ** 2 >= reach * reach) return;
    if (ink) {
      if (s.by !== room.me) return;
      const l = segLen(s);
      if (l > ink.left) { short = true; return; }
      spendInk(l);
    }
    gone.add(s.id);
  });
  if (gone.size) eraseIds(gone);
  if (short) toast('Not enough ink left to erase that');
  if (!rules.flags) return;
  const p = { x, y }, hit = (f: { x: number; y: number }): boolean => poleDist2(p, f) < reach * reach;
  const cps = flags.cps.filter((c) => !hit(c));
  if (cps.length === flags.cps.length && !(flags.finish && hit(flags.finish))) return;
  flags.cps = cps;
  if (flags.finish && hit(flags.finish)) flags.finish = null;
  gameMsg(flagsMsg());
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
  editor.pending = [];
  gameMsg({ k: 'wipe' });
}

/** Remove every line we drew, here and for everyone. */
export function clearMine(): void {
  let n = 0;
  for (const [id, s] of segs) if (s.by === room.me) { removeSeg(id); n++; }
  editor.pending = [];
  if (n) gameMsg({ k: 'clear' });
}
