// The frame loop, once per display frame, in three separate stages:
//   1. simulate: the gameplay tick runs the physics in fixed 1/240 s steps
//      for the real time that passed (game/ride.ts);
//   2. camera: work out where our ride is drawn this frame (blended between
//      the last two physics steps) and ease the camera towards it, and turn
//      the view so the ride's gravity points down the screen;
//   3. render: draw the frame from that pose (render/scene.ts), then bring
//      the ride controls up to date.
// The physics never runs at the display's rate and drawing never steps the
// physics, so motion and the camera stay smooth at any frame rate and speed.
import { cameraTarget, game, ridePose, simulate } from './game/ride';
import { cam, followTarget, rotFor, turnTowards } from './render/camera';
import { settings } from './settings';
import { render } from './render/scene';
import { raceSpectateTarget, tickRace } from './mode/race';
import { spectateTarget, tickVs } from './mode/versus';
import { renderPicker } from './ui/picker';
import { syncRideUi } from './ui/rideUi';
import { syncRaceUi } from './ui/raceUi';
import { syncVsUi } from './ui/versusUi';
import { syncSelPanel } from './ui/selectPanel';

/** Longest frame we catch up on; after a stall the game just runs slower. */
const MAX_FRAME = 0.1;

/** How fast the game runs: 1, or slower for a close look (dev/playground). */
export const pace = { speed: 1 };

let last = 0;

function frame(now: number): void {
  const dt = Math.min(Math.max(0, (now - last) / 1000), MAX_FRAME) * pace.speed;
  last = now;
  tickVs();
  tickRace();
  const alpha = simulate(dt);
  const pose = ridePose(alpha);
  const ride = game.ride;
  // Versus or race, done or sat out: watch someone else, level.
  const watch = spectateTarget() ?? raceSpectateTarget();
  if (watch) {
    if (cam.follow) followTarget(watch, dt);
    turnTowards(0, dt);
  } else {
    const target = pose && cameraTarget(pose);
    if (target && ride && !ride.paused && cam.follow) followTarget(target, dt);
    // Turn the view with the ride's gravity while following it; level it when the setting is off.
    if (!settings.turnCam) turnTowards(0, dt);
    else if (ride && cam.follow) turnTowards(rotFor(ride.gx, ride.gy), dt);
  }
  render(pose, alpha);
  syncRideUi();
  syncVsUi();
  syncRaceUi();
  syncSelPanel();
  renderPicker();
  requestAnimationFrame(frame);
}

export function startLoop(): void {
  last = performance.now();
  requestAnimationFrame(frame);
}
