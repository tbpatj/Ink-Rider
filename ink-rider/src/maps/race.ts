// Race maps: big hand-made tracks, fetched when needed rather than built into
// the page (each is megabytes of lines). Every player fetches and parses the
// map themselves, so its lines never go over the room. Add a map by adding an
// entry here, its JSON next to the game, and a thumbnail (dev/raceThumbs.mjs).
//
// Where the files come from: the game runs in a sandboxed iframe (an opaque
// origin), so each fetch is cross-origin. The site lets anyone fetch files
// next to the game (/files/games/ink-rider/maps/...); the resources folder
// is tried after that. `pnpm dev` answers /maps/ from the resources folder.
import { MAP_OWNER } from '../config';
import { editor } from '../editor/editor';
import { applyFlags, resetFlags } from '../track/flags';
import { importMap, type ImportedMap } from '../track/mapFormat';
import { addSeg, clearSegs } from '../track/track';
import fourSeasons from './thumbs/four-seasons.png';
import island from './thumbs/around-the-island.png';
import temple from './thumbs/temple-of-the-ink-serpent.png';

export interface RaceMap {
  id: string;
  name: string;
  blurb: string;
  /** The map's file name, in the places in MAP_BASES. */
  file: string;
  /** Picture for the menu (a data URL in the build). */
  thumb: string;
}

export const RACE_MAPS: RaceMap[] = [
  { id: 'four-seasons', name: 'Four Seasons', blurb: 'A lap around the year: spring meadows, summer heat, autumn woods and a winter ski jump.', file: 'four-seasons.json', thumb: fourSeasons },
  { id: 'around-the-island', name: 'Around the Island', blurb: 'Over the island, through the temple and the volcano, then back under the sea.', file: 'around-the-island.json', thumb: island },
  { id: 'temple-of-the-ink-serpent', name: 'Temple of the Ink Serpent', blurb: 'The long one: jungle, swamp, ziggurat and the serpent\'s coils, up to the sky.', file: 'temple-of-the-ink-serpent.json', thumb: temple },
];

/** The race option for "the track the host loaded": nothing to fetch. */
export const CUSTOM_MAP = 'custom';

export const raceMapById = (id: unknown): RaceMap | null => RACE_MAPS.find((m) => m.id === id) ?? null;

/** Tried in order. Relative URLs resolve against the game's page. */
const MAP_BASES = ['maps/', 'https://tj.luebke.app/files/resources/ink-rider/maps/'];

const cache = new Map<string, Promise<ImportedMap>>();

/** Fetch and parse a race map (once; later calls share the result). Rejects with a message for the player. */
export function fetchRaceMap(m: RaceMap): Promise<ImportedMap> {
  let p = cache.get(m.id);
  if (!p) {
    p = (async () => {
      let lastErr = '';
      for (const base of MAP_BASES) {
        try {
          const res = await fetch(new URL(m.file, new URL(base, location.href)));
          if (!res.ok) { lastErr = `HTTP ${res.status}`; continue; }
          return importMap(await res.text(), MAP_OWNER);
        } catch (err) {
          lastErr = (err as Error).message;
        }
      }
      throw new Error(`Couldn't load ${m.name} (${lastErr || 'no response'})`);
    })();
    // A failure can be retried next time.
    p.catch(() => cache.delete(m.id));
    cache.set(m.id, p);
  }
  return p;
}

/** Start fetching a map before it's needed (the host is looking at it), so the race loads at once. */
export function prefetchRaceMap(id: string): void {
  const m = raceMapById(id);
  if (m) fetchRaceMap(m).catch(() => {});
}

/** Replace the whole track with a map, here only (everyone does the same). */
export function applyRaceMap(map: ImportedMap): void {
  clearSegs(); // and the objects
  editor.pending = [];
  editor.stroke = null;
  for (const s of map.segs) addSeg(s);
  if (!applyFlags(map.flags)) resetFlags();
}
