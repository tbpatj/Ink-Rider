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
import { iconSvg } from './icons';
import { chooseFreeDraw, chooseRaceStart, chooseVersusStart, go, menu, menuEvents, pickListedDefault, setHover, setOpt, setRaceOpt } from '../mode/menu';
import { isHost, VS_CHOICES, vsEvents, type VsOpts } from '../mode/versus';
import { nameOf, room } from '../state';
import { layout } from './layout';
import { openMapDialog } from './mapDialog';
import { renderPicker } from './picker';
import { syncVsUi } from './versusUi';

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

/** The settings behind the cog: label, a line on what it does, how a value reads. */
const SETTINGS: [Exclude<keyof VsOpts, 'map' | 'rounds'>, string, string, (v: number) => string][] = [
  ['win', 'Points to win', 'First to this many wins, even before the last round', String],
  ['ink', 'Ink per round', 'How much line each player can draw or erase', (v) => `${v}`],
  ['drawS', 'Drawing time', 'How long everyone has to draw', (v) => `${v}s`],
  ['raceS', 'Race time limit', 'The round ends after this, finished or not', (v) => `${v / 60} min`],
];

/** A row of choices, one picked: a segmented control. */
const seg = (k: Exclude<keyof VsOpts, 'map'>, fmt: (v: number) => string): string =>
  `<div class="seg">${(VS_CHOICES[k] as readonly number[]).map((v) =>
    `<button data-mid="opt:${k}:${v}" class="${menu.opts[k] === v ? 'on' : ''}">${fmt(v)}</button>`).join('')}</div>`;

function settingsPanel(): string {
  const rows = SETTINGS.map(([k, label, note, fmt]) =>
    `<div class="setRow"><div class="setLabel"><b>${label}</b><small>${note}</small></div>${seg(k, fmt)}</div>`).join('');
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
    <div class="setRow rounds"><div class="setLabel"><b>Rounds</b><small>At most; the match can end sooner</small></div>${seg('rounds', String)}</div>
    <p class="summary">First to ${o.win} points · ${o.ink} ink a round · ${o.drawS}s to draw · ${o.raceS / 60} min races</p>
    ${warn}
    <div class="row"><button data-mid="back">Back</button>${o.map === CUSTOM_MAP ? '<button data-mid="openmap">Load a map file</button>' : ''}<button data-mid="start" class="on"${check.ok ? '' : ' disabled'}>Start</button></div>
    ${settingsOpen ? settingsPanel() : ''}`;
}

const mins = (s: number): string => `${s / 60} min`;

function raceMaps(): string {
  const o = menu.race, n = segs.size;
  const { tiles, note } = listedTiles('races', o.map, 'rmap');
  const st = o.map && o.map !== CUSTOM_MAP ? mapStatus('races', o.map) : null;
  const warn = o.map === CUSTOM_MAP && n > 0 && !flags.finish ? '<p class="warn">This track has no finish flag: the race ends on the time limit.</p>'
    : st && 'error' in st ? `<p class="warn">${esc(st.error)}.</p>` : '';
  const canStart = o.map === CUSTOM_MAP ? n > 0 : !!o.map && !(st && 'error' in st);
  return `<h2>Race</h2>
    <p>${isHost() ? 'Pick a map. Everyone rides it at once, through every checkpoint to the finish.' : `${hostName()} is picking a map…`}</p>
    <div class="maps files">${tiles}${customTile('rcustom', o.map === CUSTOM_MAP)}</div>
    ${note}
    <div class="setRow rounds"><div class="setLabel"><b>Time limit</b><small>The race ends after this, finished or not</small></div>${segRace()}</div>
    ${warn}
    <div class="row"><button data-mid="back">Back</button>${o.map === CUSTOM_MAP ? '<button data-mid="openmap">Load a map file</button>' : ''}<button data-mid="rstart" class="on"${canStart ? '' : ' disabled'}>Start</button></div>`;
}

const segRace = (): string =>
  `<div class="seg">${RACE_CHOICES.limitS.map((v) =>
    `<button data-mid="ropt:limitS:${v}" class="${menu.race.limitS === v ? 'on' : ''}">${mins(v)}</button>`).join('')}</div>`;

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

function act(mid: string): void {
  if (!isHost()) return;
  const [a, b, c] = mid.split(':');
  if (a === 'versus') go('versus:maps');
  else if (a === 'free') chooseFreeDraw();
  else if (a === 'race') go('race:maps');
  else if (a === 'rmap') setRaceOpt('map', b);
  // The custom tile: race the track the room has, or load one if there is none.
  else if (a === 'rcustom') { if (segs.size) setRaceOpt('map', CUSTOM_MAP); else openMapDialog(); }
  else if (a === 'ropt' && b === 'limitS') setRaceOpt('limitS', Number(c));
  else if (a === 'rstart') chooseRaceStart();
  else if (a === 'load') go('load-map');
  else if (a === 'settings') go(menu.screen === 'versus:settings' ? 'versus:maps' : 'versus:settings');
  else if (a === 'back') go('main-menu:1');
  else if (a === 'start') { if (versusStartCheck().ok) chooseVersusStart(); }
  // The custom tile: play the track the room has, or load one if there is none.
  else if (a === 'vcustom') { if (segs.size) setOpt('map', CUSTOM_MAP); else openMapDialog(); }
  else if (a === 'openmap') openMapDialog();
  else if (a === 'map') setOpt('map', b);
  else if (a === 'opt' && (b === 'rounds' || b === 'ink' || b === 'drawS' || b === 'raceS' || b === 'win')) setOpt(b, Number(c));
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

