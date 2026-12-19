// The ride bar (play/pause, onion skin, restart, vehicle), the ride stats,
// the crash and finish banner, and the on-screen ride buttons for touch screens.
import { $, coarsePointer } from '../dom';
import { cycleVehicle, game, isOver, restart, savedCheckpoint, toCheckpoint, toggleOnion, togglePlay } from '../game/ride';
import { PX_PER_METRE, DT } from '../physics/constants';
import { hasControls, VEHICLES } from '../physics/vehicles';
import { rules } from '../mode/rules';
import { settings } from '../settings';
import { room } from '../state';
import { setIcon } from './icons';

/** Every drop-down menu. */
const MENUS = ['typeMenu', 'moreMenu', 'flagMenu', 'objMenu', 'settingsMenu'];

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

const KEYS_HELP = '<kbd>↑</kbd> gas <kbd>↓</kbd> brake <kbd>←</kbd><kbd>→</kbd> lean <kbd>Z</kbd> turn <kbd>Space</kbd> pause <kbd>Enter</kbd> checkpoint <kbd>R</kbd> restart';
const SLED_HELP = 'No controls: hold on! <kbd>Space</kbd> pause <kbd>Enter</kbd> checkpoint <kbd>R</kbd> restart';

/** Bring every ride control in line with the ride's state. */
export function updateRideUi(): void {
  const ride = game.ride;
  const playing = ride && !ride.paused;
  const over = isOver(); // the play button restarts instead
  const b = $('play');
  setIcon(b, over ? 'restart' : playing ? 'pause' : 'play');
  b.title = over ? 'Restart (Space)' : (playing ? 'Pause' : !ride || ride.t === 0 && ride.paused ? 'Ride' : 'Resume') + ' (Space)';
  b.className = over ? 'go' : playing ? 'pause' : 'go';
  const onion = $('onion');
  onion.hidden = !ride || !ride.paused || ride.t === 0 || over;
  onion.classList.toggle('on', settings.onion);
  onion.title = `Onion skin: ${settings.onion ? 'on' : 'off'} (O)`;
  const cp = savedCheckpoint();
  $('toCp').hidden = !cp;
  const vb = $('vehicle');
  setIcon(vb, game.vehicle);
  vb.title = `Vehicle: ${VEHICLES[game.vehicle].name} (V to switch)`;
  for (const el of [b, onion, $('toCp'), $('restart'), vb]) el.setAttribute('aria-label', el.title);
  const inRoom = !!room.code;
  const controls = hasControls(VEHICLES[game.vehicle]);
  $('rideInfo').hidden = !inRoom || !ride || (ride.paused && ride.t === 0);
  $('keysHelp').innerHTML = controls ? KEYS_HELP : SLED_HELP;
  const ridingTouch = inRoom && !!playing && coarsePointer();
  $('touch').hidden = !ridingTouch || !controls;
  document.body.classList.toggle('riding-touch', ridingTouch);
  if (ridingTouch) closeMenus();
  const banner = $('banner');
  const tap = coarsePointer() ? 'Tap' : 'Press Space or click';
  const back = cp ? `${tap} or <kbd>Enter</kbd>: back to the checkpoint · <kbd>R</kbd> starts over` : `${tap} to restart`;
  let text = '';
  const custom = rules.banner;
  if (custom && inRoom && ride) text = game.finished ? custom('finished') : ride.lost ? custom('lost') : ride.crashed ? custom('crashed') : '';
  else if (inRoom && ride && game.finished) text = `Finished in ${ride.t.toFixed(1)} s!<small>${tap} to ride again</small>`;
  else if (inRoom && ride?.lost) text = `You fell off the world<small>${back}</small>`;
  else if (inRoom && ride?.crashed) text = `Crashed!<small>${back}</small>`;
  banner.innerHTML = text;
  banner.hidden = !text;
  banner.classList.toggle('tap', !!text);
}

/**
 * The ride state the ride controls last showed (paused + 2 crashed + 4 lost
 * + 8 a checkpoint to go back to, which someone may erase at any time).
 * Starts unset so the first frame always brings them in line.
 */
let shownUi: number | undefined;

/** Each frame: the stats, and the controls if the ride's state changed. */
export function syncRideUi(): void {
  updateRideStats();
  const ride = game.ride;
  const ui = Number(!!ride?.paused) + 2 * Number(!!ride?.crashed) + 4 * Number(!!ride?.lost) + 8 * Number(!!savedCheckpoint());
  if (shownUi !== ui) {
    shownUi = ui;
    updateRideUi();
  }
}

/** Time, speed and crashes, each frame while the stats show. */
export function updateRideStats(): void {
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
  // Keep focus off buttons so Space and Enter never "click" the last one pressed.
  document.addEventListener('mousedown', (e) => { if ((e.target as Element).closest('button')) e.preventDefault(); });
}
