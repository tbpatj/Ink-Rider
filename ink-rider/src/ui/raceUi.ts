// Race on screen: the bar at the top (map, clock, checkpoints, place, Give
// up / End race), the countdown, the watch bar once you're done (◀ name ▶),
// and the card in the middle: who has loaded the map, then the results.
import { $ } from '../dom';
import { go, menu } from '../mode/menu';
import { flags } from '../track/flags';
import { segs } from '../track/track';
import { renderMenu } from './menuUi';
import {
  amDone, checkpointCount, clock, cycleFollow, endRace, giveUp, inRace, myPlace, ordinal, progressOf, race, raceEvents, raceLaps, raceLeft,
  raceSpectating, raceStandings, raceTitle, raceWatchable, racers, splitProgress, startRace,
} from '../mode/race';
import { isHost } from '../mode/versus';
import { nameOf, room } from '../state';
import { colorOf } from '../util/color';
import { vehicleOf } from './hud';
import { iconSvg } from './icons';
import { initActs, setInfo, syncActs } from './hudActs';
import { layout } from './layout';
import { renderPicker } from './picker';

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const dot = (id: string): string => `<span class="dot" style="background:${colorOf(id)}"></span>`;
const mmss = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const you = (id: string): string => (id === room.me ? ' <small class="you">you</small>' : '');

let cardKey = '';

/**
 * How far round a rider is: the lap (only with laps) and the checkpoints of
 * it (only with checkpoints), e.g. "lap 2/3 · 1/4", or '' with neither.
 * `cpWord` names the checkpoints part ("1/4 checkpoints").
 */
function progressText(id: string, cpWord = ''): string {
  if (race.cpN < 0) return ''; // nobody we've heard from has the map: no telling
  const n = checkpointCount(), laps = raceLaps(), { lap, cp } = splitProgress(progressOf(id));
  return [laps > 1 ? `lap ${lap}/${laps}` : '', n ? `${cp}/${n}${cpWord}` : ''].filter(Boolean).join(' · ');
}

/** Waiting for everyone's map. */
function loadingCard(): string {
  const rows = racers().map((id) => {
    const ok = race.loaded.has(id);
    return `<li>${dot(id)}<b>${esc(nameOf(id))}</b>${you(id)}<span class="${ok ? 'ok' : 'wait'}">${ok ? 'ready' : 'loading…'}</span></li>`;
  }).join('');
  const mine = race.load === 'failed' ? `<p class="err">${esc(race.loadErr)}. You'll watch this race.</p>` : '';
  return `<div class="sKicker">Race</div><h2>${esc(raceTitle())}</h2>
    <p class="muted">Loading the map… the race starts when everyone has it.</p>
    <ul class="rLoad">${rows}</ul>${mine}`;
}

/** The standings: finishers by time, then the rest by checkpoints. */
function resultsCard(): string {
  const order = raceStandings(), best = order.length ? race.done.get(order[0]) : undefined;
  const winner = typeof best === 'number' ? order[0] : null;
  const rows = order.map((id, i) => {
    const t = race.done.get(id), fin = typeof t === 'number';
    const v = vehicleOf(id);
    const how = progressText(id, ' checkpoints');
    const what = fin ? `<b class="rT">${clock(t)}</b>` : `<span class="rDnf">${t === null ? 'gave up' : 'DNF'}${how ? ` · ${how}` : ''}</span>`;
    const behind = fin && typeof best === 'number' && i > 0 ? `<small class="rGap">+${(t - best).toFixed(1)} s</small>` : '';
    return `<div class="rRow${id === room.me ? ' me' : ''}${fin ? '' : ' dnf'}" style="--c:${colorOf(id)}">
      <span class="rPlace p${fin ? i + 1 : 0}">${fin ? i + 1 : '–'}</span>
      <span class="rWho">${dot(id)}<b>${esc(nameOf(id))}</b>${you(id)}${v ? iconSvg(v) : ''}</span>
      <span class="rRes">${what}${behind}</span>
    </div>`;
  }).join('');
  const head = winner ? `<h2>${winner === room.me ? 'You win!' : `${esc(nameOf(winner))} wins!`}</h2>` : '<h2>Nobody finished</h2>';
  const foot = isHost()
    ? '<div class="row"><button id="raceMenu">Main menu</button><button id="raceMaps">Change map</button><button id="raceAgain" class="on">Race again</button></div>'
    : '<p class="wait">Waiting for the host…</p>';
  return `<div class="sKicker">Race results · ${esc(raceTitle())}</div>${head}<div class="rRows">${rows || '<p class="muted">Nobody raced.</p>'}</div>${foot}`;
}

function renderCard(): void {
  const card = $('raceCardIn');
  const show = race.on && (race.phase === 'load' || race.phase === 'results');
  $('raceCard').hidden = !show;
  if (!show) { cardKey = ''; return; }
  const key = `${race.n}|${race.phase}|${room.host}|${[...race.loaded].join()}|${race.load}|${[...race.done].join()}|${[...race.progress].join()}|${racers().join()}`;
  if (key === cardKey) return;
  cardKey = key;
  card.innerHTML = race.phase === 'load' ? loadingCard() : resultsCard();
  if (race.phase === 'results' && isHost()) {
    $('raceMenu').onclick = () => go('main-menu:1');
    $('raceMaps').onclick = () => go('race:maps');
    $('raceAgain').onclick = () => startRace(race.opts);
  }
}

let watchKey = '';
let menuLines = ''; // how many lines and checkpoints the race menu was drawn for

/** ◀ who you're watching ▶, while you watch. */
function renderWatch(): void {
  const show = raceSpectating();
  $('raceWatch').hidden = !show;
  if (!show) { watchKey = ''; return; }
  const list = raceWatchable(), id = race.follow;
  const key = `${list.join()}|${id}|${id ? progressOf(id) : ''}`;
  if (key === watchKey) return;
  watchKey = key;
  const laps = raceLaps() > 1, n = checkpointCount();
  const how = id ? (laps ? progressText(id) : n ? `checkpoint ${progressText(id)}` : '') || 'riding' : '';
  $('raceWatchWho').innerHTML = id && list.includes(id)
    ? `${dot(id)}<b>${esc(nameOf(id))}</b><small>${how} · ${list.indexOf(id) + 1} of ${list.length}</small>`
    : '<b>Nobody left riding</b><small>Waiting for the results…</small>';
  for (const b of ['raceWatchPrev', 'raceWatchNext']) $<HTMLButtonElement>(b).disabled = list.length < 2;
}

/** Each frame. */
export function syncRaceUi(): void {
  // The race map card counts the room's lines (the custom map); they arrive in chunks.
  if (menu.screen === 'race:maps' && menuLines !== `${segs.size}|${flags.cps.length}`) { menuLines = `${segs.size}|${flags.cps.length}`; renderMenu(); }
  if ($('raceHud').hidden) { if (!race.on) for (const id of ['raceCard', 'raceCount', 'raceWatch']) $(id).hidden = true; return; }
  if (!race.on) {
    setInfo($('raceInfo'), 'Starting…');
    $('raceTime').textContent = '';
    $('raceCps').textContent = '';
    for (const id of ['raceGiveUp', 'raceEnd', 'raceCard', 'raceCount', 'raceWatch']) $(id).hidden = true;
    syncActs('raceHud', isHost());
    return;
  }
  const now = performance.now(), ph = race.phase, live = ph === 'race' && now >= race.go;
  const label = ph === 'load' ? 'Loading' : ph === 'results' ? 'Results' : !live ? 'Get ready' : raceSpectating() ? (inRace() ? 'Done · watching' : 'Watching') : 'Racing';
  setInfo($('raceInfo'), label, `${raceTitle()} · `);
  // While racing: your time; otherwise the time left.
  const t = live && inRace() && !amDone() ? (now - race.go) / 1000 : null;
  $('raceTime').textContent = ph === 'results' ? '' : t !== null ? clock(t) : `${mmss(Math.ceil(raceLeft()))}${live ? ' left' : ''}`;
  // Ours from the lap's own record (race.passed, cleared each lap), so it's right at once.
  const n = checkpointCount(), laps = raceLaps();
  const lapPart = laps > 1 ? `Lap ${splitProgress(progressOf(room.me as string)).lap}/${laps} · ` : '';
  $('raceCps').textContent = live && inRace() && !amDone()
    ? `${lapPart}${n ? `${race.passed.size}/${n} ✓ · ` : ''}${ordinal(myPlace())}`
    : '';
  $('raceCps').hidden = !$('raceCps').textContent;
  $('raceGiveUp').hidden = !(live && inRace() && !amDone());
  $('raceEnd').hidden = !(isHost() && live);
  syncActs('raceHud', isHost());
  // 3, 2, 1, GO.
  const cd = $('raceCount');
  if (ph === 'race' && now < race.go) { cd.hidden = false; cd.textContent = String(Math.ceil((race.go - now) / 1000)); }
  else if (ph === 'race' && now < race.go + 800 && inRace() && !amDone()) { cd.hidden = false; cd.textContent = 'GO!'; }
  else cd.hidden = true;
  renderWatch();
  renderCard();
}

export function initRaceUi(): void {
  $('raceGiveUp').onclick = giveUp;
  $('raceEnd').onclick = endRace;
  initActs('raceHud');
  $('raceWatchPrev').onclick = () => cycleFollow(-1);
  $('raceWatchNext').onclick = () => cycleFollow(1);
  raceEvents.changed = () => { layout(); cardKey = ''; watchKey = ''; renderPicker(true); };
}
