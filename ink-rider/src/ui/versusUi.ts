// Versus on screen: the bar at the top (round, phase, time, Ready, End
// match), the ink bar, the countdown, who to watch once you're done, and the
// scores between rounds.
import { $ } from '../dom';
import { INK_EPS } from '../mode/rules';
import { go } from '../mode/menu';
import {
  active, amDone, canRoll, endRound, everyonePresent, grantLine, grantObj, grantUse, myItem, resultsSkipKey, rollItem, finishers, giveUp, inRound, isHost, phaseLeft, sendReady, spectating, startMatch, vs, watchable,
} from '../mode/versus';
import { coarsePointer } from '../dom';
import { skipVoters, voteSkip } from '../net/skipVote';
import { cam } from '../render/camera';
import { nameOf, room } from '../state';
import { colorOf } from '../util/color';
import { LINE_TYPES } from '../track/lineTypes';
import { OBJ_INFO } from '../track/objects';
import { ITEMS } from '../track/pickups';
import { objIconHtml } from './icons';
import { initActs, setInfo, syncActs } from './hudActs';

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const dot = (id: string): string => `<span class="dot" style="background:${colorOf(id)}"></span>`;

let spectateKey = '';
let scoresKey = '';

function renderSpectate(): void {
  const list = watchable();
  const key = `${list.join(',')}|${vs.follow}`;
  if (key === spectateKey) return;
  spectateKey = key;
  const box = $('spectate');
  box.innerHTML = `<span>${list.length ? 'Watching' : 'Nobody left riding'}</span>`;
  for (const id of list) {
    const b = document.createElement('button');
    b.innerHTML = dot(id);
    b.append(nameOf(id));
    b.classList.toggle('on', id === vs.follow);
    b.onclick = () => { vs.follow = id; cam.follow = true; spectateKey = ''; };
    box.append(b);
  }
}

/** Who was in the match, best total first. */
function standings(): string[] {
  const ids = new Set([...vs.scores.keys(), ...vs.players]);
  return [...ids].sort((a, b) => (vs.scores.get(b) || 0) - (vs.scores.get(a) || 0));
}

const place = (n: number): string => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');

function renderScores(): void {
  const final = vs.phase === 'final', goal = vs.opts.win;
  const times = new Map(finishers()), order = finishers().map(([id]) => id);
  const result = (id: string): string => {
    if (!vs.players.has(id)) return 'sat out';
    const t = times.get(id);
    if (t !== undefined) return `${place(order.indexOf(id) + 1)} · ${t.toFixed(1)} s`;
    return vs.done.get(id) === null ? 'fell off' : 'didn\'t finish';
  };
  const pct = (n: number): number => Math.min(100, (100 * n) / goal);
  const ids = standings(), top = ids[0];
  const rows = ids.map((id) => {
    const total = vs.scores.get(id) || 0, gain = vs.roundPts.get(id) || 0, before = total - gain;
    const won = final && id === top;
    // The bar starts at the old total; this round's points grow in after it.
    return `<div class="sRow${id === room.me ? ' me' : ''}${won ? ' won' : ''}" style="--c:${colorOf(id)}">
      <div class="sWho">${dot(id)}<b>${esc(nameOf(id))}</b><small>${result(id)}</small></div>
      <div class="sBar"><i class="sOld" style="width:${pct(before)}%"></i><i class="sNew" data-w="${pct(total) - pct(before)}" style="width:0"></i></div>
      <div class="sPts"><b>${total}</b>${gain ? `<span class="sGain">+${gain}</span>` : ''}</div>
    </div>`;
  }).join('');
  const head = final
    ? `<div class="sKicker">Match over · ${vs.round} round${vs.round === 1 ? '' : 's'}</div><h2>${top === room.me ? 'You win!' : `${esc(nameOf(top))} wins!`}</h2>`
    : `<div class="sKicker">Round ${vs.round} of ${vs.opts.rounds}</div><h2>${(vs.scores.get(top) || 0) ? `${top === room.me ? 'You lead' : `${esc(nameOf(top))} leads`}` : 'Nobody scored'}</h2>`;
  const foot = final
    ? (isHost() ? '<div class="row"><button id="vsMenu">Main menu</button><button id="vsAgain" class="on">Play again</button></div>'
      : '<p class="wait">Waiting for the host…</p>')
    : '<div class="sSkip"><span id="vsVoters"></span><span id="vsSkip"></span></div>';
  $('scoresCard').innerHTML = `${head}<div class="sGoal">First to <b>${goal}</b></div><div class="sRows">${rows}</div>${foot}`;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    for (const el of $('scoresCard').querySelectorAll<HTMLElement>('.sNew')) el.style.width = `${el.dataset.w}%`;
  }));
  if (final && isHost()) {
    $('vsMenu').onclick = () => go('main-menu:1');
    $('vsAgain').onclick = () => startMatch(vs.opts);
  }
}

/** Each frame (and on every change, with `changed`). */
export function syncVsUi(changed = false): void {
  if (!vs.on) {
    for (const id of ['countdown', 'spectate', 'scores']) $(id).hidden = true;
    if (!$('vsHud').hidden) { setInfo($('vsInfo'), 'Starting…'); $('vsTime').textContent = ''; $('vsReady').hidden = true; }
    return;
  }
  const now = performance.now(), ph = vs.phase;
  const label = ph === 'draw' ? 'Draw' : ph === 'race' ? (now < vs.go ? 'Get ready' : 'Race') : ph === 'results' ? 'Results' : 'Final';
  const watching = !inRound() && ph !== 'final' && ph !== 'results';
  setInfo($('vsInfo'), `${vs.round}/${vs.opts.rounds} · ${watching ? 'Watching' : label}`, 'Round ', watching ? ' (you join next round)' : '');
  $('vsTime').textContent = ph === 'final' ? '' : clock(Math.ceil(phaseLeft()));
  // Ready: while drawing.
  const ready = $<HTMLButtonElement>('vsReady');
  ready.hidden = !(ph === 'draw' && inRound());
  if (!ready.hidden) {
    const mine = vs.ready.has(room.me as string), n = active().filter((id) => vs.ready.has(id)).length;
    ready.disabled = mine;
    ready.textContent = mine ? `Ready ✓ ${n}/${active().length}` : 'Ready';
  }
  // Host: end the race now. Riders: give up.
  const racing = ph === 'race' && now >= vs.go;
  $('vsEnd').hidden = !(isHost() && racing);
  $('vsGiveUp').hidden = !(racing && inRound() && !amDone());
  syncActs('vsHud', isHost());
  // The item: the button while you can roll, then what you got.
  syncItem();
  // Ink.
  if (!$('ink').hidden) {
    const { left, max } = vs.ink;
    $('inkFill').style.width = `${(100 * left) / max}%`;
    $('inkLeft').textContent = left < INK_EPS ? 'empty' : `${Math.round(left)} / ${max}`;
    $('ink').classList.toggle('low', left < max * 0.15);
    // Full: the item's colours, as only a full bar can erase an object (or roll an item).
    $('ink').classList.toggle('full', left >= max - INK_EPS);
  }
  // 3, 2, 1, GO.
  const cd = $('countdown');
  if (ph === 'race' && now < vs.go) { cd.hidden = false; cd.textContent = String(Math.ceil((vs.go - now) / 1000)); }
  else if (ph === 'race' && now < vs.go + 800 && inRound() && !amDone()) { cd.hidden = false; cd.textContent = 'GO!'; }
  else cd.hidden = true;
  // Watching.
  $('spectate').hidden = !spectating();
  if (!$('spectate').hidden) renderSpectate(); else spectateKey = '';
  // Scores.
  const showScores = ph === 'results' || ph === 'final';
  $('scores').hidden = !showScores;
  if (showScores) {
    const key = `${vs.round}|${ph}|${room.host}|${[...vs.scores].join()}`;
    if (key !== scoresKey || changed) { scoresKey = key; renderScores(); }
    if (ph === 'results') syncSkip();
  } else scoresKey = '';
}

let itemKey = '';

/** The mystery item button, the chip for a line item, the bar for an object item. */
function syncItem(): void {
  const it = myItem(), roll = canRoll(), line = grantLine(it), obj = grantObj(it), use = grantUse(it);
  const key = `${roll}|${it?.round}|${line}|${obj}|${use}|${it?.placed}|${vs.ready.size}|${vs.players.size}`;
  if (key === itemKey) return;
  itemKey = key;
  $('vsItem').hidden = !roll;
  const chip = $('vsItemChip');
  chip.hidden = !line;
  if (line) {
    const T = LINE_TYPES[line];
    chip.style.setProperty('--lt', T.color);
    chip.textContent = `${T.name} lines`;
    chip.title = T.tip;
  }
  const waiting = [...vs.players].filter((id) => !vs.ready.has(id)).length;
  if (obj) {
    const info = OBJ_INFO[obj];
    $('placeIcon').innerHTML = objIconHtml(info);
    $('placeName').textContent = info.name;
    $('placeHow').textContent = it!.placed ? `Down! Waiting for ${waiting} more…` : `${info.how}. Not near the start or the finish.`;
    $('placeBar').classList.toggle('done', it!.placed);
  } else if (use) {
    // In your hands for the race: nothing to do now.
    $('placeIcon').innerHTML = `<i class="glyph" aria-hidden="true">${ITEMS[use].glyph}</i>`;
    $('placeName').textContent = `${ITEMS[use].name}: yours for the race`;
    $('placeHow').textContent = `${ITEMS[use].tip}. Use it with E or a tap once you ride. Waiting for ${waiting} more…`;
    $('placeBar').classList.add('done');
  }
}

/** The skip vote under the scores: who has voted, and how to. */
function syncSkip(): void {
  const el = document.getElementById('vsSkip'), dots = document.getElementById('vsVoters');
  if (!el || !dots) return;
  const voters = skipVoters(resultsSkipKey()), here = everyonePresent();
  const n = here.filter((id) => voters.has(id)).length, mine = voters.has(room.me as string);
  const how = coarsePointer() ? 'Tap' : 'Click or press Enter';
  const text = `Next round in ${Math.ceil(phaseLeft())} s · ${mine ? `waiting for the others (${n}/${here.length})` : `${how} to skip${n ? ` (${n}/${here.length})` : ''}`}`;
  if (el.textContent !== text) el.textContent = text;
  const key = [...voters].join();
  if (dots.dataset.k !== key) { dots.dataset.k = key; dots.innerHTML = here.filter((id) => voters.has(id)).map(dot).join(''); }
}

export function initVersusUi(): void {
  $('vsItem').onclick = rollItem;
  // Tapping the scores (not a button on them) votes to skip the wait.
  $('scores').addEventListener('click', (e) => { if (!(e.target as Element).closest('button')) voteSkip(); });
  $('vsReady').onclick = sendReady;
  $('vsGiveUp').onclick = giveUp;
  $('vsEnd').onclick = endRound;
  initActs('vsHud');
}

