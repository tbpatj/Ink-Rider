// Maps import and export in the old .wsgame format:
// {chunks: {0: {id: {id, from: {x, y}, to: {x, y}, type?}}}}, with a "type" on
// lines that are not plain track.
import { MAX_SEGS } from '../config';
import type { Seg } from './track';
import { parseSeg } from './wire';

interface MapLine {
  id: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
  type?: string;
}

export function exportMap(list: Iterable<Seg>): string {
  const lines: Record<string, MapLine> = {};
  for (const s of list) {
    lines[s.id] = { id: s.id, from: { x: s.x1, y: s.y1 }, to: { x: s.x2, y: s.y2 } };
    if (s.type !== 'n') lines[s.id].type = s.type;
  }
  return JSON.stringify({ chunks: { 0: lines } });
}

/** Parse a map's text into segments drawn by `me`. Throws with a message for the player. */
export function importMap(text: string, me: string): Seg[] {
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
  return out;
}
