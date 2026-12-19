// Flags on the track: one start, any number of checkpoints, one finish (or
// none). Everyone in the room shares them; any change sends the whole set,
// which is small. A flag's position is the foot of its pole.
import { START } from '../config';
import { r1, type Vec } from '../util/math';

export type FlagKind = 'start' | 'cp' | 'finish';

export interface Checkpoint extends Vec {
  id: string;
}

export const flags = {
  start: { x: START.x, y: START.y } as Vec,
  cps: [] as Checkpoint[],
  finish: null as Vec | null,
};

/** Most checkpoints a track may hold. */
export const MAX_CPS = 200;

/** Height of a flag's pole, for drawing and for riding through it. */
export const POLE = 40;

/** On the wire: {s:[x,y], c:[[id,x,y],...], f:[x,y] or null}. */
export type FlagsWire = {
  s: [number, number];
  c: [string, number, number][];
  f: [number, number] | null;
};

export const flagsWire = (): FlagsWire => ({
  s: [flags.start.x, flags.start.y],
  c: flags.cps.map((c) => [c.id, c.x, c.y]),
  f: flags.finish ? [flags.finish.x, flags.finish.y] : null,
});

/** The room message carrying every flag. */
export const flagsMsg = (): { k: 'flags' } & FlagsWire => ({ k: 'flags', ...flagsWire() });

const coord = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e6;
const point = (a: unknown): Vec | null =>
  Array.isArray(a) && coord(a[0]) && coord(a[1]) ? { x: r1(a[0]), y: r1(a[1]) } : null;

/** Take a set of flags from the wire or a map. False if it is not a sane one. */
export function applyFlags(d: unknown): boolean {
  if (!d || typeof d !== 'object') return false;
  const w = d as Partial<FlagsWire>;
  const start = point(w.s);
  if (!start || !Array.isArray(w.c) || w.c.length > MAX_CPS) return false;
  const cps: Checkpoint[] = [];
  for (const c of w.c) {
    const p = Array.isArray(c) && typeof c[0] === 'string' && c[0].length <= 80 ? point(c.slice(1)) : null;
    if (p) cps.push({ id: c[0], ...p });
  }
  flags.start = start;
  flags.cps = cps;
  flags.finish = w.f ? point(w.f) : null;
  return true;
}

export function resetFlags(): void {
  flags.start = { x: START.x, y: START.y };
  flags.cps = [];
  flags.finish = null;
}

/** Distance squared from p to a flag's pole standing at f. */
export function poleDist2(p: Vec, f: Vec): number {
  const y = Math.min(f.y, Math.max(f.y - POLE, p.y));
  return (p.x - f.x) ** 2 + (p.y - y) ** 2;
}
