// Race: everyone rides a big hand-made map at once, through every checkpoint
// to the finish, for as many laps as the host picked. No drawing. Once you finish (or give up) you watch the
// others; when everyone is done the results show.
//
// Like versus, every client keeps the race's state and the host decides when
// a phase ends, sending the next one as a `race` message and applying it to
// itself. If the host leaves, the next host has the same state and carries on.
//
//   load     everyone fetches the map from the game's resources (maps/races,
//            src/maps/library.ts) and puts it on their track (it never goes
//            over the room), then says so; on to the race when all have
//            loaded, or after a timeout (whoever hasn't watches)
//   race     3 s to "go", then everyone rides; crash or fall = back to the
//            last checkpoint; ends when everyone is done, on the time limit,
//            or when the host ends it
//   results  places and times, until the host picks what's next
//
//   race   {ph, n, left, go, pl, o, cn, cc, dn, cp, j}  host → all: phase, race number, ms
//                            to the deadline and to "go", players, options, lines in
//                            a custom map, checkpoints on the map (-1 not known yet),
//                            who is done (time or null) and progress, as the host
//                            knows them; j:1 to a late joiner
//   rload  {n, cc}   I have the map, with cc checkpoints on it
//   rcp    {n, c}    I've passed c gates in all (a lap is its checkpoints, then the line)
//   finish {t, v, n, l} I crossed the finish, t seconds after "go", after l laps
//   out    {n}       I gave up
import { CUSTOM_MAP, fetchMap, isMapId, prettyName, putMapOnTrack } from '../maps/library';
import { game, savedCheckpoint, spawn } from '../game/ride';
import { setHeld } from '../game/pickups';
import { gameMsg } from '../net/socket';
import type { Ride } from '../physics/body';
import { cam } from '../render/camera';
import { nameOf, room } from '../state';
import { flags, MAX_CPS, resetFlags } from '../track/flags';
import { clearSegs, segs } from '../track/track';
import { sanitizeContent, setContent, type ContentOpts } from '../track/content';
import { clearClaims, flushClaims } from '../net/claims';
import { toast } from '../ui/toast';
import { r1, type Vec } from '../util/math';
import { pickChoices } from '../util/opts';
import { setRules, type BannerKind } from './rules';
import { GO_DELAY, isHost } from './versus';

export interface RaceOpts extends ContentOpts {
  /** A map in resources maps/races (its file name), CUSTOM_MAP for the track the host loaded, or '' for none yet. */
  map: string;
  /** Time limit, s. */
  limitS: number;
  /** Times round: every checkpoint, then the finish line, each lap. */
  laps: number;
}

export const RACE_CHOICES = {
  laps: [1, 2, 3, 5],
  limitS: [300, 600, 900, 1200],
} as const satisfies Record<Exclude<keyof RaceOpts, 'map' | keyof ContentOpts>, readonly number[]>;
export const DEFAULT_RACE_OPTS: RaceOpts = { map: '', limitS: 600, laps: 1, items: true, off: [] };

export type RacePhase = 'load' | 'race' | 'results';
const PHASES: RacePhase[] = ['load', 'race', 'results'];

/** Longest wait for everyone's map to load. */
const LOAD_MS = 30_000;

export type LoadState = 'idle' | 'loading' | 'ok' | 'failed';

export const race = {
  on: false,
  /** This race's number: a new one for every race, so stale messages are dropped. */
  n: 0,
  phase: 'load' as RacePhase,
  opts: { ...DEFAULT_RACE_OPTS } as RaceOpts,
  /** performance.now() of the phase's deadline (load timeout, time limit). */
  deadline: 0,
  /** performance.now() of "go". */
  go: 0,
  /** Who is racing (late joiners, and anyone whose map didn't load, watch). */
  players: new Set<string>(),
  /** Who has the map on their track. */
  loaded: new Set<string>(),
  /** Done: finish time in seconds, or null for gave up. */
  done: new Map<string, number | null>(),
  /**
   * Gates passed in the whole race, by player: a lap is its checkpoints, then
   * the finish line (see splitProgress). Ours too: our lap comes from it.
   */
  progress: new Map<string, number>(),
  /** Checkpoints on the race's map: ours once it's on the track, else the host's or a player's word; -1 not known. */
  cpN: -1,
  /** Our own checkpoints passed this lap (respawns don't forget them): the ride's record (rules.passed). */
  passed: new Set<string>(),
  /** performance.now() our lap started, for its time. */
  lapAt: 0,
  /** Lines in a custom map, to know when it has all arrived. */
  customLines: 0,
  /** Whose ride we watch once we're done. */
  follow: null as string | null,
  /** Our own map: being fetched, on the track, or failed (with why). */
  load: 'idle' as LoadState,
  loadErr: '',
  /** The phase whose start we last acted on, and the race we have set off in. */
  entered: '',
  started: 0,
};

const present = (id: string): boolean => id === room.me || (room.peers.has(id) && !room.peers.get(id)!.away);
/** Racers still here. */
export const racers = (): string[] => [...race.players].filter(present);
export const inRace = (): boolean => race.on && !!room.me && race.players.has(room.me);
export const amDone = (): boolean => !!room.me && race.done.has(room.me);
/** Watching: the race is on and we're not (or no longer) riding it. */
export const raceSpectating = (): boolean => race.on && race.phase === 'race' && (!inRace() || amDone());
/** Hidden from the track: done racing (they'd sit on the finish) or not in it. */
export const raceHidden = (id: string | null): boolean =>
  !!id && race.on && race.phase === 'race' && (!race.players.has(id) || race.done.has(id));

export const raceMapName = (o: RaceOpts = race.opts): string => (o.map === CUSTOM_MAP ? 'Custom map' : o.map ? prettyName(o.map) : 'No map');
/** The map's name, and the laps when there's more than one. */
export const raceTitle = (): string => `${raceMapName()}${raceLaps() > 1 ? ` · ${raceLaps()} laps` : ''}`;
/** Checkpoints on the race's map; 0 while nobody we've heard from has it (progress then shows as none). */
export const checkpointCount = (): number => Math.max(0, race.cpN);

// ---- Progress -------------------------------------------------------------
// Counted in gates: each lap's checkpoints, then its finish line. With one
// lap that's checkpoints passed (and the finish), as before laps.

export const gatesPerLap = (): number => checkpointCount() + 1;
/** Times round. Without checkpoints a lap can't be told from rocking over the line, so it's one. */
export const raceLaps = (): number => (race.cpN === 0 ? 1 : race.opts.laps);
/** Every gate in the race: the last is the final finish line. */
export const totalGates = (): number => raceLaps() * gatesPerLap();
export const progressOf = (id: string): number => race.progress.get(id) || 0;

/** Which lap (1-based, at most the race's laps) and how many of its checkpoints. */
export function splitProgress(p: number): { lap: number; cp: number } {
  const g = gatesPerLap(), lap = Math.min(raceLaps(), Math.floor(p / g) + 1);
  return { lap, cp: Math.min(checkpointCount(), p - (lap - 1) * g) };
}

/** Finishers, fastest first. */
export const raceFinishers = (): [string, number][] =>
  [...race.done].filter((e): e is [string, number] => e[1] !== null).sort((a, b) => a[1] - b[1]);

/** Everyone in the race, in finishing order: finishers by time, then the rest by how far round they are. */
export function raceStandings(): string[] {
  const fin = raceFinishers().map(([id]) => id);
  const rest = [...race.players].filter((id) => !fin.includes(id))
    .sort((a, b) => progressOf(b) - progressOf(a) || nameOf(a).localeCompare(nameOf(b)));
  return [...fin, ...rest];
}

export const ordinal = (n: number): string => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');

/** Our place right now: finished riders ahead, then by progress. 1-based. */
export function myPlace(): number {
  return raceStandings().indexOf(room.me as string) + 1;
}

// ---- Options --------------------------------------------------------------

export function sanitizeRaceOpts(o: unknown): RaceOpts {
  const x = (o && typeof o === 'object' ? o : {}) as Partial<RaceOpts>;
  const map = x.map === CUSTOM_MAP || isMapId(x.map) ? x.map : DEFAULT_RACE_OPTS.map;
  return { map, ...pickChoices(x, RACE_CHOICES, DEFAULT_RACE_OPTS), ...sanitizeContent(x) };
}

// ---- The wire -------------------------------------------------------------

interface RaceWire {
  k: 'race';
  ph: RacePhase;
  n: number;
  left: number;
  go?: number;
  pl: string[];
  o: RaceOpts;
  cn: number;
  cc: number;
  dn: [string, number | null][];
  cp: [string, number][];
  j?: 1;
  [field: string]: unknown;
}

function wire(): RaceWire {
  const now = performance.now();
  const w: RaceWire = {
    k: 'race', ph: race.phase, n: race.n, left: Math.max(0, Math.round(race.deadline - now)),
    pl: [...race.players], o: race.opts, cn: race.customLines, cc: race.cpN, dn: [...race.done], cp: [...race.progress],
  };
  if (race.phase === 'race') w.go = Math.max(0, Math.round(race.go - now));
  return w;
}

/** The race as it stands, to a late joiner. */
export function sendRaceTo(to: string): void {
  if (race.on) gameMsg({ ...wire(), j: 1 }, to);
}

/**
 * Does the race keep the track to itself? A built-in race map: everyone
 * fetches it, so the host need not send its (huge) track to a newcomer.
 */
export const raceOwnsTrack = (): boolean => race.on && race.opts.map !== CUSTOM_MAP;

/** Hooks: the UI redraws on a change; the menu switches to the race screen. */
export const raceEvents = { changed: (): void => {}, enterRace: (): void => {} };

/** Take a `race` from the host (or our own, as host). */
export function applyRace(d: Record<string, unknown>): void {
  const ph = d.ph as RacePhase, n = d.n as number;
  if (!PHASES.includes(ph) || !Number.isInteger(n) || n < 1) return;
  const now = performance.now();
  // Joining while the results show: no need to download the map just for the card.
  if (!race.on || n !== race.n) resetRace(n, sanitizeRaceOpts(d.o), Number(d.cn) || 0, !(d.j && ph === 'results'));
  race.on = true;
  // The host's count of checkpoints, until our own map says.
  if (race.cpN < 0 && Number.isInteger(d.cc) && (d.cc as number) >= 0 && (d.cc as number) <= MAX_CPS) race.cpN = d.cc as number;
  race.phase = ph;
  setContent(race.opts);
  race.deadline = now + (Number(d.left) || 0);
  if (ph === 'race') race.go = now + (Number(d.go) || 0);
  race.players = new Set(Array.isArray(d.pl) ? d.pl.filter((x): x is string => typeof x === 'string') : []);
  // What the host knows of who is done, for a late joiner, a new host, and the results card.
  if (Array.isArray(d.dn)) for (const e of d.dn) {
    if (Array.isArray(e) && typeof e[0] === 'string' && !race.done.has(e[0]) && (e[1] === null || (typeof e[1] === 'number' && Number.isFinite(e[1])))) race.done.set(e[0], e[1]);
  }
  if (Array.isArray(d.cp)) for (const e of d.cp) {
    if (Array.isArray(e) && typeof e[0] === 'string' && Number.isInteger(e[1])) race.progress.set(e[0], Math.max(progressOf(e[0]), e[1]));
  }
  raceEvents.enterRace();
  const key = `${n}:${ph}`;
  if (key !== race.entered) {
    race.entered = key;
    enterPhase(ph);
  }
  raceEvents.changed();
}

/** As host: apply a new state here and send it to everyone. */
function publish(): void {
  const w = wire();
  applyRace(w);
  gameMsg(w);
}

/** A new race: forget the last one, and get the map. */
function resetRace(n: number, opts: RaceOpts, customLines: number, load = true): void {
  race.n = n;
  race.opts = opts;
  race.customLines = customLines;
  race.loaded = new Set();
  race.done = new Map();
  race.progress = new Map();
  race.cpN = -1;
  race.passed = new Set();
  race.follow = null;
  race.entered = '';
  race.started = 0;
  race.load = load ? 'loading' : 'idle';
  race.loadErr = '';
  clearClaims(); // every pickup and mine back
  setHeld(null); // a new race starts empty-handed
  game.saved = null; // a checkpoint from free draw is no use here
  if (load) loadMap(n);
}

/** Put the race's map on our track (a custom one is already arriving), then say so. */
function loadMap(n: number): void {
  if (race.opts.map === CUSTOM_MAP) { checkCustomLoaded(); return; }
  fetchMap('races', race.opts.map).then(
    (map) => {
      if (!race.on || race.n !== n) return;
      putMapOnTrack(map, { clear: true, flags: true });
      mapReady();
    },
    (err: Error) => {
      if (!race.on || race.n !== n) return;
      race.load = 'failed';
      race.loadErr = err.message;
      toast(`${err.message}: you'll watch this race`);
      raceEvents.changed();
    },
  );
}

/** A custom map has arrived once we hold as many lines as the host had. */
function checkCustomLoaded(): void {
  if (race.load === 'loading' && race.opts.map === CUSTOM_MAP && segs.size >= race.customLines) mapReady();
}

function mapReady(): void {
  race.load = 'ok';
  // Ours from now on: our own laps are counted against the flags we ride past.
  race.cpN = flags.cps.length;
  race.loaded.add(room.me as string);
  gameMsg({ k: 'rload', n: race.n, cc: race.cpN });
  game.saved = null;
  // Whatever phase we're in, its rules and our parked ride now fit the map.
  applyPhaseRules();
  spawn(game.vehicle, true);
  lookAtStart();
  raceEvents.changed();
}

function lookAtStart(): void {
  cam.x = flags.start.x;
  cam.y = flags.start.y - 40;
  cam.zoom = 1;
  cam.rot = 0;
  cam.follow = true;
}

// ---- Phases ---------------------------------------------------------------

/** Our progress: kept here, and sent to everyone. */
function setMyProgress(p: number): void {
  race.progress.set(room.me as string, p);
  gameMsg({ k: 'rcp', n: race.n, c: p });
  raceEvents.changed();
}

/**
 * Rode onto the finish line. It only counts after every checkpoint of the
 * lap (these maps end right behind the start); then it's the finish, or the
 * next lap: the checkpoints are to pass again, and a crash goes back to the
 * start, just past the line.
 */
function onFinishLine(): 'stop' | 'go-on' | 'not-yet' {
  const need = flags.cps.filter((c) => !race.passed.has(c.id)).length;
  if (need) {
    toast(`Not yet: ${need} checkpoint${need === 1 ? '' : 's'} to go`);
    return 'not-yet';
  }
  const { lap } = splitProgress(progressOf(room.me as string)), laps = raceLaps();
  if (lap >= laps) return 'stop';
  const now = performance.now(), lapTime = (now - race.lapAt) / 1000;
  race.lapAt = now;
  race.passed.clear();
  game.saved = null;
  setMyProgress(lap * gatesPerLap());
  toast(`${lap + 1 === laps ? 'Final lap!' : `Lap ${lap + 1} of ${laps}`} (lap ${lap} in ${clock(lapTime)})`);
  return 'go-on';
}

function onCheckpoint(id: string): void {
  if (race.passed.has(id) || !flags.cps.some((c) => c.id === id)) return;
  const { lap } = splitProgress(progressOf(room.me as string));
  race.passed.add(id);
  toast(`Checkpoint ${race.passed.size} of ${flags.cps.length}`);
  setMyProgress((lap - 1) * gatesPerLap() + race.passed.size);
}

function onFinish(ride: Ride): void {
  const t = r1(Math.max(0, (performance.now() - race.go) / 1000));
  race.done.set(room.me as string, t);
  race.progress.set(room.me as string, totalGates());
  flushClaims(); // what we took on the way counts: it must reach them before we're done
  gameMsg({ k: 'finish', t, v: ride.v, n: race.n, l: raceLaps() });
  applyPhaseRules(); // riding's over: watch
  raceEvents.changed();
}

/** Where a respawn puts us: the last checkpoint, or the start (none yet this lap). */
const backTo = (): string => (savedCheckpoint() ? 'your last checkpoint' : 'the start');

/** Fell off the world: no harm done in a race, just back to the last checkpoint (or the start). */
function onLost(): void {
  toast(`Fell off! Back to ${backTo()}`);
  spawn(game.vehicle, false, true);
}

function banner(kind: BannerKind): string {
  if (kind === 'finished') {
    const t = race.done.get(room.me as string);
    return `Finished ${ordinal(myPlace())}${typeof t === 'number' ? ` in ${clock(t)}` : ''}!<small>Watch the others from the bar below</small>`;
  }
  // Gave up (or the race moved on): nothing to respawn into.
  if (amDone() || race.phase !== 'race') return '';
  return `${kind === 'lost' ? 'Fell off!' : 'Crashed!'}<small>Press Space, tap, or <kbd>Enter</kbd>: back to ${backTo()}</small>`;
}

/** m:ss.s */
export const clock = (s: number): string => {
  const d = Math.round(s * 10); // tenths, rounded once, so 59.96 s reads 1:00.0
  return `${Math.floor(d / 600)}:${((d % 600) / 10).toFixed(1).padStart(4, '0')}`;
};

/** The rules for where the race is now, for us. */
function applyPhaseRules(): void {
  // The race's banner either way: once you're done, "ride again" would be wrong.
  const base = { draw: false, flags: false, lineTypes: false, objects: false, select: false, banner, coins: 'hide' } as const;
  const riding = race.phase === 'race' && inRace() && race.load === 'ok' && !amDone();
  if (riding) setRules({ ...base, ride: 'race', raceStart: race.go, onFinishLine, onCheckpoint, passed: () => race.passed, onFinish, onLost });
  else setRules({ ...base, ride: 'off' });
}

function enterPhase(ph: RacePhase): void {
  if (ph === 'race') {
    race.passed.clear();
    race.lapAt = race.go;
    game.saved = null;
  }
  applyPhaseRules();
  if (race.load === 'ok') {
    spawn(game.vehicle, true);
    if (ph !== 'results') lookAtStart();
  }
  if (ph === 'results') cam.follow = false;
}

/** Each frame: a custom map arriving, and setting off at "go". */
export function tickRace(): void {
  if (!race.on) return;
  checkCustomLoaded();
  if (race.phase !== 'race' || race.started === race.n || !inRace() || amDone() || race.load !== 'ok') return;
  if (performance.now() < race.go) return;
  race.started = race.n;
  spawn(game.vehicle, false);
}

// ---- Our own buttons ------------------------------------------------------

/** Stop riding (stuck, or had enough): counts as not finishing. */
export function giveUp(): void {
  if (!race.on || race.phase !== 'race' || !inRace() || amDone() || performance.now() < race.go) return;
  race.done.set(room.me as string, null);
  flushClaims();
  gameMsg({ k: 'out', n: race.n });
  applyPhaseRules();
  if (game.ride) game.ride.paused = true;
  raceEvents.changed();
}

// ---- Theirs ---------------------------------------------------------------

/** rload / rcp / finish / out from another player. True if the race took it. */
export function onRacePlayerMsg(from: string, d: Record<string, unknown>): boolean {
  // Another race's (or none): not ours, so a stray `finish` is handled as usual.
  if (!race.on || d.n !== race.n) return false;
  if (d.k === 'rload') {
    race.loaded.add(from);
    // Not having the map ourselves (yet, or at all): theirs says how many checkpoints.
    if (race.cpN < 0 && Number.isInteger(d.cc) && (d.cc as number) >= 0 && (d.cc as number) <= MAX_CPS) race.cpN = d.cc as number;
  } else if (!race.players.has(from) || race.phase !== 'race') return true;
  // Only the finish message passes the last gate. With no count yet (their
  // `rload` comes first, so rarely) there's nothing to check it by: skip it.
  else if (d.k === 'rcp' && Number.isInteger(d.c)) {
    if (race.cpN >= 0) race.progress.set(from, Math.max(progressOf(from), Math.min(d.c as number, totalGates() - 1)));
  } else if (d.k === 'finish' && !race.done.has(from) && typeof d.t === 'number' && Number.isFinite(d.t)) {
    // Every lap first: their own build counts them (an old one would stop
    // after one, and says nothing of laps). Not checked against the gates we
    // have for them: a missed `rcp` must never lose a real finish.
    // One lap is the race on a map without checkpoints (or we don't know yet that it's one).
    if (race.opts.laps > 1 && d.l !== race.opts.laps && !(d.l === 1 && race.cpN <= 0)) return true;
    // No faster than the time since "go" (plus a little for the trip).
    race.done.set(from, Math.min(Math.max(0, d.t), r1((performance.now() - race.go) / 1000 + 2)));
    race.progress.set(from, totalGates());
    const place = raceFinishers().findIndex(([id]) => id === from);
    toast(`${nameOf(from)} finished ${ordinal(place + 1)} (${clock(d.t)})`);
  } else if (d.k === 'out' && !race.done.has(from)) {
    race.done.set(from, null);
    toast(`${nameOf(from)} gave up`);
  }
  raceEvents.changed();
  return true;
}

/** Someone left the room. */
export function onRaceLeave(id: string): void {
  if (!race.on) return;
  race.players.delete(id);
  race.loaded.delete(id);
  if (race.follow === id) race.follow = null;
  raceEvents.changed();
}

// ---- Host -----------------------------------------------------------------

const everyone = (): string[] => [room.me as string, ...[...room.peers].filter(([, p]) => !p.away).map(([id]) => id)];

/** As host: a new race with these options. */
export function startRace(opts: RaceOpts): void {
  if (!isHost()) return;
  const o = sanitizeRaceOpts(opts);
  if (!o.map) return; // no map picked yet
  // A number nobody else will have used, even across a host hand-over.
  let n = race.n;
  while (n === race.n) n = 1 + Math.floor(Math.random() * 2 ** 30);
  race.on = false;
  race.n = 0;
  race.phase = 'load';
  race.players = new Set(everyone());
  race.deadline = performance.now() + LOAD_MS;
  race.customLines = o.map === CUSTOM_MAP ? segs.size : 0;
  // A custom map's flags are already here; a listed map's we learn once it's loaded.
  race.cpN = o.map === CUSTOM_MAP ? flags.cps.length : -1;
  race.opts = o;
  // The last race's results must not go out with the new one.
  race.done = new Map();
  race.progress = new Map();
  const w = { ...wire(), n };
  // Sent before we apply it: applying can send our own `rload` at once (a
  // custom map is already here), and that must not reach anyone ahead of the race.
  gameMsg(w);
  applyRace(w);
}

function hostTick(): void {
  if (!race.on || !isHost()) return;
  const now = performance.now(), here = racers();
  if (race.phase === 'load') {
    if (now >= race.deadline || here.every((id) => race.loaded.has(id))) {
      // Whoever couldn't load the map watches.
      race.players = new Set(here.filter((id) => race.loaded.has(id)));
      race.phase = 'race';
      race.go = now + GO_DELAY;
      race.deadline = race.go + race.opts.limitS * 1000;
      publish();
    }
  } else if (race.phase === 'race') {
    if (now >= race.deadline || (now >= race.go && here.every((id) => race.done.has(id)))) endRace();
  }
}

/** As host: stop the race now and show the results. */
export function endRace(): void {
  if (!race.on || !isHost() || race.phase !== 'race') return;
  race.phase = 'results';
  race.deadline = performance.now();
  publish();
}

/**
 * Leaving the race (back to a menu). A built-in map comes off the track:
 * nobody needs it any more, and it would otherwise go to every newcomer as
 * megabytes of lines. A custom map stays, to race again or ride.
 */
export function stopRace(): void {
  if (!race.on) return;
  clearClaims();
  if (raceOwnsTrack()) { clearSegs(); resetFlags(); game.saved = null; }
  race.on = false;
  race.entered = '';
  race.follow = null;
  race.load = 'idle';
  setContent(null);
}

// ---- Spectating -----------------------------------------------------------

/** Riders still going, other than us: who we can watch. */
export const raceWatchable = (): string[] => racers().filter((id) => id !== room.me && !race.done.has(id));

/** Watch the next (or previous) rider. */
export function cycleFollow(step: number): void {
  const list = raceWatchable();
  if (!list.length) return;
  const i = race.follow ? list.indexOf(race.follow) : -1;
  race.follow = list[(i + step + list.length) % list.length];
  cam.follow = true;
  raceEvents.changed();
}

/** Where the camera looks while we watch, or null to leave it be. */
export function raceSpectateTarget(): Vec | null {
  if (!raceSpectating()) return null;
  const list = raceWatchable();
  if (race.follow === null || !list.includes(race.follow)) race.follow = list[0] ?? null;
  const snaps = race.follow ? room.peers.get(race.follow)?.ghost?.snaps : null;
  const s = snaps?.[snaps.length - 1];
  if (!s || s.p.length < 4) return null;
  return { x: (s.p[0] + s.p[2]) / 2, y: (s.p[1] + s.p[3]) / 2 };
}

/** For the HUD: seconds to "go" while counting down, else left of the time limit. */
export function raceLeft(): number {
  const now = performance.now();
  return Math.max(0, ((race.phase === 'race' && now < race.go ? race.go : race.deadline) - now) / 1000);
}

export function initRace(): void {
  setInterval(hostTick, 200);
}
