// Objects moved or re-set with the select tool, on the wire:
//
//   oedit {o: [[id, by, kind, x1, y1, x2, y2, p | 0, r, w], ...]}
//
// Anyone may edit anyone's object in free draw (as anyone may erase it); the
// author stays who put it down. Each edit is a new revision r by its editor
// w, and every copy of an object (an edit, the host's snapshot for a joiner,
// a map load) replaces ours only if its (r, w) is greater (mergeObj). So two
// people editing the same object at once end with the same one, and a
// snapshot read before an edit can't undo it.
//
// An edit can arrive before the object (a joiner's snapshot is still on its
// way): it waits here, the newest one per object, for a few seconds, and is
// applied if the object turns up older. One that raced an erase just expires.
// The edits we sent lately go again if the server says it dropped messages.
import { rules } from '../mode/rules';
import { room } from '../state';
import { mergeObj, objClears, objs, objWire, parseObj, type Obj } from '../track/objects';
import { gameMsg } from './socket';

/** How long an edit for an object we don't have waits for it, and how long ours are kept to resend, ms. */
const PARK_MS = 6000;
const RESEND_MS = 4000;
/** Edits per message. */
const PER_MSG = 40;

/** Our edits not sent yet, by object id (the latest wins). */
const queued = new Map<string, Obj>();
/** Ours sent lately, to resend: id -> [copy, when]. */
const recent = new Map<string, [Obj, number]>();
/** Others' edits for objects we don't have yet: id -> [copy, when, objClears then]. */
const parked = new Map<string, [Obj, number, number]>();

/** Our edit of an object, already applied here: it goes out with the next flush. */
export function queueObjEdit(o: Obj): void {
  queued.set(o.id, o);
}

function send(list: Obj[]): void {
  for (let i = 0; i < list.length; i += PER_MSG) gameMsg({ k: 'oedit', o: list.slice(i, i + PER_MSG).map(objWire) });
}

/** Send what's queued (net/sync.ts flush, every 80 ms). */
export function flushObjEdits(): void {
  const now = performance.now();
  for (const [id, [, at]] of recent) if (now - at > RESEND_MS) recent.delete(id);
  if (!queued.size || !room.code) return;
  // Only what's still here, as it is now (a later local change, or a newer one from someone else, wins).
  const list = [...queued.keys()].map((id) => objs.get(id)).filter((o): o is Obj => !!o);
  queued.clear();
  for (const o of list) recent.set(o.id, [o, now]);
  send(list);
}

/** The server dropped some of our messages: our recent edits go again (a repeat changes nothing). */
export function resendObjEdits(): void {
  const list = [...recent.values()].map(([o]) => o).filter((o) => objs.get(o.id) === o);
  if (list.length) send(list);
}

/** An edit from someone else: applied if it's newer than ours, parked if we don't have the object yet. */
export function onObjEditMsg(from: string, d: Record<string, unknown>): void {
  if (!Array.isArray(d.o) || !rules.select) return;
  const now = performance.now();
  for (const a of d.o.slice(0, PER_MSG)) {
    const o = parseObj(a, null);
    if (!o || o.w !== from || !o.r) continue; // an edit names its sender as the reviser
    const had = objs.get(o.id);
    if (!had) {
      const p = parked.get(o.id);
      if (parked.size < 500 && (!p || p[0].r! < o.r || (p[0].r === o.r && p[0].w! < o.w!))) parked.set(o.id, [o, now, objClears]);
      continue;
    }
    if (had.kind === o.kind) mergeObj(o);
  }
}

/** A copy of an object just landed (obj, objs, load): an edit waiting for it may now apply. */
export function applyParked(id: string): void {
  const p = parked.get(id);
  if (!p) return;
  parked.delete(id);
  const o = objs.get(id);
  if (o && o.kind === p[0].kind && p[2] === objClears && performance.now() - p[1] < PARK_MS) mergeObj(p[0]);
}

/** Every second or so: edits that waited too long, or whose track was wiped since, are dropped. */
export function pruneParked(): void {
  const now = performance.now();
  for (const [id, p] of parked) if (now - p[1] > PARK_MS || p[2] !== objClears) parked.delete(id);
}
