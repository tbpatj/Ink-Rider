import { isLineType } from './lineTypes';
import type { Seg } from './track';

/**
 * A segment on the wire: [id, x1, y1, x2, y2, by, type?]. The type is left out
 * for plain track ('n').
 */
export type SegWire = [string, number, number, number, number, string] | [string, number, number, number, number, string, string];

/** Read a segment from the wire, or null if it is not a sane one. */
export function parseSeg(a: unknown, from: string): Seg | null {
  if (!Array.isArray(a) || a.length < 5 || typeof a[0] !== 'string' || a[0].length > 80) return null;
  for (let i = 1; i < 5; i++) if (!Number.isFinite(a[i]) || Math.abs(a[i]) > 1e6) return null;
  if ((a[3] - a[1]) ** 2 + (a[4] - a[2]) ** 2 > 5000 ** 2) return null;
  const by = typeof a[5] === 'string' && a[5].length <= 64 ? a[5] : from;
  const type = isLineType(a[6]) ? a[6] : 'n';
  return { id: a[0], by, x1: a[1], y1: a[2], x2: a[3], y2: a[4], type };
}

export const segWire = (s: Seg): SegWire =>
  s.type === 'n' ? [s.id, s.x1, s.y1, s.x2, s.y2, s.by] : [s.id, s.x1, s.y1, s.x2, s.y2, s.by, s.type];

/** Split segments into messages under the server's 16 KB limit. */
export function chunked(list: Iterable<Seg>): SegWire[][] {
  const out: SegWire[][] = [[]];
  let size = 0;
  for (const s of list) {
    const w = segWire(s), n = JSON.stringify(w).length + 1;
    if (size + n > 10000 && out[out.length - 1].length) {
      out.push([]);
      size = 0;
    }
    out[out.length - 1].push(w);
    size += n;
  }
  return out;
}
