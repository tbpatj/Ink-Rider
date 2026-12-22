// The menu card. Everyone sees the same screen; only the host's clicks count.
// Each button has a data-mid id: the host's pointer over one is sent as the
// menu's hover, and everyone else sees that button outlined.
import { $ } from '../dom';
import { MAPS, type BuiltinMap } from '../maps';
import { CUSTOM_MAP, hasStartAndFinish, libraryEvents, listing, mapStatus, thumbEvents, thumbUrl, type MapKind } from '../maps/library';
import { sync } from '../net/sync';
import { RACE_CHOICES } from '../mode/race';
import { flags } from '../track/flags';
import { segs } from '../track/track';
import { iconSvg, objIconHtml } from './icons';
import { contentName, FILTER_LINE_TYPES, type ContentOpts } from '../track/content';
import { LINE_TYPES, type LineTypeId } from '../track/lineTypes';
import { OBJ_INFO, OBJ_KINDS, type ObjKind } from '../track/objects';
import { chooseFreeDraw, chooseRaceStart, chooseVersusStart, go, menu, menuEvents, pickListedDefault, setHover, setOpt, setRaceOpt } from '../mode/menu';
import { isHost, VS_CHOICES, vsEvents } from '../mode/versus';
import { nameOf, room } from '../state';
import { layout } from './layout';
import { openMapDialog } from './mapDialog';
import { renderPicker } from './picker';
import { syncVsUi } from './versusUi';
import { isChoiceKey } from '../util/opts';

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);


const hostName = (): string => (isHost() ? 'You' : esc(nameOf(room.host)));

function mainMenu(): string {
  return `<h2>Ink Rider</h2>
    <p class="who">${isHost() ? 'You\'re the host: pick a game.' : `${hostName()} is picking a game…`}</p>
    <div class="modes">
      <button data-mid="versus" class="big"><b>Versus</b><small>Draw with a little ink, then race to the finish. Rounds of points.</small></button>
      <button data-mid="race"><b>Race</b><small>Ride a big map against everyone, every checkpoint to the finish. No drawing.</small></button>
      <button data-mid="free"><b>Free draw</b><small>A blank canvas: draw together and ride</small></button>
      <button data-mid="load"><b>Load a map</b><small>Open a map file, then ride it in free draw</small></button>
    </div>
    <p class="hint">Pick your vehicle in the box ${matchMedia('(max-width:720px), (max-height:500px)').matches ? 'below' : 'at the top right'} (or press V).</p>`;
}

/** An option picked from a list: its key, label, a line on what it does, how a value reads. */
type OptRow<K extends string> = [k: K, label: string, note: string, fmt: (v: number) => string];

const mins = (s: number): string => `${s / 60} min`;

/** Versus: the Rounds row under the maps. */
const VS_ROUNDS: OptRow<'rounds'> = ['rounds', 'Rounds', 'At most; the match can end sooner', String];
/** Versus: the settings behind the cog. */
const SETTINGS: OptRow<Exclude<keyof typeof VS_CHOICES, 'rounds'>>[] = [
  ['win', 'Points to win', 'First to this many wins, even before the last round', String],
  ['ink', 'Ink per round', 'How much line each player can draw or erase', (v) => `${v}`],
  ['drawS', 'Drawing time', 'How long everyone has to draw', (v) => `${v}s`],
  ['raceS', 'Race time limit', 'The round ends after this, finished or not', mins],
];
/** Race: the rows under the maps. */
const RACE_ROWS: OptRow<keyof typeof RACE_CHOICES>[] = [
  ['laps', 'Laps', 'Every checkpoint, then the finish, each lap', String],
  ['limitS', 'Time limit', 'The race ends after this, finished or not', mins],
];

/**
 * A label and a row of choices, one picked (a segmented control). Its
 * buttons are `opt:k:v` (versus) or `ropt:k:v` (race); see act().
 */
function optRow<K extends string>(p: 'opt' | 'ropt', choices: Record<K, readonly number[]>, now: Record<K, number>, [k, label, note, fmt]: OptRow<K>, cls = ''): string {
  const seg = choices[k].map((v) => `<button data-mid="${p}:${k}:${v}" class="${now[k] === v ? 'on' : ''}">${fmt(v)}</button>`).join('');
  return `<div class="setRow${cls ? ` ${cls}` : ''}"><div class="setLabel"><b>${label}</b><small>${note}</small></div><div class="seg">${seg}</div></div>`;
}
const vsRow = <K extends keyof typeof VS_CHOICES>(r: OptRow<K>, cls = ''): string => optRow('opt', VS_CHOICES, menu.opts, r, cls);
const raceRow = <K extends keyof typeof RACE_CHOICES>(r: OptRow<K>, cls = ''): string => optRow('ropt', RACE_CHOICES, menu.race, r, cls);

/**
 * Usable items on or off, and the way into the grid: one row for versus
 * (p '') and race (p 'r'), whose ids differ by that prefix.
 */
function contentRow(c: ContentOpts, p: '' | 'r', inGrid = false): string {
  const n = c.off.length;
  return `<div class="setRow${inGrid ? ' rounds' : ''}"><div class="setLabel"><b>Usable items</b><small>Bombs, lasers, boosts… Off takes them off the track too</small></div>
      <div class="seg"><button data-mid="${p}citems:1" class="${c.items ? 'on' : ''}">On</button><button data-mid="${p}citems:0" class="${c.items ? '' : 'on'}">Off</button></div>
      ${inGrid ? '' : `<button data-mid="${p}content" class="choose">${iconSvg('dots')}<span>Choose what's in play${n ? ` · ${n} off` : ''}</span></button>`}</div>`;
}

const CONTENT_SECTIONS: [string, string[]][] = [
  ['Line types', FILTER_LINE_TYPES.map((t) => `l:${t}`)],
  ['Objects', OBJ_KINDS.filter((k) => OBJ_INFO[k].cat === 'object')],
  ['Collectables', OBJ_KINDS.filter((k) => OBJ_INFO[k].cat === 'collectable')],
  ['Usable items', OBJ_KINDS.filter((k) => OBJ_INFO[k].cat === 'item')],
];

/** A grid tile's picture: a line type's colour, or the object's icon. */
function contentPic(id: string): string {
  if (id.startsWith('l:')) return `<i class="swatch" style="background:${LINE_TYPES[id.slice(2) as LineTypeId].color}"></i>`;
  return objIconHtml(OBJ_INFO[id as ObjKind]);
}

/** The grid: tick off what this match leaves out. Maps are kept as they are; what's off just isn't in play. */
function contentGrid(c: ContentOpts, p: '' | 'r'): string {
  const what = p ? 'race' : 'match';
  const sections = CONTENT_SECTIONS.map(([title, ids]) => {
    const itemsOff = title === 'Usable items' && !c.items;
    const tiles = ids.map((id) => {
      const on = !c.off.includes(id) && !itemsOff;
      return `<button data-mid="${p}cnt:${id}" class="${on ? 'on' : ''}"${itemsOff ? ' disabled' : ''} aria-pressed="${on}">${contentPic(id)}<span>${esc(contentName(id))}</span></button>`;
    }).join('');
    return `<h3>${title}${itemsOff ? ' <small>(usable items are off)</small>' : ''}</h3><div class="contentGrid">${tiles}</div>`;
  }).join('');
  const back = p ? 'rcontentdone' : 'contentdone';
  return `<h2>What's in play</h2>
    <p>${isHost() ? `Untick anything this ${what} should leave out. Lines of a type that's off ride as plain track; objects that are off sit still and do nothing.` : `${hostName()} is choosing what's in play…`}</p>
    ${contentRow(c, p, true)}
    ${sections}
    <div class="row"><button data-mid="${p}call">Everything on</button><button data-mid="${back}" class="on">Done</button></div>`;
}

function settingsPanel(): string {
  const rows = SETTINGS.map((r) => vsRow(r)).join('') + contentRow(menu.opts, '');
  return `<div class="vsSettings panel" role="dialog" aria-label="Versus settings">
      <div class="setHead"><b>Settings</b><button data-mid="settings" class="setClose" aria-label="Close settings">✕</button></div>
      ${rows}
      <p class="setFoot">1st place gets 10 points, 2nd 9, and so on (never under 5). Fall off and you're out for the round; crash and you respawn. Lines stay from round to round.</p>
    </div>`;
}

/** A map file's picture: only the .png is loaded, and it drops into place when it arrives. */
function thumb(path: string | null): string {
  if (!path) return `<span class="thumb ph">${iconSvg('dots')}</span>`;
  const url = thumbUrl(path);
  return `<span class="thumb"><img data-path="${esc(path)}"${url ? ` src="${url}"` : ''} alt="" draggable="false"></span>`;
}

/** The tiles for the maps listed in a kind's folder, plus how the listing went. */
function listedTiles(kind: MapKind, picked: string, mid: string): { tiles: string; note: string } {
  const l = listing(kind);
  const tiles = l.maps.map((m) => `<button data-mid="${mid}:${esc(m.id)}" class="${picked === m.id ? 'on' : ''}">
      ${thumb(m.thumb)}<b>${esc(m.name)}</b></button>`).join('');
  const where = `resources/ink-rider/maps/${kind}`;
  const note = l.state === 'failed' ? `<p class="warn">Couldn't list the maps in ${where} (${esc(l.error)}).</p>`
    : l.state === 'loading' && !l.maps.length ? '<p class="note">Looking for maps…</p>'
    : l.state === 'ok' && !l.maps.length ? `<p class="note">No maps in ${where} yet: add <code>name.json</code> with <code>name.png</code>.</p>`
    : '';
  return { tiles, note };
}

/** The custom map tile: the track the room has, or open the map card to load one. */
function customTile(mid: string, on: boolean): string {
  const n = segs.size;
  return `<button data-mid="${mid}" class="custom${on ? ' on' : ''}">
      <span class="thumb ph">${iconSvg('dots')}</span><b>Custom map</b>
      <small>${n ? `The track in the room now (${n} lines). Load a map file to change it.` : 'Open a map file (or paste one) and load it for everyone'}</small></button>`;
}

/**
 * Can versus start on the picked map? It needs a start and a finish flag, so
 * a file map must have arrived (the host fetches it as it's picked) to check.
 */
export function versusStartCheck(): { ok: boolean; note: string } {
  const id = menu.opts.map;
  if (MAPS.some((m) => m.id === id)) return { ok: true, note: '' };
  if (id === CUSTOM_MAP) {
    if (!segs.size) return { ok: false, note: '' };
    if (!flags.finish) return { ok: false, note: 'This track has no finish flag: a versus map needs a start and a finish. Add one in free draw.' };
    if (performance.now() < sync.sendingUntil) return { ok: false, note: 'Sending the map to everyone…' };
    return { ok: true, note: '' };
  }
  const st = mapStatus('versus', id);
  if (!st) return { ok: false, note: 'Loading the map…' };
  if ('error' in st) return { ok: false, note: `${st.error}.` };
  if (!hasStartAndFinish(st.map.flags)) return { ok: false, note: 'This map has no start or finish flag: a versus map needs both.' };
  return { ok: true, note: '' };
}

function versusMaps(settingsOpen: boolean): string {
  const o = menu.opts;
  const builtin = MAPS.map((m) => `<button data-mid="map:${m.id}" class="${o.map === m.id ? 'on' : ''}"><span class="thumb"><canvas data-thumb="${m.id}"></canvas></span><b>${esc(m.name)}</b><small>${esc(m.blurb)}</small></button>`).join('');
  const { tiles, note } = listedTiles('versus', o.map, 'map');
  const check = versusStartCheck();
  // A custom map still going out to everyone: look again once it has.
  if (check.note && performance.now() < sync.sendingUntil) setTimeout(renderMenu, sync.sendingUntil - performance.now() + 50);
  const warn = check.note ? `<p class="${check.ok ? 'note' : 'warn'}">${esc(check.note)}</p>` : '';
  return `<button data-mid="settings" class="cog${settingsOpen ? ' open' : ''}" title="Ink and time limits" aria-expanded="${settingsOpen}">${iconSvg('cog')}<span>Settings</span></button>
    <h2>Versus</h2>
    <p>${isHost() ? 'Pick a map.' : `${hostName()} is picking a map…`}</p>
    <div class="maps files">${builtin}${tiles}${customTile('vcustom', o.map === CUSTOM_MAP)}</div>
    ${note}
    ${vsRow(VS_ROUNDS, 'rounds')}
    <p class="summary">First to ${o.win} points · ${o.ink} ink a round · ${o.drawS}s to draw · ${mins(o.raceS)} races</p>
    ${warn}
    <div class="row"><button data-mid="back">Back</button>${o.map === CUSTOM_MAP ? '<button data-mid="openmap">Load a map file</button>' : ''}<button data-mid="start" class="on"${check.ok ? '' : ' disabled'}>Start</button></div>
    ${settingsOpen ? settingsPanel() : ''}`;
}

function raceMaps(): string {
  const o = menu.race, n = segs.size;
  const laps = o.map === CUSTOM_MAP && !flags.cps.length ? 1 : o.laps; // as raceLaps (mode/race.ts)
  const { tiles, note } = listedTiles('races', o.map, 'rmap');
  const st = o.map && o.map !== CUSTOM_MAP ? mapStatus('races', o.map) : null;
  const warn = o.map === CUSTOM_MAP && n > 0 && !flags.finish ? '<p class="warn">This track has no finish flag: the race ends on the time limit.</p>'
    : st && 'error' in st ? `<p class="warn">${esc(st.error)}.</p>` : '';
  const canStart = o.map === CUSTOM_MAP ? n > 0 : !!o.map && !(st && 'error' in st);
  return `<h2>Race</h2>
    <p>${isHost() ? 'Pick a map. Everyone rides it at once: every checkpoint, then the finish, for each lap.' : `${hostName()} is picking a map…`}</p>
    <div class="maps files">${tiles}${customTile('rcustom', o.map === CUSTOM_MAP)}</div>
    ${note}
    ${RACE_ROWS.map((r) => raceRow(r, 'rounds')).join('')}
    <p class="summary">${laps} lap${laps === 1 ? '' : 's'}${laps < o.laps ? ' (more need checkpoints on the map)' : ''} · ${mins(o.limitS)} limit</p>
    ${contentRow(o, 'r')}
    ${warn}
    <div class="row"><button data-mid="back">Back</button>${o.map === CUSTOM_MAP ? '<button data-mid="openmap">Load a map file</button>' : ''}<button data-mid="rstart" class="on"${canStart ? '' : ' disabled'}>Start</button></div>`;
}

function loadMap(): string {
  return isHost()
    ? `<h2>Load a map</h2><p>Paste a map or open a file in the map card, then load it for everyone.</p>
       <div class="row"><button data-mid="back">Back</button><button data-mid="openmap" class="on">Open the map card</button></div>`
    : `<h2>Load a map</h2><p>${hostName()} is choosing a map…</p>`;
}

/** A map's lines, small. */
function drawThumb(c: HTMLCanvasElement, m: BuiltinMap): void {
  const dpr = window.devicePixelRatio || 1, w = c.clientWidth || 180, h = c.clientHeight || 100;
  c.width = w * dpr; c.height = h * dpr;
  const g = c.getContext('2d')!;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [ax, ay, bx, by] of m.lines) { x0 = Math.min(x0, ax, bx); x1 = Math.max(x1, ax, bx); y0 = Math.min(y0, ay, by); y1 = Math.max(y1, ay, by); }
  const k = Math.min((w - 16) / (x1 - x0), (h - 16) / (y1 - y0));
  g.setTransform(dpr * k, 0, 0, dpr * k, dpr * (w / 2 - k * (x0 + x1) / 2), dpr * (h / 2 - k * (y0 + y1) / 2));
  g.lineCap = 'round'; g.lineWidth = 3 / k; g.strokeStyle = '#111';
  g.beginPath();
  for (const [ax, ay, bx, by] of m.lines) { g.moveTo(ax, ay); g.lineTo(bx, by); }
  g.stroke();
  for (const [f, col] of [[m.start, '#16a34a'], [m.finish, '#111']] as const) {
    g.fillStyle = col;
    g.beginPath(); g.arc(f.x, f.y - 6 / k, 5 / k, 0, Math.PI * 2); g.fill();
  }
}

let shown = '';

export function renderMenu(): void {
  const s = menu.screen, card = $('menuCard');
  if (s === 'load-map' && shown !== 'load-map' && isHost()) openMapDialog();
  shown = s;
  if ($('menu').hidden) return;
  card.classList.toggle('remote', !isHost());
  card.innerHTML = s === 'main-menu:1' ? mainMenu() : s === 'versus:maps' || s === 'versus:settings' ? versusMaps(s === 'versus:settings') : s === 'load-map' ? loadMap()
    : s === 'race:maps' ? raceMaps()
    : s === 'versus:content' ? contentGrid(menu.opts, '')
    : s === 'race:content' ? contentGrid(menu.race, 'r')
    : '<h2>Ink Rider</h2><p>Joining… waiting for the host.</p>';
  for (const c of card.querySelectorAll<HTMLCanvasElement>('canvas[data-thumb]')) {
    const m = MAPS.find((x) => x.id === c.dataset.thumb);
    if (m) drawThumb(c, m);
  }
  markHover();
}

/** Outline the button the host points at (for everyone but the host). */
export function markHover(): void {
  for (const el of $('menuCard').querySelectorAll<HTMLElement>('[data-mid]')) el.classList.toggle('hl', !isHost() && el.dataset.mid === menu.hover);
}

/** Switch one content id on or off in a list of what's off. */
const flip = (off: string[], id: string): string[] => (off.includes(id) ? off.filter((x) => x !== id) : [...off, id]);

function act(mid: string): void {
  if (!isHost()) return;
  const [a, b, c] = mid.split(':');
  const rest = mid.slice(a.length + 1); // a content id may have a colon of its own
  if (a === 'citems') return setOpt('items', b === '1');
  if (a === 'rcitems') return setRaceOpt('items', b === '1');
  if (a === 'cnt') return setOpt('off', flip(menu.opts.off, rest));
  if (a === 'rcnt') return setRaceOpt('off', flip(menu.race.off, rest));
  if (a === 'call') { setOpt('items', true); return setOpt('off', []); }
  if (a === 'rcall') { setRaceOpt('items', true); return setRaceOpt('off', []); }
  if (a === 'content') return go('versus:content');
  if (a === 'rcontent') return go('race:content');
  if (a === 'contentdone') return go('versus:settings');
  if (a === 'rcontentdone') return go('race:maps');
  if (a === 'versus') go('versus:maps');
  else if (a === 'free') chooseFreeDraw();
  else if (a === 'race') go('race:maps');
  else if (a === 'rmap') setRaceOpt('map', b);
  // The custom tile: race the track the room has, or load one if there is none.
  else if (a === 'rcustom') { if (segs.size) setRaceOpt('map', CUSTOM_MAP); else openMapDialog(); }
  else if (a === 'ropt' && isChoiceKey(RACE_CHOICES, b)) setRaceOpt(b, Number(c));
  else if (a === 'rstart') chooseRaceStart();
  else if (a === 'load') go('load-map');
  else if (a === 'settings') go(menu.screen === 'versus:settings' ? 'versus:maps' : 'versus:settings');
  else if (a === 'back') go('main-menu:1');
  else if (a === 'start') { if (versusStartCheck().ok) chooseVersusStart(); }
  // The custom tile: play the track the room has, or load one if there is none.
  else if (a === 'vcustom') { if (segs.size) setOpt('map', CUSTOM_MAP); else openMapDialog(); }
  else if (a === 'openmap') openMapDialog();
  else if (a === 'map') setOpt('map', b);
  else if (a === 'opt' && isChoiceKey(VS_CHOICES, b)) setOpt(b, Number(c));
}

export function initMenuUi(): void {
  const card = $('menuCard');
  card.addEventListener('click', (e) => {
    const el = (e.target as Element).closest<HTMLElement>('[data-mid]');
    if (el?.dataset.mid) act(el.dataset.mid);
  });
  card.addEventListener('pointerover', (e) => {
    const el = (e.target as Element).closest<HTMLElement>('[data-mid]');
    setHover(el?.dataset.mid ?? null);
  });
  card.addEventListener('pointerleave', () => setHover(null));
  menuEvents.changed = () => { layout(); renderMenu(); renderPicker(); };
  menuEvents.hover = markHover;
  // A listing or a map arrived: redraw the card (and, as host, pick a listed race map if none is).
  libraryEvents.changed = () => { pickListedDefault(); renderMenu(); };
  // A picture arrived: just put it in its tile, so a tap or scroll in progress isn't lost.
  thumbEvents.loaded = (path, url) => {
    for (const img of $('menuCard').querySelectorAll<HTMLImageElement>('img[data-path]')) if (img.dataset.path === path) img.src = url;
  };
  vsEvents.changed = () => { layout(); syncVsUi(true); };
}

