// Which screen the room is on. The host picks; everyone follows. The socket
// carries just the screen's name ("main-menu:1", "versus:maps", ...), the
// versus options the host is setting, and which button the host's pointer is
// over, so everyone sees the host choosing.
//
//   menu {m, o, r, h}   host → everyone: screen, versus options, race options,
//                       hovered button id (or null)
import { clearAll } from '../editor/editor';
import { game, spawn } from '../game/ride';
import { setHeld } from '../game/pickups';
import { clearClaims } from '../net/claims';
import { gameMsg } from '../net/socket';
import { room } from '../state';
import { flagsMsg, resetFlags } from '../track/flags';
import { CUSTOM_MAP, listing, prefetchMap, refreshListing } from '../maps/library';
import { DEFAULT_RACE_OPTS, race, raceEvents, sanitizeRaceOpts, startRace, stopRace, type RaceOpts } from './race';
import { setRules } from './rules';
import { DEFAULT_OPTS, isHost, sanitizeOpts, startMatch, stopVersus, vs, vsEvents, type VsOpts } from './versus';

export type Screen =
  /** Waiting for the host to say where the room is. */
  | 'join'
  | 'main-menu:1'
  | 'versus:maps'
  /** The map list with the settings (rounds, ink, times) open over it. */
  | 'versus:settings'
  /** The host is opening a map file. */
  | 'load-map'
  | 'freedraw'
  | 'versus'
  /** The grid of line types, objects, collectables and items a versus match leaves out. */
  | 'versus:content'
  /** Race: the host picks a map (or loads a custom one). */
  | 'race:maps'
  /** The same grid for a race. */
  | 'race:content'
  | 'race';

const SCREENS: Screen[] = ['join', 'main-menu:1', 'versus:maps', 'versus:settings', 'versus:content', 'load-map', 'freedraw', 'versus', 'race:maps', 'race:content', 'race'];

/** The versus and race pickers' screens (a sub-screen keeps the picker's listing). */
export const isVersusPicker = (s: Screen): boolean => s === 'versus:maps' || s === 'versus:settings' || s === 'versus:content';
export const isRacePicker = (s: Screen): boolean => s === 'race:maps' || s === 'race:content';

/** Screens where a game is on (everything else is a menu card). */
const GAME_SCREENS: Screen[] = ['freedraw', 'versus', 'race'];

export const isMenuScreen = (s: Screen): boolean => !GAME_SCREENS.includes(s);

export const menu = {
  screen: 'join' as Screen,
  /** The button the host is pointing at, by id. */
  hover: null as string | null,
  /** Versus options as the host is setting them. */
  opts: { ...DEFAULT_OPTS } as VsOpts,
  /** Race options as the host is setting them. */
  race: { ...DEFAULT_RACE_OPTS } as RaceOpts,
};

/** The UI redraws when the screen, options or hover change. */
export const menuEvents = { changed: (): void => {}, hover: (): void => {} };

const menuMsg = (): { k: 'menu'; m: Screen; o: VsOpts; r: RaceOpts; h: string | null } => ({ k: 'menu', m: menu.screen, o: menu.opts, r: menu.race, h: menu.hover });

/** Our screen, to one player (a newcomer) or everyone. */
export function sendMenu(to?: string): void {
  gameMsg(menuMsg(), to);
}

/** Show a screen here: rules, the parked ride, the layout. */
export function applyScreen(s: Screen): void {
  const prev = menu.screen;
  menu.screen = s;
  if (s !== prev) { menu.hover = null; setHeld(null); clearClaims(); } // a new screen: empty hands, everything back
  if (s !== 'versus' && vs.on) stopVersus();
  if (s !== 'race' && race.on) stopRace();
  // The map pickers list the maps afresh each time they open, and start on the chosen one.
  if (isRacePicker(s) && !isRacePicker(prev)) { refreshListing('races'); prefetchMap('races', menu.race.map); }
  if (isVersusPicker(s) && !isVersusPicker(prev)) {
    refreshListing('versus');
    prefetchMap('versus', menu.opts.map);
  }
  if (isMenuScreen(s)) {
    setRules({ draw: false, flags: false, lineTypes: false, ride: 'off' });
    if (s !== prev || !game.ride) spawn(game.vehicle, true);
  } else if (s === 'freedraw') {
    setRules({});
    if (s !== prev) spawn(game.vehicle, true);
  } else if (s === 'race') {
    // Before its first `race` arrives: nothing to do yet (the race sets its own rules).
    if (!race.on) setRules({ draw: false, flags: false, ride: 'off' });
  } else if (!vs.on) {
    // Versus, before its first `vs` arrives: nothing to do yet.
    setRules({ draw: false, flags: false, ride: 'off' });
  }
  menuEvents.changed();
}

/** As host: go to a screen, here and for everyone. */
export function go(s: Screen): void {
  if (!isHost()) return;
  applyScreen(s);
  sendMenu();
}

/** As host: change a versus option. */
export function setOpt<K extends keyof VsOpts>(k: K, v: VsOpts[K]): void {
  if (!isHost()) return;
  menu.opts = sanitizeOpts({ ...menu.opts, [k]: v });
  if (k === 'map') prefetchMap('versus', menu.opts.map);
  sendMenu();
  menuEvents.changed();
}

/** As host: change a race option. */
export function setRaceOpt<K extends keyof RaceOpts>(k: K, v: RaceOpts[K]): void {
  if (!isHost()) return;
  menu.race = sanitizeRaceOpts({ ...menu.race, [k]: v });
  if (k === 'map') prefetchMap('races', menu.race.map);
  sendMenu();
  menuEvents.changed();
}

let hoverSent = 0;
let hoverTimer: ReturnType<typeof setTimeout> | undefined;

/** As host: the pointer moved onto a button (or off, with null). At most ~10 a second. */
export function setHover(id: string | null): void {
  if (!isHost() || menu.hover === id) return;
  menu.hover = id;
  clearTimeout(hoverTimer);
  const wait = 100 - (performance.now() - hoverSent);
  const send = (): void => { hoverSent = performance.now(); sendMenu(); };
  if (wait <= 0) send(); else hoverTimer = setTimeout(send, wait);
}

/** A `menu` from the host. */
export function onMenuMsg(from: string, d: Record<string, unknown>): void {
  if (from !== room.host || !SCREENS.includes(d.m as Screen)) return;
  const o = sanitizeOpts(d.o);
  if (o.map !== menu.opts.map && isVersusPicker(d.m as Screen)) prefetchMap('versus', o.map);
  menu.opts = o;
  const r = sanitizeRaceOpts(d.r);
  if (r.map !== menu.race.map && isRacePicker(d.m as Screen)) prefetchMap('races', r.map);
  menu.race = r;
  const h = typeof d.h === 'string' && d.h.length < 100 ? d.h : null;
  if (d.m !== menu.screen) { applyScreen(d.m as Screen); menu.hover = h; menuEvents.hover(); return; }
  if (h !== menu.hover) { menu.hover = h; menuEvents.hover(); }
  menuEvents.changed();
}

// ---- The host's choices ---------------------------------------------------

/** Free draw on a blank canvas: clear every line and flag, for everyone. */
export function chooseFreeDraw(): void {
  if (!isHost()) return;
  clearAll();
  resetFlags();
  gameMsg(flagsMsg());
  go('freedraw');
}

export function chooseVersusStart(): void {
  if (!isHost()) return;
  menu.screen = 'versus';
  sendMenu();
  startMatch(menu.opts);
}

export function chooseRaceStart(): void {
  if (!isHost() || !menu.race.map) return; // no map picked: nothing to race
  menu.screen = 'race';
  sendMenu();
  startRace(menu.race);
}

/** We arrived in a room (not a resume): the host opens the menu; others wait to hear where it is. */
export function arrive(): void {
  applyScreen(isHost() ? 'main-menu:1' : 'join');
}

/** We just became host. If we were still waiting to hear the screen, nobody will tell us: open the menu. */
export function becameHost(): void {
  if (menu.screen === 'join') go('main-menu:1');
  else pickListedDefault();
}

/**
 * As host, once the race maps are listed: no map picked, or one that isn't
 * there any more, becomes the first listed (a custom map stays).
 */
export function pickListedDefault(): void {
  if (!isHost() || menu.screen !== 'race:maps') return;
  const l = listing('races'), id = menu.race.map;
  if (l.state !== 'ok' || id === CUSTOM_MAP || l.maps.some((m) => m.id === id)) return;
  const first = l.maps[0]?.id ?? '';
  if (first !== id) setRaceOpt('map', first);
}

export function initMenu(): void {
  // A `vs` can arrive before (or without) the `menu` that says "versus".
  vsEvents.enterVersus = () => { if (menu.screen !== 'versus') applyScreen('versus'); };
  raceEvents.enterRace = () => { if (menu.screen !== 'race') applyScreen('race'); };
}
