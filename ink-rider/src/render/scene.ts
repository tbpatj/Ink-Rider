// Drawing one frame: the world under the camera, then everyone's vehicles.
// Reads state only; the frame loop (src/loop.ts) decides what to draw.
import { canvas, ctx } from '../dom';
import { game } from '../game/ride';
import { raceHidden } from '../mode/race';
import { vsHidden } from '../mode/versus';
import { ghostPose } from '../net/remote';
import { settings } from '../settings';
import { room } from '../state';
import { colorOf } from '../util/color';
import { cam, resize, view } from './camera';
import { drawCursors } from './cursors';
import { drawTau, prunePaths } from '../game/hazards';
import { drawObjects } from './objects';
import { drawSelectRect, drawSelection } from './selection';
import { drawWeapons, fxOutline } from './weapons';
import { fxPoseBits } from '../game/effects';
import { drawFlags, drawGrid, drawPreview, drawTrack } from './trackLayer';
import { drawVehicle, type DrawPose } from './vehicles';

/** Onion skins while paused: where we were, fading out the further back. */
function drawOnion(color: string): void {
  const skins = game.trail.slice(-settings.onionCount);
  skins.forEach((pose, i) => drawVehicle(pose, color, 0.08 + 0.3 * ((i + 1) / skins.length), null));
}

/** Draw the frame, with our own ride at `pose` (between physics steps). */
export function render(pose: DrawPose | null, alpha = 1): void {
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (canvas.clientWidth !== view.w || canvas.clientHeight !== view.h) resize();
  ctx.clearRect(0, 0, view.w, view.h);
  ctx.save();
  ctx.translate(view.w / 2, view.h / 2);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.rotate(cam.rot);
  ctx.translate(-cam.x, -cam.y);
  if (settings.grid) drawGrid();
  drawFlags();
  drawTrack();
  prunePaths();
  const t = drawTau(alpha, game.ride);
  drawObjects(t, game.ride);
  drawPreview(t);
  drawSelection();
  for (const [id, p] of room.peers) {
    if (!p.ghost?.snaps.length || p.away || vsHidden(id) || raceHidden(id)) continue;
    const g = ghostPose(p.ghost);
    drawVehicle(g, colorOf(id), 0.55, settings.names ? p.name || 'Rider' : null, fxOutline(g.fx ?? 0));
  }
  if (pose && room.code && !vsHidden(room.me) && !raceHidden(room.me)) {
    if (game.ride?.paused && settings.onion) drawOnion(colorOf(room.me));
    drawVehicle(pose, colorOf(room.me), 1, null, fxOutline(fxPoseBits(game.ride)));
  }
  drawWeapons();
  drawCursors();
  ctx.restore();
  drawSelectRect();
}
