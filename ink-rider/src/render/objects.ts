// Drawing the objects on the track (track/objects.ts) at time τ, and the
// ghost of one being placed. One drawing per hazard kind (DRAW, typed so a
// new kind must have one); pickups all share one look, a bobbing outlined badge
// with their picture (render/pickupArt.ts): round for collectables, a box for items.
import { ctx } from '../dom';
import { ballPopped, eachBall, eachMissile, showMissileBursts } from '../game/hazards';
import { pickupThere } from '../game/pickups';
import type { Ride } from '../physics/body';
import { objOn } from '../track/content';
import {
  BALL_R, ferrisN, gateBar, gateH, GONDOLA_DROP, GONDOLA_W, gondolaHook, launchDir, MINE_R, MISSILE_R, muzzle, OBJ_INFO, objs, pendAt,
  pendLen, PEND_R, PLAT_TH, platAt, platW, SLOT_N, slabEnds, slotNotch, swingAt, tiltOf, wheelAngle, wheelR, type HazardKind, type Obj,
} from '../track/objects';
import { propRad } from '../track/objProps';
import { COLLECTS, ITEMS, PICKUP_BADGE_R, PICKUP_BOB, type CollectId, type ItemId, type PickupId } from '../track/pickups';
import { ART_IDS, artSprite } from './pickupArt';
import { cam, viewBounds } from './camera';

const TAU = Math.PI * 2;

// Start loading every pickup's picture now, so none shows up empty.
for (const id of ART_IDS) artSprite(id);

/** Roughly on screen? (r: how far its parts reach from its two points) */
function visible(o: Obj, r: number): boolean {
  const b = viewBounds();
  return Math.max(o.x1, o.x2) + r >= b.x0 && Math.min(o.x1, o.x2) - r <= b.x1 && Math.max(o.y1, o.y2) + r >= b.y0 && Math.min(o.y1, o.y2) - r <= b.y1;
}

/** Spikes: a strip of teeth on the side facing up. */
function spikes(o: Obj): void {
  const dx = o.x2 - o.x1, dy = o.y2 - o.y1, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l;
  let nx = -uy, ny = ux;
  if (ny > 0) { nx = -nx; ny = -ny; } // teeth up, whichever way it was dragged
  const n = Math.max(1, Math.round(l / 11)), w = l / n;
  ctx.fillStyle = '#9ca3af';
  ctx.strokeStyle = '#374151';
  ctx.lineWidth = 1.2;
  ctx.lineJoin = 'miter';
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const ax = o.x1 + ux * w * i, ay = o.y1 + uy * w * i;
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax + ux * w / 2 + nx * 11, ay + uy * w / 2 + ny * 11);
    ctx.lineTo(ax + ux * w, ay + uy * w);
  }
  ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#374151';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(o.x1, o.y1); ctx.lineTo(o.x2, o.y2); ctx.stroke();
}

function dashed(ax: number, ay: number, bx: number, by: number, color: string): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = 2 / cam.zoom;
  ctx.setLineDash([6 / cam.zoom, 5 / cam.zoom]);
  ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
  ctx.setLineDash([]);
}

function platform(o: Obj, t: number): void {
  dashed(o.x1, o.y1, o.x2, o.y2, 'rgba(15,118,110,0.35)');
  slab(platAt(o, t), platW(o), tiltOf(o));
}

/** A platform of width w centred at c, tilted by `tilt` (slabEnds), teal with light studs. */
function slab(c: { x: number; y: number }, w: number, tilt: number, fill = '#0f766e', studs = '#5eead4'): void {
  ctx.save();
  ctx.translate(c.x, c.y);
  if (tilt) ctx.rotate(tilt);
  ctx.fillStyle = fill;
  ctx.beginPath(); ctx.roundRect(-w / 2, -PLAT_TH, w, PLAT_TH * 2, PLAT_TH); ctx.fill();
  ctx.fillStyle = studs;
  for (let x = -w / 2 + 12; x < w / 2 - 8; x += 22) ctx.fillRect(x, -1.5, 8, 3);
  ctx.restore();
}

function gate(o: Obj, t: number): void {
  // The rails it slides on, then the bar: striped like a level crossing.
  ctx.strokeStyle = '#d4d4d8';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(o.x1 - 7, o.y1); ctx.lineTo(o.x1 - 7, o.y1 - gateH(o) * 2); ctx.moveTo(o.x1 + 7, o.y1); ctx.lineTo(o.x1 + 7, o.y1 - gateH(o) * 2); ctx.stroke();
  const [x1, y1, , y2] = gateBar(o, t);
  ctx.lineCap = 'butt';
  ctx.lineWidth = 9;
  ctx.strokeStyle = '#dc2626';
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x1, y2); ctx.stroke();
  ctx.strokeStyle = '#fff';
  ctx.setLineDash([10, 10]);
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x1, y2); ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineCap = 'round';
}

const pivot = (x: number, y: number): void => { ctx.fillStyle = '#3f3f46'; ctx.beginPath(); ctx.arc(x, y, 5, 0, TAU); ctx.fill(); };

function pendulum(o: Obj, t: number): void {
  const c = pendAt(o, t);
  ctx.strokeStyle = '#52525b';
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(o.x1, o.y1); ctx.lineTo(c.x, c.y); ctx.stroke();
  pivot(o.x1, o.y1);
  ctx.fillStyle = '#1f2937';
  ctx.beginPath(); ctx.arc(c.x, c.y, PEND_R, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.beginPath(); ctx.arc(c.x - 5, c.y - 5, 5, 0, TAU); ctx.fill();
}

/** A swing: two ropes from the pivot to the platform's ends; the platform keeps its tilt (level unless set). */
function swing(o: Obj, t: number): void {
  const c = swingAt(o, t), tilt = tiltOf(o), e = slabEnds(c, platW(o) - 12, tilt);
  ctx.strokeStyle = '#78716c';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(o.x1, o.y1); ctx.lineTo(e[0], e[1]);
  ctx.moveTo(o.x1, o.y1); ctx.lineTo(e[2], e[3]);
  ctx.stroke();
  pivot(o.x1, o.y1);
  slab(c, platW(o), tilt, '#92400e', '#fbbf24');
}

/** A launcher's body: a round base and a barrel along its aim. */
function barrel(o: Obj, color: string, width: number): void {
  const d = launchDir(o), m = muzzle(o);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'butt';
  ctx.beginPath(); ctx.moveTo(o.x1, o.y1); ctx.lineTo(m.x + d.x * 4, m.y + d.y * 4); ctx.stroke();
  ctx.lineCap = 'round';
  ctx.fillStyle = '#475569';
  ctx.beginPath(); ctx.arc(o.x1, o.y1, 12, 0, TAU); ctx.fill();
}

function launcher(o: Obj, t: number): void {
  barrel(o, '#334155', 11);
  ctx.fillStyle = '#d9f99d';
  ctx.strokeStyle = '#65a30d';
  ctx.lineWidth = 1.5;
  eachBall(o, t, (k, x, y) => {
    if (ballPopped(o, k)) return;
    ctx.beginPath(); ctx.arc(x, y, BALL_R, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y, BALL_R * 0.55, -0.6, 0.9); ctx.stroke();
  });
}

function missiles(o: Obj, t: number, ride: Ride | null): void {
  barrel(o, '#7f1d1d', 13);
  showMissileBursts(o, t);
  eachMissile(o, t, ride, (x, y, a) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.fillStyle = 'rgba(251,146,60,0.8)'; // the flame
    ctx.beginPath(); ctx.moveTo(-MISSILE_R * 1.4, -3); ctx.lineTo(-MISSILE_R * 3 - Math.random() * 5, 0); ctx.lineTo(-MISSILE_R * 1.4, 3); ctx.fill();
    ctx.fillStyle = '#e5e7eb';
    ctx.strokeStyle = '#374151';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.roundRect(-MISSILE_R * 1.6, -MISSILE_R * 0.6, MISSILE_R * 2.6, MISSILE_R * 1.2, MISSILE_R * 0.6); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#dc2626';
    ctx.beginPath(); ctx.moveTo(MISSILE_R * 1, -MISSILE_R * 0.6); ctx.lineTo(MISSILE_R * 1.9, 0); ctx.lineTo(MISSILE_R * 1, MISSILE_R * 0.6); ctx.fill();
    ctx.restore();
  });
}

/** The ferris wheel: rim and spokes (not solid), gondolas hanging level from the spoke ends. */
function ferris(o: Obj, t: number): void {
  const R = wheelR(o);
  ctx.strokeStyle = '#a1a1aa';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(o.x1, o.y1, R, 0, TAU); ctx.stroke();
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  const n = ferrisN(o), tilt = tiltOf(o);
  for (let i = 0; i < n; i++) { const h = gondolaHook(o, t, i); ctx.moveTo(o.x1, o.y1); ctx.lineTo(h.x, h.y); }
  ctx.stroke();
  ctx.fillStyle = '#52525b';
  ctx.beginPath(); ctx.arc(o.x1, o.y1, 9, 0, TAU); ctx.fill();
  for (let i = 0; i < n; i++) {
    const h = gondolaHook(o, t, i), c = { x: h.x, y: h.y + GONDOLA_DROP }, e = slabEnds(c, GONDOLA_W - 10, tilt);
    ctx.strokeStyle = '#71717a';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(h.x, h.y); ctx.lineTo(e[0], e[1]); ctx.moveTo(h.x, h.y); ctx.lineTo(e[2], e[3]); ctx.stroke();
    slab(c, GONDOLA_W, tilt, ['#dc2626', '#2563eb', '#16a34a'][i % 3], 'rgba(255,255,255,0.6)');
  }
}

/** The slot wheel: a disc with round notches cut from its rim. */
function slotWheel(o: Obj, t: number): void {
  const R = wheelR(o), a0 = wheelAngle(o, t);
  // The outline: the rim between notches, and each notch bitten in. b is
  // half the rim angle a notch takes; e where its edge meets the rim, seen from its centre.
  const r = Math.min(slotNotch(o), R * 1.9), b = 2 * Math.asin(r / (2 * R)), e = Math.PI / 2 + b / 2;
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < SLOT_N; i++) {
    const a = a0 + (i * TAU) / SLOT_N, next = a + TAU / SLOT_N;
    ctx.arc(o.x1, o.y1, R, a + b, next - b);
    ctx.arc(o.x1 + Math.cos(next) * R, o.y1 + Math.sin(next) * R, r, next - e, next + e, true);
  }
  ctx.closePath();
  ctx.fillStyle = '#334155';
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.restore();
  // Spokes painted on, to see it turn.
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 4;
  ctx.beginPath();
  for (let i = 0; i < SLOT_N; i++) {
    const a = a0 + ((i + 0.5) * TAU) / SLOT_N;
    ctx.moveTo(o.x1, o.y1); ctx.lineTo(o.x1 + Math.cos(a) * R * 0.7, o.y1 + Math.sin(a) * R * 0.7);
  }
  ctx.stroke();
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath(); ctx.arc(o.x1, o.y1, 8, 0, TAU); ctx.fill();
}

function mine(o: Obj): void {
  const blink = Math.floor(performance.now() / 500) % 2 === 0;
  ctx.fillStyle = '#374151';
  ctx.beginPath(); ctx.ellipse(o.x1, o.y1 - 2, MINE_R + 3, MINE_R * 0.7, 0, Math.PI, TAU); ctx.fill();
  ctx.fillStyle = '#1f2937';
  ctx.fillRect(o.x1 - MINE_R - 4, o.y1 - 3, MINE_R * 2 + 8, 5);
  ctx.fillStyle = blink ? '#ef4444' : '#7f1d1d';
  ctx.beginPath(); ctx.arc(o.x1, o.y1 - MINE_R * 0.7, 2.6, 0, TAU); ctx.fill();
}

interface Drawing {
  draw: (o: Obj, t: number, ride: Ride | null) => void;
  /** How far its parts reach from its two points, for culling (Infinity: always drawn, its shots fly far). */
  r: (o: Obj) => number;
}

const DRAW: Record<HazardKind, Drawing> = {
  spike: { draw: spikes, r: () => 20 },
  plat: { draw: platform, r: (o) => platW(o) / 2 + 10 },
  gate: { draw: gate, r: (o) => gateH(o) * 2 + 10 },
  pend: { draw: pendulum, r: (o) => pendLen(o) + PEND_R },
  launch: { draw: launcher, r: () => Infinity },
  swing: { draw: swing, r: (o) => pendLen(o) + platW(o) / 2 },
  missile: { draw: missiles, r: () => Infinity },
  ferris: { draw: ferris, r: (o) => wheelR(o) + GONDOLA_DROP + GONDOLA_W },
  slot: { draw: slotWheel, r: (o) => wheelR(o) + 10 },
  mine: { draw: mine, r: () => 20 },
};

/** How big a pickup's picture shows inside its badge, in world units. */
const ART_SIZE = 19;

/** A pickup: a badge bobbing over the track, outlined in its colour, with its picture upright on screen. */
export function drawPickup(o: Obj, t: number): void {
  const p = o.kind.slice(2), item = o.kind[0] === 'i';
  const info = item ? ITEMS[p as ItemId] : COLLECTS[p as CollectId];
  const y = o.y1 + Math.sin(t * 3 + o.x1 * 0.01) * PICKUP_BOB, R = PICKUP_BADGE_R;
  ctx.save();
  ctx.translate(o.x1, y);
  ctx.rotate(-cam.rot);
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = info.color;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  if (item) ctx.roundRect(-R, -R, R * 2, R * 2, 5); else ctx.arc(0, 0, R, 0, TAU);
  ctx.fill(); ctx.stroke();
  const art = artSprite(p as PickupId);
  if (art) {
    // An image, not text: placed exactly, so it stays centred in its badge as the view moves.
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(art, -ART_SIZE / 2, -ART_SIZE / 2, ART_SIZE, ART_SIZE);
  }
  ctx.restore();
}

function drawObj(o: Obj, t: number, ride: Ride | null): void {
  if (OBJ_INFO[o.kind].cat === 'object') DRAW[o.kind as HazardKind].draw(o, t, ride);
  else drawPickup(o, t);
}

/** Every object near the view, at τ, that's in play. Balls our own ride popped, and pickups we took, are left out. */
export function drawObjects(t: number, ride: Ride | null): void {
  if (!objs.size) return;
  for (const o of objs.values()) {
    if (!objOn(o.kind) || (o.kind === 'mine' && !pickupThere(o))) continue;
    if (OBJ_INFO[o.kind].cat !== 'object') { if (visible(o, 30) && pickupThere(o)) drawPickup(o, t); continue; }
    const d = DRAW[o.kind as HazardKind], r = d.r(o);
    if (r === Infinity || visible(o, r)) d.draw(o, t, ride);
  }
}

/**
 * The object being placed, see-through and still: moving parts that change
 * speed with the drag (a pendulum's swing, a platform's trip) would jump about
 * at every pixel. The pendulum and swing hang at rest with their swing marked;
 * the platform shows at both ends of its trip. The rest are drawn as they are at τ.
 */
export function drawObjGhost(o: Obj, t: number): void {
  ctx.globalAlpha = 0.5;
  if (o.kind === 'pend' || o.kind === 'swing') {
    const L = pendLen(o), amp = propRad(o, 'amp');
    ctx.strokeStyle = '#a1a1aa';
    ctx.lineWidth = 1.5 / cam.zoom;
    ctx.setLineDash([5 / cam.zoom, 4 / cam.zoom]);
    ctx.beginPath(); ctx.arc(o.x1, o.y1, L, Math.PI / 2 - amp, Math.PI / 2 + amp); ctx.stroke();
    ctx.setLineDash([]);
    DRAW[o.kind].draw(o, 0, null);
  } else if (o.kind === 'plat') {
    platform(o, 0);
    ctx.globalAlpha = 0.25;
    slab({ x: o.x2, y: o.y2 }, platW(o), tiltOf(o));
  } else drawObj(o, t, null);
  ctx.globalAlpha = 1;
}
