// Maps import and export in the old .wsgame format:
// {chunks: {0: {id: {id, from: {x, y}, to: {x, y}, type?}}}}, with a "type" on
// lines that are not plain track, plus "flags" in the room's wire format and
// "objs": [[id, kind, x1, y1, x2, y2, settings?], ...] (old maps have
// neither; settings only when the object has any, track/objProps.ts). The
// track's settings ride in flags.o, e.g. "flags": {..., "o": {"respawn": 20}}
// (seconds until a taken pickup is back; null for never). docs/map-format.md
// describes the whole file.
import { MAX_SEGS } from '../config';
import { flagsWire } from './flags';
import { MAX_MAP_OBJS, parseObj, type Obj } from './objects';
import type { Seg } from './track';
import { parseSeg } from './wire';

interface MapLine {
  id: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
  type?: string;
}

export function exportMap(list: Iterable<Seg>, objects: Iterable<Obj> = []): string {
  const lines: Record<string, MapLine> = {};
  for (const s of list) {
    lines[s.id] = { id: s.id, from: { x: s.x1, y: s.y1 }, to: { x: s.x2, y: s.y2 } };
    if (s.type !== 'n') lines[s.id].type = s.type;
  }
  const objs = [...objects].map((o) => (o.p ? [o.id, o.kind, o.x1, o.y1, o.x2, o.y2, o.p] : [o.id, o.kind, o.x1, o.y1, o.x2, o.y2]));
  return JSON.stringify({ chunks: { 0: lines }, flags: flagsWire(), ...(objs.length ? { objs } : {}) });
}

/** The tag an earlier load put on an id (freshObjIds): `<player>.<n>~`. */
const LOAD_TAG = /^[\w-]+\.[0-9a-z]+~/;

/**
 * New ids for a map's objects, the same for everyone it's loaded for: `tag~id`
 * (an earlier load's tag taken off first). An edit still on its way for an
 * object of the track before (same id, if the same map is loaded again) then
 * finds nothing to change, instead of landing on the new one. Every id comes
 * out different: one that would be too long or already taken is `tag#n`.
 */
export function freshObjIds(list: Obj[], tag: string): void {
  const used = new Set<string>();
  list.forEach((o, i) => {
    let id = `${tag}~${o.id.replace(LOAD_TAG, '')}`;
    if (id.length > 80 || used.has(id)) id = `${tag}#${i}`;
    used.add(id);
    o.id = id;
  });
}

export interface ImportedMap {
  segs: Seg[];
  /** Objects, by `me` like the lines. */
  objs: Obj[];
  /** Unchecked: applyFlags() checks it. */
  flags?: unknown;
}

/** Parse a map's text into segments drawn by `me`. Throws with a message for the player. */
export function importMap(text: string, me: string): ImportedMap {
  const data = JSON.parse(text);
  if (!data || typeof data.chunks !== 'object') throw new Error('Not a map: expected {"chunks": {...}}');
  const out: Seg[] = [];
  for (const chunk of Object.values<Record<string, Partial<MapLine> | null>>(data.chunks)) {
    for (const [key, l] of Object.entries(chunk || {})) {
      const id = String(l?.id ?? key).slice(0, 80);
      const s = parseSeg([id, l?.from?.x, l?.from?.y, l?.to?.x, l?.to?.y, me, l?.type], me);
      if (s) out.push(s);
    }
  }
  if (!out.length) throw new Error('That map has no lines.');
  if (out.length > MAX_SEGS) throw new Error(`That map has too many lines (${out.length}).`);
  const objs: Obj[] = [];
  for (const a of Array.isArray(data.objs) ? data.objs : []) {
    // [id, kind, x1, y1, x2, y2, settings?]: anything after the settings is ignored.
    const o = Array.isArray(a) ? parseObj([String(a[0]).slice(0, 80), me, ...a.slice(1, a[6] && typeof a[6] === 'object' ? 7 : 6)], me) : null;
    if (o) objs.push(o);
  }
  if (objs.length > MAX_MAP_OBJS) throw new Error(`That map has too many objects (${objs.length}).`);
  return { segs: out, objs, flags: data.flags };
}
