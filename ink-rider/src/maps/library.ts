// Map files: the race and versus maps live in the game's resources, not in the
// page, so new ones show up without a new build:
//
//   files/resources/ink-rider/maps/races/<name>.json   a race map
//   files/resources/ink-rider/maps/races/<name>.png    its picture in the menu
//   files/resources/ink-rider/maps/versus/<name>.json  a versus map (needs a start and a finish flag)
//   files/resources/ink-rider/maps/versus/<name>.png
//
// The menu lists the folder and shows a tile for every .json, loading only its
// .png. A map's id is its file name without .json, so a player who never saw
// the listing can still fetch it. Every player fetches and parses the map
// themselves; its lines never go over the room. dev/thumbs.mjs draws the pictures.
import { MAP_OWNER } from '../config';
import { editor } from '../editor/editor';
import { listResources, loadResource, resourceText } from '../net/resources';
import { applyFlags, resetFlags } from '../track/flags';
import { importMap, type ImportedMap } from '../track/mapFormat';
import { addObj } from '../track/objects';
import { addSeg, clearSegs } from '../track/track';

export type MapKind = 'races' | 'versus';

export interface MapFile {
  /** The file name without .json. */
  id: string;
  name: string;
  /** Path of the .png, if there is one. */
  thumb: string | null;
}

/** The option for "the track in the room now": nothing to fetch. */
export const CUSTOM_MAP = 'custom';

/** A file name the site allows (no dots first, no spaces), without its .json; short enough for the menu's hover id. */
const ID = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,63}$/;
export const isMapId = (v: unknown): v is string => typeof v === 'string' && ID.test(v) && v !== CUSTOM_MAP;

const folder = (kind: MapKind): string => `maps/${kind}`;
const jsonPath = (kind: MapKind, id: string): string => `${folder(kind)}/${id}.json`;

/** "temple-of-the-ink-serpent" → "Temple of the Ink Serpent". */
export function prettyName(id: string): string {
  const small = new Set(['a', 'an', 'and', 'at', 'by', 'in', 'of', 'on', 'or', 'the', 'to']);
  const words = id.replace(/[_-]+/g, ' ').trim();
  if (!words) return id; // a name of only '-' and '_'
  return words.split(/\s+/)
    .map((w, i) => (i > 0 && small.has(w.toLowerCase()) ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1)))
    .join(' ');
}

// ---- Listings ---------------------------------------------------------------

export interface Listing {
  state: 'idle' | 'loading' | 'ok' | 'failed';
  maps: MapFile[];
  error: string;
}

/** Ids a file can't take: the built-in maps' (maps/index.ts). */
const reserved: Record<MapKind, string[]> = { races: [], versus: ['platforms'] };

const listings: Record<MapKind, Listing> = {
  races: { state: 'idle', maps: [], error: '' },
  versus: { state: 'idle', maps: [], error: '' },
};

/** The menu redraws when a listing, a picture or a map arrives. */
export const libraryEvents = { changed: (): void => {} };

export const listing = (kind: MapKind): Listing => listings[kind];

/** List a kind's folder (again: the menu calls this each time it opens the map picker). */
export function refreshListing(kind: MapKind): void {
  const l = listings[kind];
  if (l.state === 'loading') return;
  l.state = 'loading';
  libraryEvents.changed();
  listResources(folder(kind)).then(
    ({ files }) => {
      const names = new Set(files.map((f) => f.name));
      l.maps = files
        .filter((f) => f.name.endsWith('.json') && isMapId(f.name.slice(0, -5)) && !reserved[kind].includes(f.name.slice(0, -5)))
        .map((f) => {
          const id = f.name.slice(0, -5), png = `${id}.png`;
          return { id, name: prettyName(id), thumb: names.has(png) ? `${folder(kind)}/${png}` : null };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
      l.state = 'ok';
      l.error = '';
      libraryEvents.changed();
    },
    (err: Error) => {
      l.state = 'failed';
      l.error = err.message;
      libraryEvents.changed();
    },
  );
}

// ---- Pictures -----------------------------------------------------------------

/** Object URLs of the pictures, by path: null while waiting or when it failed. */
const thumbs = new Map<string, string | null>();
const queue: string[] = [];
let thumbsBusy = 0;
/** The host page answers 'busy' past 16 requests at once: stay well under. */
const THUMBS_AT_ONCE = 4;

/** A picture arrived: the menu puts it in its <img> without redrawing. */
export const thumbEvents = { loaded: (_path: string, _url: string): void => {} };

function pumpThumbs(): void {
  while (thumbsBusy < THUMBS_AT_ONCE && queue.length) {
    const path = queue.shift()!;
    thumbsBusy++;
    loadResource(path).then(
      ({ body, contentType }) => {
        const url = URL.createObjectURL(new Blob([body], { type: contentType || 'image/png' }));
        thumbs.set(path, url);
        thumbEvents.loaded(path, url);
      },
      (err: Error) => {
        // Busy: ask again shortly. Anything else stays a placeholder until the next listing.
        if (err.message === 'busy') setTimeout(() => { queue.push(path); pumpThumbs(); }, 500);
        // Anything else: a placeholder, tried again a while later (not on every redraw).
        else setTimeout(() => thumbs.delete(path), 30_000);
      },
    ).finally(() => { thumbsBusy--; pumpThumbs(); });
  }
}

/** The picture's URL once loaded, queueing its load the first time it is asked for. */
export function thumbUrl(path: string): string | null {
  if (!thumbs.has(path)) {
    thumbs.set(path, null);
    queue.push(path);
    pumpThumbs();
  }
  return thumbs.get(path) ?? null;
}

// ---- The maps themselves ------------------------------------------------------

/** How many parsed maps to keep. */
const KEEP_MAPS = 2;
const cache = new Map<string, Promise<ImportedMap>>();
/** What we know of a map's fetch, for the menu: absent = not asked for. */
const settled = new Map<string, { map: ImportedMap } | { error: string }>();

const key = (kind: MapKind, id: string): string => `${kind}/${id}`;

/** Fetch and parse a map (once; later calls share it). Rejects with a message for the player. */
export function fetchMap(kind: MapKind, id: string): Promise<ImportedMap> {
  const k = key(kind, id);
  let p = cache.get(k);
  if (!p) {
    p = resourceText(jsonPath(kind, id)).then(
      (text) => importMap(text, MAP_OWNER),
      (err: Error) => { throw new Error(`Couldn't load ${prettyName(id)} (${err.message})`); },
    );
    cache.set(k, p);
    settled.delete(k);
    // Maps are megabytes: keep the newest few, parsed (the one on the track is held there anyway).
    for (const old of [...cache.keys()].slice(0, -KEEP_MAPS)) { cache.delete(old); settled.delete(old); }
    p.then(
      (map) => { if (cache.get(k) === p) settled.set(k, { map }); libraryEvents.changed(); },
      (err: Error) => {
        // A failure can be retried next time.
        if (cache.get(k) !== p) return;
        cache.delete(k);
        settled.set(k, { error: err.message });
        libraryEvents.changed();
      },
    );
  }
  return p;
}

/** Start fetching a map before it's needed (the host is looking at it). */
export function prefetchMap(kind: MapKind, id: string): void {
  // Not a built-in map's id: those are in the page.
  if (isMapId(id) && !reserved[kind].includes(id)) fetchMap(kind, id).catch(() => {});
}

/** The map if it has arrived, its error if it failed, or null while loading (or never asked). */
export function mapStatus(kind: MapKind, id: string): { map: ImportedMap } | { error: string } | null {
  return settled.get(key(kind, id)) ?? null;
}

/**
 * Put a map's lines on the track, here only (everyone does the same).
 * `clear`: replace the whole track first (and the objects). `flags`: take the
 * map's flags too (a late joiner gets them from the host instead).
 */
export function putMapOnTrack(map: ImportedMap, opts: { clear: boolean; flags: boolean }): void {
  if (opts.clear) {
    clearSegs();
    editor.pending = [];
    editor.stroke = null;
  }
  for (const s of map.segs) addSeg(s);
  for (const o of map.objs) addObj(o); // a mine that went off this match stays gone (addObj skips it)
  if (opts.flags && !applyFlags(map.flags)) resetFlags();
}

/** Does a map's flags (unchecked, from its file) have a start and a finish? */
export function hasStartAndFinish(f: unknown): boolean {
  const w = f as { s?: unknown; f?: unknown } | null;
  const pt = (a: unknown): boolean => Array.isArray(a) && Number.isFinite(a[0]) && Number.isFinite(a[1]);
  return !!w && typeof w === 'object' && pt(w.s) && pt(w.f);
}
