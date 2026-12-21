// Drawing the objects on the track (track/objects.ts) at time τ, and the
// ghost of one being placed. One drawing per hazard kind (DRAW, typed so a
// new kind must have one); pickups all share one look, a bobbing outlined badge
// with their picture (render/pickupArt.ts): round for collectables, a box for items.
import { ctx } from '../dom';
import { editor } from '../editor/editor';
import { sel } from '../editor/select';
import { ballPopped, eachBall, eachMissile, showMissileBursts } from '../game/hazards';
import { pickupThere } from '../game/pickups';
import { rideRunning } from '../game/ride';
import { rules } from '../mode/rules';
import type { Ride } from '../physics/body';
import { objOn } from '../track/content';
import {
  BALL_R, ferrisN, GONDOLA_W, gondolaHook, launchDir, MINE_R, MISSILE_R, muzzle, OBJ_INFO, objExt, objs, pendAt,
  pendLen, PEND_R, platAt, platW, SLOT_N, slabEnds, slotNotch, swingAt, tiltOf, wheelAngle, wheelR, type HazardKind, type Obj,
} from '../track/objects';
import { prop, propRad } from '../track/objProps';
import { COLLECTS, ITEMS, PICKUP_BADGE_R, PICKUP_BOB, type CollectId, type ItemId, type PickupId } from '../track/pickups';
import { drawGate } from './gate';
import { drawBelt, drawBubble, drawBumper, drawCannon, drawPad, padSel, drawSeesaw, drawTele, drawWind, seesawRest, slab, teleLink } from './gadgets';
import { ART_IDS, artSprite } from './pickupArt';
import { cam, viewBounds } from './camera';

const TAU = Math.PI * 2;

// Start loading every pickup's picture now, so none shows up empty.
for (const id of ART_IDS) artSprite(id);

/** Roughly on screen? (r: how far round a its parts reach) */
function visible(o: Obj, r: number): boolean {
  const b = viewBounds();
  return o.x1 + r >= b.x0 && o.x1 - r <= b.x1 && o.y1 + r >= b.y0 && o.y1 - r <= b.y1;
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

/** The ferris wheel: rim and spokes (not solid), each gondola's floor pinned at its middle to a spoke's end. */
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
    const c = gondolaHook(o, t, i);
    slab(c, GONDOLA_W, tilt, ['#dc2626', '#2563eb', '#16a34a'][i % 3], 'rgba(255,255,255,0.6)');
    // The pin through the floor's middle, on the spoke's end: the hub's grey.
    ctx.fillStyle = '#52525b';
    ctx.beginPath(); ctx.arc(c.x, c.y, 3.5, 0, TAU); ctx.fill();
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
  /** Draw it at τ = t (and shared time ms, for what's kept by claims: a launch pad). */
  draw: (o: Obj, t: number, ride: Ride | null, ms: number) => void;
  /** Its shots fly far from it: always drawn, wherever the view is. */
  far?: true;
  /**
   * Held still while it's being edited with the select tool, so turning it
   * or changing its swing shows exactly where it points (a pendulum, a swing,
   * a seesaw); also how it's drawn being placed.
   */
  rest?: (o: Obj) => void;
  /** What else shows while it's selected (a missile launcher's lock-on ring, a teleporter's link). */
  sel?: (o: Obj) => void;
}

const DRAW: Record<HazardKind, Drawing> = {
  spike: { draw: spikes },
  plat: { draw: platform },
  gate: { draw: drawGate },
  pend: { draw: pendulum, rest: swungRest },
  launch: { draw: launcher, far: true },
  swing: { draw: swing, rest: swungRest },
  missile: { draw: missiles, far: true, sel: lockRing },
  ferris: { draw: ferris },
  slot: { draw: slotWheel },
  mine: { draw: mine },
  bubble: { draw: drawBubble },
  wind: { draw: drawWind },
  bumper: { draw: drawBumper },
  belt: { draw: drawBelt },
  tele: { draw: drawTele, sel: teleLink },
  seesaw: { draw: (o, t, _r, ms) => drawSeesaw(o, t, ms), rest: seesawRest },
  pad: { draw: (o, _t, _r, ms) => drawPad(o, ms), sel: padSel },
  cannon: { draw: drawCannon },
};

/** A missile launcher, selected: how near its missiles lock on. */
function lockRing(o: Obj): void {
  ctx.strokeStyle = 'rgba(220,38,38,0.55)';
  ctx.lineWidth = 1.5 / cam.zoom;
  ctx.setLineDash([5 / cam.zoom, 4 / cam.zoom]);
  ctx.beginPath(); ctx.arc(o.x1, o.y1, prop(o, 'lock'), 0, TAU); ctx.stroke();
  ctx.setLineDash([]);
}

/** What shows of a selected object besides its outline (render/selection.ts). */
export function drawObjSel(o: Obj): void {
  if (OBJ_INFO[o.kind].cat === 'object') DRAW[o.kind as HazardKind].sel?.(o);
}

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

function drawObj(o: Obj, t: number, ride: Ride | null, ms: number): void {
  if (OBJ_INFO[o.kind].cat === 'object') DRAW[o.kind as HazardKind].draw(o, t, ride, ms);
  else drawPickup(o, t);
}

/** Every object near the view, at τ, that's in play. Balls our own ride popped, and pickups we took, are left out. */
export function drawObjects(t: number, ride: Ride | null, ms: number): void {
  if (!objs.size) return;
  for (const o of objs.values()) {
    if (!objOn(o.kind) || (o.kind === 'mine' && !pickupThere(o))) continue;
    if (OBJ_INFO[o.kind].cat !== 'object') { if (visible(o, 30) && pickupThere(o)) drawPickup(o, t); continue; }
    const d = DRAW[o.kind as HazardKind];
    if (!d.far && !visible(o, objExt(o))) continue;
    if (d.rest && heldStill(o)) d.rest(o); else d.draw(o, t, ride, ms);
  }
}

/** Being edited with the select tool (not while riding): kinds that have a rest drawing hold still. */
const heldStill = (o: Obj): boolean => sel.objs.has(o.id) && editor.tool === 'select' && rules.select && !rideRunning();

/** A pendulum or swing at rest, with how far it swings marked. */
function swungRest(o: Obj): void {
  const L = pendLen(o), amp = propRad(o, 'amp'), mid = Math.PI / 2 + propRad(o, 'rot');
  ctx.strokeStyle = '#a1a1aa';
  ctx.lineWidth = 1.5 / cam.zoom;
  ctx.setLineDash([5 / cam.zoom, 4 / cam.zoom]);
  ctx.beginPath(); ctx.arc(o.x1, o.y1, L, mid - amp, mid + amp); ctx.stroke();
  ctx.setLineDash([]);
  DRAW[o.kind as HazardKind].draw(o, 0, null, NaN);
}

/**
 * The object being placed, see-through and still: moving parts that change
 * speed with the drag (a pendulum's swing, a platform's trip) would jump about
 * at every pixel. The pendulum and swing hang at rest with their swing marked;
 * the platform shows at both ends of its trip. The rest are drawn as they are at τ.
 */
export function drawObjGhost(o: Obj, t: number): void {
  ctx.globalAlpha = 0.5;
  const d = OBJ_INFO[o.kind].cat === 'object' ? DRAW[o.kind as HazardKind] : null;
  if (d?.rest) d.rest(o);
  else if (o.kind === 'plat') {
    platform(o, 0);
    ctx.globalAlpha = 0.25;
    slab({ x: o.x2, y: o.y2 }, platW(o), tiltOf(o));
  } else drawObj(o, t, null, NaN);
  d?.sel?.(o);
  ctx.globalAlpha = 1;
}
