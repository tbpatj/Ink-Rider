// Built-in maps for versus: a few lines, a start and a finish, always there
// (more versus maps come from the game's resources, src/maps/library.ts).
// Every client builds the map from here, so it never goes over the wire; its
// lines have fixed ids (map:0, map:1, ...) and are drawn by 'map', which nobody
// can erase in versus. Versus reads the start and finish from the flags, and
// you are out of the round a little below the lowest line, as with any map.
import { MAP_OWNER, START } from '../config';
import type { ImportedMap } from '../track/mapFormat';
import type { Seg } from '../track/track';
import type { Vec } from '../util/math';

export interface BuiltinMap {
  id: string;
  name: string;
  blurb: string;
  /** [x1, y1, x2, y2] */
  lines: [number, number, number, number][];
  start: Vec;
  finish: Vec;
}

/** Who "drew" a map's lines. */
export { MAP_OWNER } from '../config';

const S = START;

export const MAPS: BuiltinMap[] = [
  {
    id: 'platforms',
    name: 'Platforms',
    blurb: 'A start platform and a finish far to the right, with two islands between. The track grows every round.',
    lines: [
      // Start platform, with a wall behind you and a little drop off the end.
      [S.x - 180, S.y - 90, S.x - 180, S.y],
      [S.x - 180, S.y, S.x + 200, S.y],
      [S.x + 200, S.y, S.x + 260, S.y + 18],
      // Two islands on the way, to aim for (or ignore).
      [S.x + 1500, S.y + 110, S.x + 1700, S.y + 110],
      [S.x + 2900, S.y + 40, S.x + 3100, S.y + 40],
      // Finish platform, far out and lower, with a wall at the far end.
      [S.x + 4300, S.y + 160, S.x + 4700, S.y + 160],
      [S.x + 4700, S.y + 160, S.x + 4700, S.y + 70],
    ],
    start: { x: S.x, y: S.y },
    finish: { x: S.x + 4500, y: S.y + 160 },
  },
];

export const builtinById = (id: unknown): BuiltinMap | null => MAPS.find((m) => m.id === id) ?? null;

export const mapSegs = (m: BuiltinMap): Seg[] =>
  m.lines.map(([x1, y1, x2, y2], i) => ({ id: `${MAP_OWNER}:${i}`, by: MAP_OWNER, x1, y1, x2, y2, type: 'n' }));

/** As if it came from a file, for putMapOnTrack. */
export const builtinAsMap = (m: BuiltinMap): ImportedMap =>
  ({ segs: mapSegs(m), objs: [], flags: { s: [m.start.x, m.start.y], c: [], f: [m.finish.x, m.finish.y] } });
