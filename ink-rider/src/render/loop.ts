// The frame loop: step the physics, move the camera, draw everything.
import { canvas, ctx } from '../dom';
import { advance, game } from '../game/ride';
import { ghostPose } from '../net/remote';
import { centre } from '../physics/body';
import { room } from '../state';
import { updateRideStats, updateRideUi } from '../ui/rideUi';
import { colorOf } from '../util/color';
import { cam, resize, view } from './camera';
import { drawCursors } from './cursors';
import { drawGrid, drawPreview, drawStart, drawTrack } from './trackLayer';
import { drawVehicle } from './vehicles';

/** How quickly the camera catches up with the vehicle, per frame. */
const FOLLOW = 0.15;

/**
 * The ride state the ride controls last showed (paused + 2 crashed + 4 lost).
 * Starts unset so the first frame always brings them in line.
 */
let shownUi: number | undefined;

function frame(now: number): void {
  advance(now);
  const ride = game.ride;
  if (ride && !ride.paused && cam.follow) {
    const c = centre(ride.crashed && ride.pts.length > 4 ? [ride.pts[2], ride.pts[4]] : ride.pts.slice(0, 2));
    cam.x += (c.x - cam.x) * FOLLOW;
    cam.y += (c.y - cam.y) * FOLLOW;
  }
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (canvas.clientWidth !== view.w || canvas.clientHeight !== view.h) resize();
  ctx.clearRect(0, 0, view.w, view.h);
  ctx.save();
  ctx.translate(view.w / 2, view.h / 2);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x, -cam.y);
  drawGrid();
  drawStart();
  drawTrack();
  drawPreview();
  for (const [id, p] of room.peers) {
    if (!p.ghost?.snaps.length || p.away) continue;
    drawVehicle(ghostPose(p.ghost), colorOf(id), 0.55, p.name || 'Rider');
  }
  if (ride && room.code) drawVehicle({ v: ride.v, dir: ride.dir, crashed: ride.crashed, pts: ride.pts }, colorOf(room.me), 1, null);
  drawCursors();
  ctx.restore();
  updateRideStats();
  const ui = Number(!!ride?.paused) + 2 * Number(!!ride?.crashed) + 4 * Number(!!ride?.lost);
  if (shownUi !== ui) {
    shownUi = ui;
    updateRideUi();
  }
  requestAnimationFrame(frame);
}

export function startLoop(): void {
  requestAnimationFrame(frame);
}
