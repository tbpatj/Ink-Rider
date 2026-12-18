// The ride bar (play/pause, restart, vehicle), the ride stats, the crash
// banner, and the on-screen ride buttons for touch screens.
import { $, coarsePointer } from '../dom';
import { cycleVehicle, game, restart, togglePlay } from '../game/ride';
import { PX_PER_METRE, DT } from '../physics/constants';
import { VEHICLES } from '../physics/vehicles';
import { room } from '../state';
import { setIcon } from './icons';

export function closeMenus(): void {
  $('typeMenu').hidden = true;
  $('moreMenu').hidden = true;
}

/** Bring every ride control in line with the ride's state. */
export function updateRideUi(): void {
  const ride = game.ride;
  const playing = ride && !ride.paused;
  const over = !!(ride && (ride.crashed || ride.lost)); // the play button restarts instead
  const b = $('play');
  setIcon(b, over ? 'restart' : playing ? 'pause' : 'play');
  b.title = over ? 'Restart (Enter)' : (playing ? 'Pause' : !ride || ride.t === 0 && ride.paused ? 'Ride' : 'Resume') + ' (Space)';
  b.className = over ? 'go' : playing ? 'pause' : 'go';
  const vb = $('vehicle');
  setIcon(vb, game.vehicle);
  vb.title = `Vehicle: ${VEHICLES[game.vehicle].name} (V to switch)`;
  for (const el of [b, vb]) el.setAttribute('aria-label', el.title);
  const inRoom = !!room.code;
  $('rideInfo').hidden = !inRoom || !ride || (ride.paused && ride.t === 0);
  const ridingTouch = inRoom && !!playing && coarsePointer();
  $('touch').hidden = !ridingTouch;
  document.body.classList.toggle('riding-touch', ridingTouch);
  if (ridingTouch) closeMenus();
  const banner = $('banner');
  const how = coarsePointer() ? 'Tap to restart' : 'Press Enter or click to restart';
  let text = '';
  if (inRoom && ride?.lost) text = `You fell off the world<small>${how}</small>`;
  else if (inRoom && ride?.crashed) text = `Crashed!<small>${how}</small>`;
  banner.innerHTML = text;
  banner.hidden = !text;
  banner.classList.toggle('tap', !!text);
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
  $('restart').onclick = restart;
  $('banner').onclick = () => { const ride = game.ride; if (ride && (ride.crashed || ride.lost)) togglePlay(); };
  $('vehicle').onclick = cycleVehicle;
  // Keep focus off buttons so Space and Enter never "click" the last one pressed.
  document.addEventListener('mousedown', (e) => { if ((e.target as Element).closest('button')) e.preventDefault(); });
}
