// The vehicle picker, top right while the host is in the menus (and while
// drawing in versus): your rider on the vehicle you picked, in your colour.
import { $, drawOn } from '../dom';
import { cycleVehicle, game } from '../game/ride';
import { createRide } from '../physics/body';
import { VEHICLES } from '../physics/vehicles';
import { drawVehicle, type DrawPose } from '../render/vehicles';
import { nameOf, room } from '../state';
import { colorOf } from '../util/color';
import { setIcon } from './icons';

let shown = '';

/** A vehicle standing still, far from any track (createRide lifts it off nearby lines). */
function standingPose(): DrawPose {
  const ride = createRide(game.vehicle, { x: -1e5, y: -1e5 }, true, 0);
  return { v: ride.v, dir: 1, crashed: false, pts: ride.pts.map((p) => ({ x: p.x, y: p.y, kind: p.kind, ang: 0, r: p.r })) };
}

/** Draw the preview, if anything about it changed (or `force`). */
export function renderPicker(force = false): void {
  if ($('picker').hidden) return;
  const key = `${game.vehicle}|${room.me}|${room.myName}`;
  if (key === shown && !force) return;
  shown = key;
  const c = $<HTMLCanvasElement>('pickCanvas'), dpr = window.devicePixelRatio || 1;
  const w = c.clientWidth || 154, h = c.clientHeight || 96;
  c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
  const g = c.getContext('2d')!;
  const pose = standingPose();
  // Fit the vehicle and its rider (who stands up to ~70 px above the wheels).
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of pose.pts) { x0 = Math.min(x0, p.x - (p.r || 6)); x1 = Math.max(x1, p.x + (p.r || 6)); y0 = Math.min(y0, p.y - (p.r || 6)); y1 = Math.max(y1, p.y + (p.r || 6)); }
  y0 -= 30;
  const k = Math.min((w - 12) / (x1 - x0), (h - 10) / (y1 - y0), 1.6);
  g.setTransform(dpr * k, 0, 0, dpr * k, dpr * (w / 2 - k * (x0 + x1) / 2), dpr * (h / 2 - k * (y0 + y1) / 2));
  g.clearRect(x0 - 100, y0 - 100, x1 - x0 + 200, y1 - y0 + 200);
  // The ground under the wheels.
  g.strokeStyle = '#d1d5db'; g.lineWidth = 2 / k;
  g.beginPath(); g.moveTo(x0 - 40, y1 + 1); g.lineTo(x1 + 40, y1 + 1); g.stroke();
  drawOn(g, () => drawVehicle(pose, colorOf(room.me), 1, null));
  $('pickName').textContent = VEHICLES[game.vehicle].name;
  setIcon($('pickOpen'), game.vehicle);
  $('pickOpen').title = `Pick a vehicle: ${VEHICLES[game.vehicle].name}`;
  $('pickWho').innerHTML = `<span class="dot" style="background:${colorOf(room.me)}"></span>`;
  $('pickWho').append(nameOf(room.me));
}

export function initPicker(): void {
  $('pickPrev').onclick = () => { cycleVehicle(-1); renderPicker(); };
  $('pickNext').onclick = () => { cycleVehicle(1); renderPicker(); };
  // On a phone the picker folds down to an icon in the corner, out of the way (see the CSS).
  $('pickMin').onclick = () => $('picker').classList.add('min');
  $('pickOpen').onclick = () => { $('picker').classList.remove('min'); renderPicker(true); };
}
