// The ride bar (play/pause, onion skin, restart, vehicle), the ride stats,
// the crash and finish banner, and the on-screen ride buttons for touch screens.
import { $, coarsePointer } from '../dom';
import { cycleVehicle, game, isOver, onFoot, restart, rideRunning, savedCheckpoint, toCheckpoint, toggleOnion, togglePlay, useHeldItem } from '../game/ride';
import { FX, fxLeft } from '../game/effects';
import { hands } from '../game/pickups';
import { ITEMS } from '../track/pickups';
import { PX_PER_METRE, DT } from '../physics/constants';
import { hasControls, VEHICLES } from '../physics/vehicles';
import { rules } from '../mode/rules';
import { settings } from '../settings';
import { room } from '../state';
import { setIcon } from './icons';
import { artSvg } from '../render/pickupArt';
import { padFingers, releaseTouch } from '../input/touchZones';
import { dropTouchEdits } from '../input/canvasInput';

/** Every drop-down menu. */
export const MENUS = ['typeMenu', 'moreMenu', 'flagMenu', 'objMenu', 'settingsMenu'];

export function closeMenus(): void {
  for (const id of MENUS) $(id).hidden = true;
}

/** Open a menu (closing the others), or close it if it is open. True if it opened. */
export function toggleMenu(id: string): boolean {
  const open = $(id).hidden === true;
  closeMenus();
  $(id).hidden = !open;
  return open;
}

const KEYS_HELP = '<kbd>↑</kbd> gas <kbd>↓</kbd> brake <kbd>←</kbd><kbd>→</kbd> lean <kbd>Z</kbd> turn <kbd>Space</kbd> jump <kbd>E</kbd> item <kbd>P</kbd> pause';
const SLED_HELP = 'No steering: hold on! <kbd>Space</kbd> jump <kbd>E</kbd> item <kbd>P</kbd> pause';
const FOOT_HELP = '<kbd>←</kbd><kbd>→</kbd> run <kbd>Space</kbd> or <kbd>↑</kbd> jump (hold: higher) <kbd>↓</kbd> crouch, slide <kbd>E</kbd> item <kbd>P</kbd> pause';
/** Enter and R, unless a crash puts you back by itself (crashBack: no checkpoint to go back to). */
const backHelp = (): string => (rules.crashBack === null ? ' <kbd>Enter</kbd> checkpoint <kbd>R</kbd> restart' : ' <kbd>R</kbd> restart');

/** Bring every ride control in line with the ride's state. */
export function updateRideUi(): void {
  const ride = game.ride;
  const playing = ride && !ride.paused;
  const over = isOver(); // the play button restarts instead
  const b = $('play');
  setIcon(b, over ? 'restart' : playing ? 'pause' : 'play');
  b.title = over ? 'Restart (Space)' : playing ? 'Pause (P)' : (!ride || ride.t === 0 && ride.paused ? 'Ride' : 'Resume') + ' (Space)';
  b.className = over ? 'go' : playing ? 'pause' : 'go';
  const onion = $('onion');
  onion.hidden = !ride || !ride.paused || ride.t === 0 || over;
  onion.classList.toggle('on', settings.onion);
  onion.title = `Onion skin: ${settings.onion ? 'on' : 'off'} (O)`;
  const cp = rules.crashBack === null ? savedCheckpoint() : null;
  $('toCp').hidden = !cp;
  const vb = $('vehicle');
  setIcon(vb, game.vehicle);
  vb.title = `Vehicle: ${VEHICLES[game.vehicle].name} (V to switch)`;
  for (const el of [b, onion, $('toCp'), $('restart'), vb]) el.setAttribute('aria-label', el.title);
  const inRoom = !!room.code;
  const controls = hasControls(VEHICLES[game.vehicle]), foot = onFoot();
  $('rideInfo').hidden = !inRoom || !ride || (ride.paused && ride.t === 0);
  $('keysHelp').innerHTML = (foot ? FOOT_HELP : controls ? KEYS_HELP : SLED_HELP) + backHelp();
  const ridingTouch = rideRunning() && coarsePointer();
  // Out of the round or finished in a race: nothing left to steer, and the buttons would cover the watch list.
  const raceOver = rules.ride === 'off' || (rules.ride === 'race' && (game.finished || !!ride?.lost));
  $('touch').hidden = !ridingTouch || raceOver;
  if ($('touch').hidden) releaseTouch(); // no thumb holds a key it can no longer see
  $('touch').classList.toggle('jumpOnly', !controls);
  $('touch').classList.toggle('foot', foot); // no turn button, and ▲ is the jump
  for (const [k, ride, walk] of [['gas', 'Gas', 'Jump'], ['brake', 'Brake', 'Crouch or slide'], ['left', 'Lean back', 'Run left'], ['right', 'Lean forward', 'Run right']]) {
    document.querySelector(`#touch [data-key=${k}]`)?.setAttribute('aria-label', foot ? walk : ride);
  }
  document.body.classList.toggle('riding-touch', ridingTouch);
  if (ridingTouch) { closeMenus(); dropTouchEdits(); } // and a finger already drawing stops
  const banner = $('banner');
  const tap = coarsePointer() ? 'Tap' : 'Press Space or click';
  const back = cp ? `${tap} or <kbd>Enter</kbd>: back to the checkpoint · <kbd>R</kbd> starts over` : `${tap} to restart`;
  let text = '';
  const custom = rules.banner;
  const kind = !inRoom || !ride ? '' : game.finished ? 'finished' : ride.lost ? 'lost' : ride.crashed ? 'crashed' : '';
  if (custom && kind) text = custom(kind);
  else if (kind === 'finished') text = `Finished in ${ride!.t.toFixed(1)} s!<small>${tap} to ride again</small>`;
  else if (kind === 'lost') text = `You fell off the world<small>${back}</small>`;
  else if (kind === 'crashed') text = `Crashed!<small>${back}</small>`;
  // A race's "out" or "finished" is news, not something to tap: it shows a moment, then fades.
  const passing = !!custom && !!text && kind !== 'crashed';
  if (passing) {
    if (shownPassing === kind) return;
    shownPassing = kind;
    clearTimeout(bannerTimer);
    banner.innerHTML = text;
    banner.hidden = false;
    banner.classList.remove('tap', 'fade');
    bannerTimer = setTimeout(() => {
      banner.classList.add('fade');
      bannerTimer = setTimeout(() => { banner.hidden = true; banner.classList.remove('fade'); }, 400);
    }, 2200);
    return;
  }
  shownPassing = '';
  clearTimeout(bannerTimer);
  banner.classList.remove('fade');
  banner.innerHTML = text;
  banner.hidden = !text;
  banner.classList.toggle('tap', !!text);
}

/** The passing banner on screen (or just shown and faded), so a re-render leaves it be. */
let shownPassing = '';
let bannerTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * The ride state the ride controls last showed (paused + 2 crashed + 4 lost
 * + 8 a checkpoint to go back to, which someone may erase at any time,
 * + 16 finished + 32 riding off, as when out of a race).
 * Starts unset so the first frame always brings them in line.
 */
let shownUi: number | undefined;

/** Each frame: the stats, and the controls if the ride's state changed. */
export function syncRideUi(): void {
  updateRideStats();
  const ride = game.ride;
  const ui = Number(!!ride?.paused) + 2 * Number(!!ride?.crashed) + 4 * Number(!!ride?.lost) + 8 * Number(!!savedCheckpoint())
    + 16 * Number(game.finished) + 32 * Number(rules.ride === 'off');
  if (shownUi !== ui) {
    shownUi = ui;
    updateRideUi();
  }
}

/** What the powers strip last showed, so it is only rebuilt when that changes. */
let shownPowers = '';

/** The held item (a button: tap to use it forward) and each effect's seconds left. */
function updatePowers(): void {
  const ride = game.ride;
  const live = !!room.code && !!ride && !ride.paused && !ride.lost && !game.finished;
  const held = live ? hands.held : null;
  // Whole seconds left of each effect (fxLeft gives the share of its time).
  const fx = live ? fxLeft(ride).map(([id, , left]) => [id, Math.ceil(left)] as const) : [];
  const key = `${held ?? ''}|${fx.map(([id, s]) => id + s).join(',')}`;
  if (key === shownPowers) return;
  shownPowers = key;
  $('powers').hidden = !held && !fx.length;
  const hb = $('heldItem');
  hb.hidden = !held;
  if (held) {
    const it = ITEMS[held];
    hb.innerHTML = `${artSvg(held)}${it.name}`;
    hb.title = `${it.tip} (${coarsePointer() ? 'tap here or on the screen' : 'E, or click'})`;
    hb.style.setProperty('--item', it.color);
  }
  $('fxChips').innerHTML = fx.map(([id, s]) =>
    `<span style="--fx:${FX[id].color}">${artSvg(FX[id].art)}${FX[id].name} ${s}</span>`).join('');
}

/** Time, speed and crashes, each frame while the stats show. */
export function updateRideStats(): void {
  updatePowers();
  const ride = game.ride;
  if (!ride || $('rideInfo').hidden) return;
  $('rTime').textContent = ride.t.toFixed(1);
  const p = ride.pts[0];
  $('rSpeed').textContent = String(Math.round(Math.hypot(p.x - p.ox, p.y - p.oy) / DT / PX_PER_METRE * 3.6));
  $('rCrash').textContent = String(ride.crashes);
}

export function initRideButtons(): void {
  $('play').onclick = togglePlay;
  $('onion').onclick = toggleOnion;
  $('restart').onclick = restart;
  $('toCp').onclick = toCheckpoint;
  $('banner').onclick = () => { if (isOver()) togglePlay(); };
  $('vehicle').onclick = () => cycleVehicle();
  // A tap on the held item uses it, but not a finger of a pinch or pan that landed on it.
  // A thumb on the ride buttons is no part of one.
  let chipFingers = 0;
  const others = (e: TouchEvent): number => e.touches.length - padFingers();
  $('heldItem').addEventListener('touchstart', (e) => { chipFingers = others(e); }, { passive: true });
  document.addEventListener('touchstart', (e) => { if (chipFingers) chipFingers = Math.max(chipFingers, others(e)); }, { capture: true, passive: true });
  $('heldItem').onclick = () => { const multi = chipFingers > 1; chipFingers = 0; if (!multi) useHeldItem(); };
  hands.changed = () => { shownPowers = '\u0000'; };
  // Keep focus off buttons so Space and Enter never "click" the last one pressed.
  document.addEventListener('mousedown', (e) => { if ((e.target as Element).closest('button')) e.preventDefault(); });
}
