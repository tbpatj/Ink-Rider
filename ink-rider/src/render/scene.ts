// Drawing one frame: the world under the camera, then everyone's vehicles.
// Reads state only; the frame loop (src/loop.ts) decides what to draw.
import { between } from './blocks';
import { canvas, ctx } from '../dom';
import { game, inCannonNow } from '../game/ride';
import { heldCannon } from '../game/gadgets';
import { raceHidden } from '../mode/race';
import { vsHidden } from '../mode/versus';
import { ghostPose } from '../net/remote';
import { settings } from '../settings';
import { room } from '../state';
import { colorOf } from '../util/color';
import { cam, resize, view } from './camera';
import { drawCursors } from './cursors';
import { prunePaths } from '../game/hazards';
import { drawShared, drawTau } from '../game/clock';
import { drawObjects } from './objects';
import { cannonRiders, others } from './gadgets';
import { objs } from '../track/objects';
import { objOn } from '../track/content';
import { drawSelectRect, drawSelection } from './selection';
import { drawWeapons, fxOutline } from './weapons';
import { fxPoseBits } from '../game/effects';
import { drawFlags, drawGrid, drawPreview, drawTrack } from './trackLayer';
import { drawVehicle, type DrawPose } from './vehicles';
import type { Vec } from '../util/math';

/** The middle of a pose's points. */
function poseCentre(g: DrawPose): Vec {
  let x = 0, y = 0;
  for (const p of g.pts) { x += p.x; y += p.y; }
  return { x: x / g.pts.length, y: y / g.pts.length };
}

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
  // The others' poses first: the objects show what they're doing to them (render/gadgets.ts `others`).
  // Someone in a cannon isn't drawn: their head shows in its mouth (cannonRiders).
  const ghosts: [string, DrawPose][] = [];
  others.length = 0;
  cannonRiders.clear();
  for (const [id, p] of room.peers) {
    if (!p.ghost?.snaps.length || p.away || vsHidden(id) || raceHidden(id)) continue;
    const g = ghostPose(p.ghost);
    if (g.crashed || !g.pts.length) { ghosts.push([id, g]); continue; }
    others.push(poseCentre(g));
    // In a cannon (their pose says which): drawn as their head in its mouth, if we have it.
    const held = g.cannon ? objs.get(g.cannon) : undefined;
    if (held?.kind === 'cannon' && objOn('cannon')) cannonRiders.set(held.id, colorOf(id));
    else ghosts.push([id, g]);
  }
  const mine = inCannonNow() ? heldCannon() : null;
  if (mine && room.code) cannonRiders.set(mine.id, colorOf(room.me));
  between.alpha = alpha;
  drawObjects(t, game.ride, drawShared(alpha, game.ride));
  drawPreview(t);
  drawSelection();
  for (const [id, g] of ghosts) {
    const p = room.peers.get(id)!;
    drawVehicle(g, colorOf(id), 0.55, settings.names ? p.name || 'Rider' : null, fxOutline(g.fx ?? 0));
  }
  if (pose && room.code && !mine && !vsHidden(room.me) && !raceHidden(room.me)) {
    if (game.ride?.paused && settings.onion) drawOnion(colorOf(room.me));
    drawVehicle(pose, colorOf(room.me), 1, null, fxOutline(fxPoseBits(game.ride)));
  }
  drawWeapons();
  drawCursors();
  ctx.restore();
  drawSelectRect();
}
