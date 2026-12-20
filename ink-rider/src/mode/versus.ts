// Versus: rounds of "draw with a little ink, then race to the finish".
//
// Every client keeps the match state; the host decides when a phase ends and
// sends the next one as a `vs` message, applying it to itself the same way
// (the server does not echo our own messages). If the host leaves, the next
// host already has the same state and its timer takes over.
//
//   draw     everyone in the round draws (and erases their own lines) with a
//            length budget; ends on the timer or when all are ready
//   race     3 s to "go", then everyone rides at once; crash = a short wait,
//            then back where the wheels were last on plain track; out of
//            bounds = out; ends when everyone is done or on the time limit
//   results  points for the round, then the next round's draw
//   final    standings after the last round
//
// The map: a built-in one (maps/index.ts), a file from the game's resources
// (maps/versus, src/maps/library.ts), or the custom one, the track the room
// has. Any map works that has a start and a finish flag: versus reads both from
// the flags, and you are out a little below the lowest line. Built-in and file
// maps are put down by every player, never sent (a late joiner fetches it too);
// a custom map's lines turn into map lines that nobody's ink can touch.
import { game, spawn } from '../game/ride';
import { hands, setHeld } from '../game/pickups';
import { ITEM_IDS, ITEMS, type ItemId } from '../track/pickups';
import { MAP_OWNER } from '../config';
import { builtinAsMap, builtinById } from '../maps';
import { CUSTOM_MAP, fetchMap, isMapId, prettyName, putMapOnTrack } from '../maps/library';
import { flags, resetFlags } from '../track/flags';
import { addMapTypes, addSeg, applyMapTypes, clearMapTypes, mapTypesWire, removeSeg, segs } from '../track/track';
import { lineOn, objOn, sanitizeContent, setContent, type ContentOpts } from '../track/content';
import { allVoted, offerSkip } from '../net/skipVote';
import { gameMsg } from '../net/socket';
import type { Ride } from '../physics/body';
import { cam } from '../render/camera';
import { nameOf, room } from '../state';
import { toast } from '../ui/toast';
import { r1, type Vec } from '../util/math';
import { LINE_TYPES, type LineTypeId } from '../track/lineTypes';
import { riderAt } from '../net/remote';
import { addObj, goneObjs, setGone, OBJ_INFO, OBJ_KINDS, objs, removeObj, type Obj, type ObjKind } from '../track/objects';
import { INK_EPS, setRules, type BannerKind, type InkBudget, type Rules } from './rules';

/**
 * A round's item, rolled from the item button while your ink is untouched:
 * a line type (everything you draw or replace this round is that type) or an
 * object (you put it down instead of drawing; that counts as Ready).
 */
/**
 * What the item button gave: lines of one type to draw with, an object to
 * put down, or a usable item straight into your hands (you're then ready, and
 * it's yours until you use it, round after round).
 */
export type VsGrant = { kind: 'line'; t: LineTypeId } | { kind: 'obj'; k: ObjKind } | { kind: 'use'; i: ItemId };

export interface VsItem {
  round: number;
  grant: VsGrant;
  /** Done with: the object is down, or the item is in your hands. */
  placed: boolean;
}

/** The grant's line type, object kind or usable item, if it is one. */
export const grantLine = (it: VsItem | null): LineTypeId | null => (it?.grant.kind === 'line' ? it.grant.t : null);
export const grantObj = (it: VsItem | null): ObjKind | null => (it?.grant.kind === 'obj' ? it.grant.k : null);
export const grantUse = (it: VsItem | null): ItemId | null => (it?.grant.kind === 'use' ? it.grant.i : null);

/**
 * A special line costs ink: with a line item the round's ink bar is this
 * share of the usual. The strongest (boost, bouncy, gravity) get a quarter.
 */
const LINE_ITEM_INK: Partial<Record<LineTypeId, number>> = { b: 0.25, o: 0.25, g: 0.25, k: 0.5, h: 0.5, t: 0.5 };

/** How likely the item button gives each line type (objects and pickups have theirs in OBJ_INFO). */
const LINE_WEIGHTS: Partial<Record<LineTypeId, number>> = { b: 1, k: 1, g: 0.7, o: 1, h: 1, t: 1 };

/**
 * What the item button can give now, and how likely each is: whatever the
 * match hasn't switched off, and a usable item only with empty hands.
 */
function itemTable(): [VsGrant, number][] {
  const c = vs.opts;
  return [
    ...(Object.entries(LINE_WEIGHTS) as [LineTypeId, number][]).filter(([t]) => lineOn(t, c)).map(([t, w]): [VsGrant, number] => [{ kind: 'line', t }, w]),
    ...OBJ_KINDS.filter((k) => OBJ_INFO[k].weight > 0 && objOn(k, c)).map((k): [VsGrant, number] => [{ kind: 'obj', k }, OBJ_INFO[k].weight]),
    ...(hands.held ? [] : ITEM_IDS.filter((i) => ITEMS[i].give > 0 && objOn(`i-${i}`, c)).map((i): [VsGrant, number] => [{ kind: 'use', i }, ITEMS[i].give])),
  ];
}

export interface VsOpts extends ContentOpts {
  /** A built-in map's id, a file in resources maps/versus (its name), or CUSTOM_MAP. */
  map: string;
  rounds: number;
  /** Ink per round, px. */
  ink: number;
  /** Drawing time, s. */
  drawS: number;
  /** Race time limit, s. */
  raceS: number;
  /** First to this many points wins the match (or the most after the last round). */
  win: number;
}

export const VS_CHOICES = {
  rounds: [3, 5, 10, 15],
  ink: [400, 600, 800, 1200, 1600],
  drawS: [20, 30, 45, 60, 90],
  raceS: [60, 120, 180, 240, 300],
  win: [20, 30, 50, 75, 100],
} as const satisfies Record<Exclude<keyof VsOpts, 'map' | keyof ContentOpts>, readonly number[]>;

export const DEFAULT_OPTS: VsOpts = { map: 'platforms', rounds: 10, ink: 800, drawS: 45, raceS: 240, win: 50, items: true, off: [] };

export type Phase = 'draw' | 'race' | 'results' | 'final';
const PHASES: Phase[] = ['draw', 'race', 'results', 'final'];

/** From the race starting to "go". */
export const GO_DELAY = 3000;
/** How long the round's results show. */
const RESULTS_MS = 7000;
/** Each round opens on the finish and pans back over the course to the start. */
export const FLYOVER_MS = 3200;
const FLY_HOLD = 700;
/** Out of the round this far below the lowest line. */
const KILL_BELOW = 450;

export const vs = {
  on: false,
  round: 0,
  opts: { ...DEFAULT_OPTS } as VsOpts,
  phase: 'draw' as Phase,
  /** performance.now() when the phase times out. */
  deadline: 0,
  /** performance.now() of the race's "go". */
  go: 0,
  /** Points so far, by player. */
  scores: new Map<string, number>(),
  /** Points from the round just raced. */
  roundPts: new Map<string, number>(),
  /** Who is in this round (late joiners wait for the next). */
  players: new Set<string>(),
  /** Done racing this round: race time in seconds, or null for out of bounds. */
  done: new Map<string, number | null>(),
  /** Out of ink or pressed Ready, this round. */
  ready: new Set<string>(),
  /** Whose ride we watch once we are done. */
  follow: null as string | null,
  ink: { max: DEFAULT_OPTS.ink, left: DEFAULT_OPTS.ink } as InkBudget,
  /** The round and phase whose start we last acted on. */
  entered: '',
  /** The round whose race we have set off in. */
  started: 0,
  /** Our item this round, if we rolled one (only ever one a round). */
  item: null as VsItem | null,
  /** The match's map on our track: being fetched, there, or it failed. */
  mapLoad: 'ok' as 'loading' | 'ok' | 'failed',
  /** Coins picked up this round, by player (object ids). */
  coins: new Map<string, Set<string>>(),
};

/** Which map load is current: a newer match (or leaving) drops an older one. */
let mapToken = 0;

/** Points for a finishing place (0 is first): 10, 9, 8, ... never under 5. Out or not finished: 0. */
export const placePoints = (place: number): number => Math.max(5, 10 - place);

export const isHost = (): boolean => !!room.me && room.host === room.me;
const present = (id: string): boolean => id === room.me || (room.peers.has(id) && !room.peers.get(id)!.away);
/** Round players still here. */
export const active = (): string[] => [...vs.players].filter(present);
export const inRound = (): boolean => vs.on && !!room.me && vs.players.has(room.me);
export const amDone = (): boolean => !!room.me && vs.done.has(room.me);
export const raceLive = (): boolean => vs.on && vs.phase === 'race' && performance.now() >= vs.go;
/** Watching others: in the race but not riding (done, out, or sat out). */
export const spectating = (): boolean => vs.on && vs.phase === 'race' && (!inRound() || amDone());

/** Hidden from the track: not in the round, or done racing (they would sit on the flag). */
export const vsHidden = (id: string | null): boolean =>
  !!id && vs.on && (vs.phase === 'draw' || vs.phase === 'race') && (!vs.players.has(id) || (vs.phase === 'race' && vs.done.has(id)));

/** The vote-to-skip key for this round's results. */
export const resultsSkipKey = (): string => `vs:${vs.round}:results`;

const ordinal = (n: number): string => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');

/** Finishers so far, fastest first. */
export const finishers = (): [string, number][] =>
  [...vs.done].filter((e): e is [string, number] => e[1] !== null).sort((a, b) => a[1] - b[1]);

// ---- The wire -------------------------------------------------------------

interface VsWire {
  k: 'vs';
  ph: Phase;
  /** Round, from 1. */
  r: number;
  /** ms left in the phase. */
  left: number;
  /** Race: ms until "go". */
  go?: number;
  sc: [string, number][];
  rp: [string, number][];
  pl: string[];
  o: VsOpts;
  /** Mines that went off this match (they don't come back with the map). */
  g: string[];
  /** Coins picked up this round: [player, object ids]. */
  cn: [string, string[]][];
  /** Map lines given a new type this match: [line id, type]. Only to a late joiner (the rest heard each retype). */
  mt?: [string, LineTypeId][];
  /** Sent to a late joiner: the track comes separately, so don't rebuild the map. */
  j?: 1;
  [field: string]: unknown;
}

function wire(): VsWire {
  const now = performance.now();
  const w: VsWire = {
    k: 'vs', ph: vs.phase, r: vs.round, left: Math.max(0, Math.round(vs.deadline - now)),
    sc: [...vs.scores], rp: [...vs.roundPts], pl: [...vs.players], o: vs.opts,
    g: [...goneObjs], cn: [...vs.coins].map(([id, set]) => [id, [...set]]),
  };
  if (vs.phase === 'race') w.go = Math.max(0, Math.round(vs.go - now));
  return w;
}

/** The match as it stands, to a late joiner. */
export function sendVsTo(to: string): void {
  if (vs.on) gameMsg({ ...wire(), mt: mapTypesWire(), j: 1 }, to);
}

const num = (v: unknown, ok: readonly number[], d: number): number => (ok.includes(v as number) ? (v as number) : d);

export function sanitizeOpts(o: unknown): VsOpts {
  const x = (o && typeof o === 'object' ? o : {}) as Partial<VsOpts>;
  return {
    map: builtinById(x.map) || x.map === CUSTOM_MAP || isMapId(x.map) ? (x.map as string) : DEFAULT_OPTS.map,
    rounds: num(x.rounds, VS_CHOICES.rounds, DEFAULT_OPTS.rounds),
    ink: num(x.ink, VS_CHOICES.ink, DEFAULT_OPTS.ink),
    drawS: num(x.drawS, VS_CHOICES.drawS, DEFAULT_OPTS.drawS),
    raceS: num(x.raceS, VS_CHOICES.raceS, DEFAULT_OPTS.raceS),
    win: num(x.win, VS_CHOICES.win, DEFAULT_OPTS.win),
    ...sanitizeContent(x),
  };
}

const pairs = (a: unknown): [string, number][] =>
  Array.isArray(a) ? a.filter((p): p is [string, number] => Array.isArray(p) && typeof p[0] === 'string' && Number.isFinite(p[1])) : [];

/** Hooks the UI sets: a phase began (or the match ended), to redraw. */
export const vsEvents = { changed: (): void => {}, enterVersus: (): void => {} };

/** Take a `vs` from the host (or our own, as host). */
export function applyVs(d: Record<string, unknown>): void {
  const ph = d.ph as Phase, r = d.r as number;
  if (!PHASES.includes(ph) || !Number.isInteger(r) || r < 1) return;
  const now = performance.now();
  const wasOn = vs.on;
  // A new match: last match's item is no use, and nothing carries over in your hands.
  // The map as it was made, too: retyped map lines are this match's.
  if (!wasOn || r < vs.round || (vs.phase === 'final' && ph !== 'final')) { vs.item = null; setHeld(null); clearMapTypes(); }
  // Joining a match under way: the host sends the lines drawn so far, we put the map down ourselves.
  const joining = !wasOn && !!d.j;
  vs.on = true;
  vs.round = r;
  vs.phase = ph;
  vs.opts = sanitizeOpts(d.o);
  vs.deadline = now + (Number(d.left) || 0);
  if (ph === 'race') vs.go = now + (Number(d.go) || 0);
  vs.scores = new Map(pairs(d.sc));
  vs.roundPts = new Map(pairs(d.rp));
  vs.players = new Set(Array.isArray(d.pl) ? d.pl.filter((x): x is string => typeof x === 'string') : []);
  setContent(vs.opts);
  // Mines gone this match: the host's list is the whole of it (a new match's is empty).
  setGone(d.g);
  // Map lines retyped this match so far, joining late (the map goes down below, with them).
  if (joining) addMapTypes(d.mt);
  // Coins: what the host knows, for a late joiner and a new host.
  if (Array.isArray(d.cn)) for (const e of d.cn) {
    if (Array.isArray(e) && typeof e[0] === 'string' && Array.isArray(e[1])) for (const id of e[1].slice(0, 200)) if (typeof id === 'string') coinSet(e[0]).add(id);
  }
  vsEvents.enterVersus();
  if (joining) setUpMap(false);
  const key = `${r}:${ph}`;
  if (key !== vs.entered) {
    vs.entered = key;
    enterPhase(ph, !d.j || wasOn);
  }
  vsEvents.changed();
}

/** As host: apply a new state here and send it to everyone. */
function publish(): void {
  const w = wire();
  applyVs(w);
  gameMsg(w);
}

// ---- Phases ---------------------------------------------------------------

function banner(kind: BannerKind): string {
  if (kind === 'crashed') return `Crashed!<small>Back on the track in ${CRASH_BACK} s</small>`;
  if (kind === 'lost') return 'Out of bounds<small>You\'re out this round: pick someone to watch</small>';
  const place = finishers().findIndex(([id]) => id === room.me);
  return `Finished ${ordinal(place + 1)}!<small>Pick someone to watch</small>`;
}

/** Out a little below the lowest line (or the start, on an empty track). */
function killY(): number {
  let low = flags.start.y;
  for (const s of segs.values()) low = Math.max(low, s.y1, s.y2);
  return low + KILL_BELOW;
}

/** The map's name, for the HUD and menus. */
export const vsMapName = (id: string = vs.opts.map): string =>
  builtinById(id)?.name ?? (id === CUSTOM_MAP ? 'Custom map' : prettyName(id));

/** Does versus put the map down itself (so the host need not send its lines)? Not a custom one. */
export const versusOwnsTrack = (): boolean => vs.on && vs.opts.map !== CUSTOM_MAP;

/**
 * The match's map onto our track. `fresh`: a new match (round 1), everyone at
 * once: the track is replaced. Otherwise we joined late: the host sends what
 * has been drawn, and the map goes down beside it.
 */
function setUpMap(fresh: boolean): void {
  const id = vs.opts.map, token = ++mapToken;
  if (id === CUSTOM_MAP) {
    // The room's track is the map: its lines become map lines (a late joiner gets them so from the host).
    if (fresh) {
      for (const s of [...segs.values()]) if (s.by !== MAP_OWNER) addSeg({ ...s, by: MAP_OWNER });
      // Its objects too, so nobody's "clear my lines" takes them off the map.
      for (const o of [...objs.values()]) if (o.by !== MAP_OWNER) { removeObj(o.id); addObj({ ...o, by: MAP_OWNER }); }
    }
    vs.mapLoad = 'ok';
    return;
  }
  const builtin = builtinById(id);
  if (builtin) {
    putMapOnTrack(builtinAsMap(builtin), { clear: fresh, flags: fresh });
    applyMapTypes();
    vs.mapLoad = 'ok';
    return;
  }
  // A file: clear now, so lines the others draw while it loads are kept; then add it.
  if (fresh) putMapOnTrack({ segs: [], objs: [] }, { clear: true, flags: false });
  if (fresh) resetFlags();
  vs.mapLoad = 'loading';
  fetchMap('versus', id).then(
    (map) => {
      if (token !== mapToken || !vs.on) return;
      putMapOnTrack(map, { clear: false, flags: fresh });
      applyMapTypes();
      vs.mapLoad = 'ok';
      mapArrived(fresh);
    },
    (err: Error) => {
      if (token !== mapToken || !vs.on) return;
      vs.mapLoad = 'failed';
      toast(`${err.message}: you'll watch this match`);
      if (vs.phase === 'draw') setRules(drawingRules());
      vsEvents.changed();
    },
  );
}

/** A fetched map is down: the rules (drawing, the kill line) and the view catch up. */
function mapArrived(fresh: boolean): void {
  if (vs.phase === 'draw') {
    setRules(drawingRules());
    spawn(game.vehicle, true);
    // The flyover only if there's time left to draw after it.
    if (fresh && vs.deadline - performance.now() > FLYOVER_MS + 8000) flyover(startView());
    else { Object.assign(cam, startView()); cam.follow = false; }
  } else if (vs.phase !== 'race') {
    spawn(game.vehicle, true);
  }
  vsEvents.changed();
}

const mapReady = (): boolean => vs.mapLoad === 'ok';

/** Every versus phase. Pickups never come back within a round: each is there once a round, for each rider. */
const baseRules = (): Partial<Rules> => ({ flags: false, lineTypes: false, objects: false, killY: killY(), banner, respawn: null });

/**
 * A crash in the race: this long out, then you're back where your wheels
 * were last on plain track (a moment before the crash), not at the start.
 */
const CRASH_BACK = 1.5;

/** No drawing or objects this close to the start or the finish while drawing: a clear run-up, a clean finish. */
const KEEP_CLEAR = 150;

/** This round's item, if we have one. */
export const myItem = (): VsItem | null => (vs.item && vs.item.round === vs.round ? vs.item : null);

/**
 * The drawing phase's rules, built fresh from the state every time (the
 * flyover, a roll and placing all re-apply them): a line item forces the
 * type; an object item swaps drawing for placing it, then nothing.
 */
function drawingRules(): Partial<Rules> {
  const me = inRound(), it = me ? myItem() : null;
  // The objects run from the round's start (worked out from the shared deadline), as they will from "go".
  const clock = vs.deadline - FLYOVER_MS - vs.opts.drawS * 1000;
  const r: Partial<Rules> = { ...baseRules(), draw: me && mapReady(), ride: 'off', ink: me ? vs.ink : null, onInkOut: sendReady, clock, keepClear: KEEP_CLEAR };
  const g = it?.grant;
  if (g?.kind === 'line') r.forceType = g.t;
  if (g?.kind === 'obj') { r.draw = false; r.place = it!.placed ? null : g.k; r.onPlace = onPlaced; }
  if (g?.kind === 'use') r.draw = false; // in your hands: nothing to draw, you're ready
  // While the camera flies over the course (or the map is still coming), nothing yet.
  if (fly || !mapReady()) { r.draw = false; r.place = null; }
  return r;
}

/** Can we roll an item now? Drawing, in the round, not ready, nothing rolled, ink untouched. */
export const canRoll = (): boolean =>
  vs.on && vs.phase === 'draw' && inRound() && !myItem() && !vs.ready.has(room.me as string) && vs.ink.left >= vs.ink.max - INK_EPS;

/** The item button: pick something at random (weighted) for this round. */
export function rollItem(): void {
  if (!canRoll()) return;
  const table = itemTable();
  if (!table.length) { toast('Every item is switched off for this match'); return; }
  let w = Math.random() * table.reduce((a, e) => a + e[1], 0);
  const [grant] = table.find((e) => (w -= e[1]) < 0) ?? table[0];
  vs.item = { round: vs.round, grant, placed: grant.kind === 'use' };
  if (grant.kind === 'line') {
    // Special lines come with less ink: the bar shrinks to its share (it was untouched, so it is full).
    const max = Math.round(vs.opts.ink * (LINE_ITEM_INK[grant.t] ?? 0.5));
    vs.ink = { max, left: max };
    toast(`You got ${LINE_TYPES[grant.t].name} lines, with ${vs.ink.max} ink: everything you draw this round`);
  } else if (grant.kind === 'obj') toast(`You got a ${OBJ_INFO[grant.k].name}! ${OBJ_INFO[grant.k].how}`);
  else {
    // Straight into your hands, to use when the race starts (or a later one): that's your turn this round.
    setHeld(grant.i);
    toast(`You got a ${ITEMS[grant.i].glyph} ${ITEMS[grant.i].name}! It's yours to use in the race (E, or tap)`);
  }
  setRules(drawingRules());
  if (grant.kind === 'use') sendReady();
  vsEvents.changed();
}

/** Our object is down: that is our turn this round. */
function onPlaced(_o: Obj): void {
  const it = myItem();
  if (!it) return;
  it.placed = true;
  setRules(drawingRules());
  sendReady();
  vsEvents.changed();
}

/** The start, at the zoom the camera already has. */
function startView(): CamShot {
  const st = flags.start;
  return { x: st.x, y: st.y - 60, zoom: cam.zoom };
}

interface CamShot { x: number; y: number; zoom: number }

/** The camera flying from the finish back to the start; null when not. */
let fly: { t0: number; from: CamShot; to: CamShot; last: CamShot } | null = null;

/** Open the round on the finish, then pan back over the course to the start, at the same zoom. Drawing waits for it. */
function flyover(to: CamShot): void {
  const f = flags.finish ?? flags.start;
  const from = { x: f.x, y: f.y - 60, zoom: to.zoom };
  Object.assign(cam, from);
  cam.rot = 0;
  cam.follow = false;
  fly = { t0: performance.now(), from, to, last: { ...from } };
  setRules(drawingRules());
}

function endFlyover(): void {
  if (!fly) return;
  fly = null;
  if (vs.on && vs.phase === 'draw') setRules(drawingRules());
}

/** Each frame while flying. Panning or zooming by hand takes over at once. */
function tickFlyover(): void {
  if (!fly) return;
  const moved = Math.abs(cam.x - fly.last.x) > 0.5 || Math.abs(cam.y - fly.last.y) > 0.5 || Math.abs(cam.zoom - fly.last.zoom) > 1e-3;
  if (moved || !vs.on || vs.phase !== 'draw') { endFlyover(); return; }
  const t = Math.min(1, Math.max(0, (performance.now() - fly.t0 - FLY_HOLD) / (FLYOVER_MS - FLY_HOLD)));
  const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2; // ease in and out
  const { from, to } = fly;
  cam.x = from.x + (to.x - from.x) * e;
  cam.y = from.y + (to.y - from.y) * e;
  cam.zoom = from.zoom + (to.zoom - from.zoom) * e;
  fly.last = { x: cam.x, y: cam.y, zoom: cam.zoom };
  if (t >= 1) endFlyover();
}

/**
 * A phase began. `rebuild`: build the map at a new round's drawing phase (a
 * late joiner gets the track from the host instead).
 */
function enterPhase(ph: Phase, rebuild: boolean): void {
  const me = inRound();
  // Only the results wait can be voted past.
  offerSkip(ph === 'results' ? resultsSkipKey() : null);
  if (ph === 'draw') {
    // The track builds up over the match: the map goes down once, in round 1, and lines stay after that.
    if (rebuild && vs.round === 1) { setUpMap(true); game.saved = null; }
    vs.done.clear();
    vs.ready.clear();
    vs.coins.clear();
    vs.follow = null;
    vs.ink = { max: vs.opts.ink, left: vs.opts.ink };
    if (vs.item && vs.item.round !== vs.round) vs.item = null;
    setRules(drawingRules());
    spawn(game.vehicle, true);
    // A late joiner lands mid-round: straight to the start. A map still loading flies over once it's here.
    if (!mapReady()) cam.follow = false;
    else if (rebuild) flyover(startView());
    else { Object.assign(cam, startView()); cam.follow = false; }
    if (me) toast(`Round ${vs.round}: draw your way to the finish`);
  } else if (ph === 'race') {
    endFlyover();
    vs.ready.clear();
    // A checkpoint from an earlier round is no place to respawn in this one.
    game.saved = null;
    const riding = me && mapReady();
    setRules({ ...baseRules(), draw: false, ride: riding ? 'race' : 'off', raceStart: vs.go, onFinish, onLost, coins: 'collect', onCoin, crashBack: CRASH_BACK });
    spawn(game.vehicle, true);
    cam.follow = true;
    // No map, no race: out for the round, watching.
    if (me && !riding) { toast("The map isn't here: you're out this round"); onLost(); }
  } else {
    setRules({ ...baseRules(), draw: false, ride: 'off' });
    spawn(game.vehicle, true);
  }
}

/** Each frame: set off at "go". */
export function tickVs(): void {
  tickFlyover();
  if (!vs.on || vs.phase !== 'race' || vs.started === vs.round || !inRound() || amDone()) return;
  if (performance.now() < vs.go) return;
  vs.started = vs.round;
  spawn(game.vehicle, false);
}

// ---- Our own events -------------------------------------------------------

export function sendReady(): void {
  if (!inRound() || vs.phase !== 'draw' || vs.ready.has(room.me as string)) return;
  vs.ready.add(room.me as string);
  gameMsg({ k: 'ready', r: vs.round });
  vsEvents.changed();
}

function onFinish(ride: Ride): void {
  const t = r1(Math.max(0, (performance.now() - vs.go) / 1000));
  vs.done.set(room.me as string, t);
  gameMsg({ k: 'finish', t, v: ride.v, r: vs.round });
  vsEvents.changed();
}

/** We picked up a coin: a point for us this round, as everyone keeps count. */
function onCoin(id: string): void {
  if (!raceLive() || !inRound() || amDone() || coinSet(room.me as string).has(id)) return;
  coinSet(room.me as string).add(id);
  gameMsg({ k: 'coin', r: vs.round, id });
  toast(`🪙 +1 point (${coinSet(room.me as string).size} this round)`);
  vsEvents.changed();
}

/** How far (px) from a player's last pose a coin they say they took may be (poses lag a little). */
const COIN_NEAR = 400;

const coinSet = (id: string): Set<string> => vs.coins.get(id) ?? vs.coins.set(id, new Set()).get(id)!;

function onLost(): void {
  if (amDone()) return;
  vs.done.set(room.me as string, null);
  gameMsg({ k: 'out', r: vs.round });
  vsEvents.changed();
}

// ---- Theirs ---------------------------------------------------------------

/** ready / finish / out from another player. True if versus took it. */
export function onVsPlayerMsg(from: string, d: Record<string, unknown>): boolean {
  if (!vs.on) return false;
  if (d.r !== vs.round || !vs.players.has(from)) return true; // another round's, or a spectator's
  if (d.k === 'ready' && vs.phase === 'draw') vs.ready.add(from);
  else if (d.k === 'coin') {
    // Only a real coin, during the race, once each, near where their rider was last seen.
    const o = typeof d.id === 'string' ? objs.get(d.id) : undefined;
    const at = riderAt(from), near = !at || (at.x - (o?.x1 ?? 0)) ** 2 + (at.y - (o?.y1 ?? 0)) ** 2 < COIN_NEAR ** 2;
    if (o?.kind === 'c-coin' && objOn('c-coin', vs.opts) && raceLive() && !vs.done.has(from) && near) coinSet(from).add(o.id);
  }
  else if (d.k === 'finish' && vs.phase === 'race' && !vs.done.has(from) && typeof d.t === 'number' && Number.isFinite(d.t)) {
    vs.done.set(from, Math.max(0, d.t));
    const place = finishers().findIndex(([id]) => id === from);
    toast(`${nameOf(from)} finished ${ordinal(place + 1)} (${d.t.toFixed(1)} s)`);
  } else if (d.k === 'out' && vs.phase === 'race' && !vs.done.has(from)) {
    vs.done.set(from, null);
    toast(`${nameOf(from)} is out`);
  }
  vsEvents.changed();
  return true;
}

/** Someone left the room. */
export function onVsLeave(id: string): void {
  if (!vs.on) return;
  vs.players.delete(id);
  vs.ready.delete(id);
  if (vs.follow === id) vs.follow = null;
  vsEvents.changed();
}

// ---- Host -----------------------------------------------------------------

/** Everyone here now, for a new round. */
export const everyonePresent = (): string[] => everyone();
const everyone = (): string[] => [room.me as string, ...[...room.peers].filter(([, p]) => !p.away).map(([id]) => id)];

function startRound(r: number): void {
  vs.round = r;
  vs.phase = 'draw';
  vs.players = new Set(everyone());
  vs.roundPts = new Map();
  // The flyover over the course comes out of nobody's drawing time.
  vs.deadline = performance.now() + FLYOVER_MS + vs.opts.drawS * 1000;
  publish();
}

/** As host: a new match with these options. */
export function startMatch(opts: VsOpts): void {
  vs.opts = sanitizeOpts(opts);
  vs.scores = new Map();
  vs.entered = '';
  vs.started = 0;
  vs.on = false; // so round 1 builds the map like any new round
  goneObjs.clear(); // a new match: every mine back
  clearMapTypes(); // and the map as it was made
  startRound(1);
}

function scoreRound(): void {
  vs.roundPts = new Map(active().map((id) => [id, 0]));
  finishers().forEach(([id], i) => vs.roundPts.set(id, placePoints(i)));
  // A point for every coin picked up, finished or not.
  for (const [id, set] of vs.coins) if (vs.roundPts.has(id)) vs.roundPts.set(id, (vs.roundPts.get(id) || 0) + set.size);
  for (const [id, p] of vs.roundPts) vs.scores.set(id, (vs.scores.get(id) || 0) + p);
}

function hostTick(): void {
  if (!vs.on || !isHost()) return;
  const now = performance.now(), here = active();
  switch (vs.phase) {
    case 'draw':
      if (now >= vs.deadline || here.every((id) => vs.ready.has(id))) {
        vs.phase = 'race';
        vs.go = now + GO_DELAY;
        vs.deadline = vs.go + vs.opts.raceS * 1000;
        publish();
      }
      break;
    case 'race':
      if (now >= vs.deadline || (now >= vs.go && here.every((id) => vs.done.has(id)))) {
        scoreRound();
        // The match ends when someone reaches the points to win, or after the last round.
        const won = [...vs.scores.values()].some((p) => p >= vs.opts.win);
        vs.phase = won || vs.round >= vs.opts.rounds ? 'final' : 'results';
        vs.deadline = now + RESULTS_MS;
        publish();
      }
      break;
    case 'results':
      // On the timer, or as soon as everyone here has voted to skip.
      if (now >= vs.deadline || allVoted(resultsSkipKey(), everyone())) startRound(vs.round + 1);
      break;
    case 'final':
      break;
  }
}

/** As host: end the race now and score it (whoever has finished so far). */
export function endRound(): void {
  if (!vs.on || !isHost() || vs.phase !== 'race') return;
  vs.deadline = performance.now();
  hostTick();
}

/** Stop riding this round (stuck, or can't make it): counts as out. */
export function giveUp(): void {
  if (!vs.on || vs.phase !== 'race' || !inRound() || amDone() || performance.now() < vs.go) return;
  const ride = game.ride;
  if (ride) { ride.lost = true; ride.paused = true; }
  onLost();
}

/** Leaving versus (back to a menu): no more match, ordinary rules come from the screen. */
export function stopVersus(): void {
  goneObjs.clear();
  clearMapTypes();
  // A map versus put down comes off the track (it would otherwise go to every newcomer); drawn lines stay.
  if (versusOwnsTrack()) {
    for (const [id, s] of [...segs]) if (s.by === MAP_OWNER) removeSeg(id);
    for (const [id, o] of [...objs]) if (o.by === MAP_OWNER) removeObj(id);
    resetFlags();
  }
  setContent(null);
  vs.coins.clear();
  mapToken++;
  vs.mapLoad = 'ok';
  fly = null;
  vs.item = null;
  offerSkip(null);
  vs.on = false;
  vs.entered = '';
  vs.follow = null;
}

// ---- Spectating -----------------------------------------------------------

/** Riders still going, other than us: who we can watch. */
export const watchable = (): string[] => active().filter((id) => id !== room.me && !vs.done.has(id));

/** Where the camera looks while we spectate, or null to leave it be. */
export function spectateTarget(): Vec | null {
  if (!spectating()) return null;
  const list = watchable();
  if (vs.follow === null || !list.includes(vs.follow)) vs.follow = list[0] ?? null;
  const snaps = vs.follow ? room.peers.get(vs.follow)?.ghost?.snaps : null;
  const s = snaps?.[snaps.length - 1];
  if (!s || s.p.length < 4) return null;
  return { x: (s.p[0] + s.p[2]) / 2, y: (s.p[1] + s.p[3]) / 2 };
}

export function initVersus(): void {
  setInterval(hostTick, 200);
}

/** For the HUD: seconds left in the phase (to "go" while counting down). */
export function phaseLeft(): number {
  const now = performance.now();
  return Math.max(0, ((vs.phase === 'race' && now < vs.go ? vs.go : vs.deadline) - now) / 1000);
}

