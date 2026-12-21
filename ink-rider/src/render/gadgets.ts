// Drawing the gadgets (track/gadgets.ts) at τ, and the slab every platform-like
// thing shares. Moving bits (wind streaks, belt chevrons, motes) are closed
// forms of τ too, so they look the same on every screen.
import { ctx } from '../dom';
import { bumperLit, teleCooling, triggeredSince } from '../game/gadgets';
import type { Ride } from '../physics/body';
import { PLAT_TH, type Obj } from '../track/objects';
import {
  BARREL, BARREL_HW, beltV, CANNON_SCALE, PADDLE_TH, bubbleR, bumperBar, bumperEnds, bumperR, BUMPER_TH, cannonAim, CANNON_BASE, GADGET_TH, padAt, padAxis, padEnds,
  padFlip, padOut, paddleAngle, padStroke, padWaiting, plankEnds, PORTAL_R, seesawSide, seesawTouch, windW,
} from '../track/gadgets';
import { dirAB, len, TAU } from '../track/geom';
import { prop, propRad } from '../track/objProps';
import type { Vec } from '../util/math';
import { cam } from './camera';
import { drawHead } from './person';

/** How far a rider in a cannon leans from upright towards the barrel's line: 0 upright, 1 along it. */
const LEAN = 0.55;

/**
 * The other riders' centres this frame (render/scene.ts fills it from their
 * poses): what they do to a gadget (a bumper lighting up, a loaded cannon) is
 * seen from where they are, so nothing more goes over the network for it.
 */
export const others: Vec[] = [];
const otherNear = (x: number, y: number, r: number): boolean => others.some((p) => (p.x - x) ** 2 + (p.y - y) ** 2 < r * r);

/** A platform of width w centred at c, tilted by `tilt`, with light studs. */
export function slab(c: Vec, w: number, tilt: number, fill = '#0f766e', studs = '#5eead4', th = PLAT_TH): void {
  ctx.save();
  ctx.translate(c.x, c.y);
  if (tilt) ctx.rotate(tilt);
  ctx.fillStyle = fill;
  ctx.beginPath(); ctx.roundRect(-w / 2, -th, w, th * 2, th); ctx.fill();
  ctx.fillStyle = studs;
  for (let x = -w / 2 + 12; x < w / 2 - 8; x += 22) ctx.fillRect(x, -1.5, 8, 3);
  ctx.restore();
}

/** A steady pseudo-random number in 0..1 for i (the same on every screen). */
const hash = (i: number): number => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

// ---- Zero-G bubble

export function drawBubble(o: Obj, t: number): void {
  const R = bubbleR(o), g = prop(o, 'g'), hue = g < 0 ? '249,115,22' : '139,92,246';
  const grad = ctx.createRadialGradient(o.x1, o.y1, R * 0.2, o.x1, o.y1, R);
  grad.addColorStop(0, `rgba(${hue},0.04)`);
  grad.addColorStop(1, `rgba(${hue},0.16)`);
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.arc(o.x1, o.y1, R, 0, TAU); ctx.fill();
  ctx.strokeStyle = `rgba(${hue},0.45)`;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(o.x1, o.y1, R, 0, TAU); ctx.stroke();
  // Motes drifting round, slowly.
  ctx.fillStyle = `rgba(${hue},0.45)`;
  const n = Math.min(24, Math.round(R / 12));
  for (let i = 0; i < n; i++) {
    const a = hash(i) * TAU + t * (0.15 + hash(i + 50) * 0.2) * (i % 2 ? 1 : -1), r = R * (0.15 + 0.75 * hash(i + 99));
    const x = o.x1 + Math.cos(a) * r, y = o.y1 + Math.sin(a) * r + Math.sin(t * 0.9 + i) * 4;
    ctx.beginPath(); ctx.arc(x, y, 1.5 + hash(i + 7) * 2, 0, TAU); ctx.fill();
  }
}

// ---- Wind tunnel

export function drawWind(o: Obj, t: number): void {
  const L = len(o), w = windW(o), d = dirAB(o), v = prop(o, 'v');
  ctx.save();
  ctx.translate(o.x1, o.y1);
  ctx.rotate(Math.atan2(d.y, d.x));
  ctx.fillStyle = 'rgba(14,165,233,0.07)';
  ctx.beginPath(); ctx.roundRect(0, -w / 2, L, w, 8); ctx.fill();
  ctx.strokeStyle = 'rgba(14,165,233,0.25)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([8, 6]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.clip();
  // Streaks blowing along it: each in its own lane, at the wind's pace (a little slower, so they read).
  const n = Math.min(60, Math.round((L * w) / 2500) + 4), span = L + 60;
  ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const lane = (hash(i) - 0.5) * w * 0.9, l = 14 + hash(i + 3) * 26, x = ((t * v * 0.5 + hash(i + 11) * span) % span) - 30;
    ctx.strokeStyle = `rgba(14,165,233,${0.25 + hash(i + 5) * 0.3})`;
    ctx.lineWidth = 1 + hash(i + 9);
    ctx.beginPath(); ctx.moveTo(x, lane); ctx.lineTo(x + l, lane + Math.sin(t * 3 + i) * 1.5); ctx.stroke();
  }
  ctx.restore();
}

// ---- Bumper: dark grey, an outer ring and a slightly smaller core joined by spokes

/** How long a bumper stays lit after it throws someone, ms. */
const LIT_MS = 180;
/** Another rider this close to a bumper's edge is taken to be hitting it. */
const OTHER_HIT = 26;
/** The light channel between a bumper's ring and its core. */
const GAP = '#d4d4d8';

export function drawBumper(o: Obj): void {
  const since = performance.now() - (bumperLit.get(o.id) ?? -1e9), bar = bumperBar(o);
  const reach = (bar ? BUMPER_TH : bumperR(o)) + OTHER_HIT;
  const hit = bar ? (() => { const e = bumperEnds(o); return otherNear((e[0] + e[2]) / 2, (e[1] + e[3]) / 2, reach + Math.hypot(e[2] - e[0], e[3] - e[1]) / 2); })() : otherNear(o.x1, o.y1, reach);
  const k = since < LIT_MS ? 1 - since / LIT_MS : hit ? 0.6 : 0;
  const ring = k ? `rgb(${63 + 180 * k},${63 + 100 * k},${70 - 40 * k})` : '#3f3f46', core = k ? '#a1a1aa' : '#27272a', spoke = '#52525b';
  ctx.save();
  ctx.translate(o.x1, o.y1);
  if (bar) {
    const e = bumperEnds(o), w = Math.hypot(e[2] - e[0], e[3] - e[1]), th = BUMPER_TH * (1 + 0.15 * k);
    ctx.rotate(Math.atan2(e[3] - e[1], e[2] - e[0]));
    // Spokes across the gap, then the core, then the ring round it all.
    // The light channel between ring and core, crossed by a tick every 40 px or so.
    ctx.fillStyle = GAP;
    ctx.beginPath(); ctx.roundRect(-w / 2 - th, -th, w + th * 2, th * 2, th); ctx.fill();
    ctx.strokeStyle = spoke; ctx.lineWidth = 2;
    ctx.beginPath();
    const n = Math.max(2, Math.round(w / 40));
    for (let i = 0; i <= n; i++) { const x = -w / 2 + (w * i) / n; ctx.moveTo(x, -th + 2); ctx.lineTo(x, th - 2); }
    ctx.stroke();
    ctx.fillStyle = core;
    ctx.beginPath(); ctx.roundRect(-w / 2 - th * 0.45, -th * 0.45, w + th * 0.9, th * 0.9, th * 0.45); ctx.fill();
    ctx.strokeStyle = ring; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.roundRect(-w / 2 - th + 1.75, -th + 1.75, w + th * 2 - 3.5, th * 2 - 3.5, th - 1.75); ctx.stroke();
  } else {
    const r = bumperR(o) * (1 + 0.12 * k), core = r * 0.62;
    ctx.fillStyle = GAP;
    ctx.beginPath(); ctx.arc(0, 0, r - 1, 0, TAU); ctx.fill();
    ctx.strokeStyle = spoke; ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + (i * TAU) / 4; ctx.moveTo(Math.cos(a) * core, Math.sin(a) * core); ctx.lineTo(Math.cos(a) * (r - 3), Math.sin(a) * (r - 3)); }
    ctx.stroke();
    ctx.fillStyle = k ? '#a1a1aa' : '#27272a';
    ctx.beginPath(); ctx.arc(0, 0, core, 0, TAU); ctx.fill();
    // A soft highlight on the core, so it reads as a rubber dome.
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath(); ctx.arc(-core * 0.3, -core * 0.3, core * 0.45, 0, TAU); ctx.fill();
    ctx.strokeStyle = ring; ctx.lineWidth = Math.max(3, r * 0.16);
    ctx.beginPath(); ctx.arc(0, 0, r - ctx.lineWidth / 2, 0, TAU); ctx.stroke();
  }
  ctx.restore();
}

// ---- Conveyor belt

export function drawBelt(o: Obj, t: number): void {
  const L = len(o), d = dirAB(o), v = beltV(o), th = GADGET_TH;
  ctx.save();
  ctx.translate(o.x1, o.y1);
  ctx.rotate(Math.atan2(d.y, d.x));
  ctx.fillStyle = '#1f2937';
  ctx.beginPath(); ctx.roundRect(-th, -th, L + th * 2, th * 2, th); ctx.fill();
  ctx.save();
  ctx.clip();
  // Chevrons riding the belt, pointing the way it runs.
  const gap = 18, off = (((t * v) % gap) + gap) % gap, s = Math.sign(v) || 1;
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let x = -gap + off; x < L + gap; x += gap) { ctx.moveTo(x - 3 * s, -4); ctx.lineTo(x + 3 * s, 0); ctx.lineTo(x - 3 * s, 4); }
  ctx.stroke();
  ctx.restore();
  // Its rollers at both ends, turning with it.
  for (const x of [0, L]) {
    ctx.fillStyle = '#6b7280';
    ctx.beginPath(); ctx.arc(x, 0, th - 1.5, 0, TAU); ctx.fill();
    const a = (t * v) / (th - 1.5);
    ctx.strokeStyle = '#d1d5db';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + Math.cos(a) * (th - 2.5), Math.sin(a) * (th - 2.5)); ctx.stroke();
  }
  ctx.restore();
}

// ---- Teleporter

let armPath: Path2D | null = null;

/**
 * One arm of a portal's spiral, as a smooth filled shape (made once): it
 * winds in from just inside the rim, thin where it starts, fattest a little
 * way in, thinning to the middle. Its edges are quadratic curves through the
 * midpoints of points along it, so it stays smooth with few points; opaque,
 * so nothing shows through where pieces meet.
 */
function spiralArm(): Path2D {
  if (armPath) return armPath;
  const R = PORTAL_R, turns = 1.4, steps = 24, r0 = R - 6, r1 = 3;
  const width = (u: number): number => 3.4 * Math.min(1, u / 0.15) * (1 - 0.8 * u);
  const left: Vec[] = [], right: Vec[] = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps, r = r0 - u * (r0 - r1), a = u * turns * TAU, h = width(u) / 2;
    left.push({ x: Math.cos(a) * (r + h), y: Math.sin(a) * (r + h) });
    right.push({ x: Math.cos(a) * (r - h), y: Math.sin(a) * (r - h) });
  }
  const path = new Path2D();
  const curve = (pts: Vec[]): void => {
    for (let k = 1; k < pts.length - 1; k++) path.quadraticCurveTo(pts[k].x, pts[k].y, (pts[k].x + pts[k + 1].x) / 2, (pts[k].y + pts[k + 1].y) / 2);
    path.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
  };
  path.moveTo(left[0].x, left[0].y);
  curve(left);
  right.reverse();
  path.lineTo(right[0].x, right[0].y);
  curve(right);
  path.closePath();
  return (armPath = path);
}

function portal(x: number, y: number, t: number, color: string, dim: boolean, spin: number): void {
  const R = PORTAL_R;
  ctx.save();
  ctx.globalAlpha *= dim ? 0.35 : 1;
  ctx.translate(x, y);
  const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, R);
  grad.addColorStop(0, 'rgba(255,255,255,0.95)');
  grad.addColorStop(0.35, `${color}66`);
  grad.addColorStop(1, `${color}10`);
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill();
  // Three arms winding in to the middle (spiralArm: made once), turned as it spins.
  ctx.fillStyle = color;
  ctx.rotate(t * 2.4 * spin);
  if (spin < 0) ctx.scale(1, -1); // the other way round: its mirror image
  const arm = spiralArm();
  for (let k = 0; k < 3; k++) { ctx.fill(arm); ctx.rotate(TAU / 3); }
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(0, 0, R - 1.5, 0, TAU); ctx.stroke();
  ctx.restore();
}

export function drawTele(o: Obj, t: number, ride: Ride | null): void {
  const dim = teleCooling(ride, o), two = prop<boolean>(o, 'two');
  portal(o.x1, o.y1, t, '#3b82f6', dim, 1);
  portal(o.x2, o.y2, t, two ? '#3b82f6' : '#f97316', dim, -1);
}

/** Selected or being placed: where it takes you. */
export function teleLink(o: Obj): void {
  ctx.strokeStyle = 'rgba(59,130,246,0.6)';
  ctx.lineWidth = 2 / cam.zoom;
  ctx.setLineDash([3 / cam.zoom, 6 / cam.zoom]);
  ctx.beginPath(); ctx.moveTo(o.x1, o.y1); ctx.lineTo(o.x2, o.y2); ctx.stroke();
  ctx.setLineDash([]);
}

// ---- Seesaw

/** Its plank at side s, bolted through the middle (no stand: it hangs on its pivot wherever it is put). */
function seesawAt(o: Obj, s: number): void {
  const e = plankEnds(o, s);
  slab({ x: o.x1, y: o.y1 }, prop(o, 'w'), Math.atan2(e[3] - e[1], e[2] - e[0]), '#b45309', '#fde68a', GADGET_TH);
  ctx.fillStyle = '#374151';
  ctx.beginPath(); ctx.arc(o.x1, o.y1, 7, 0, TAU); ctx.fill();
  ctx.fillStyle = '#d1d5db';
  ctx.beginPath(); ctx.arc(o.x1, o.y1, 3, 0, TAU); ctx.fill();
}

export function drawSeesaw(o: Obj, t: number, ms: number): void {
  seesawAt(o, seesawSide(o, t, seesawTouch(o) ? triggeredSince(o, ms) : null));
}

/** Held still while selected: at rest, both its sides marked. */
export function seesawRest(o: Obj): void {
  ctx.save();
  ctx.globalAlpha *= 0.3;
  seesawAt(o, 1);
  ctx.restore();
  seesawAt(o, -1);
}

// ---- Launch pad

/** Trembling while it waits to go (only drawn: the physics' pad holds still), px. */
const tremble = (o: Obj, since: number | null): number => (padWaiting(o, since) ? Math.sin(performance.now() / 18) * 1.2 : 0);

export function drawPad(o: Obj, ms: number): void {
  const since = triggeredSince(o, ms), out = padOut(o, since) + tremble(o, since), w = prop(o, 'w');
  if (padFlip(o)) {
    // A catapult: a hinge block at a, the paddle turning about it.
    const a = paddleAngle(o, out);
    ctx.fillStyle = '#3f3f46';
    ctx.beginPath(); ctx.roundRect(o.x1 - 10, o.y1 - 6, 20, 18, 4); ctx.fill();
    slab({ x: o.x1 + (Math.cos(a) * w) / 2, y: o.y1 + (Math.sin(a) * w) / 2 }, w, a, '#15803d', '#bbf7d0', PADDLE_TH);
    ctx.fillStyle = '#d4d4d8';
    ctx.beginPath(); ctx.arc(o.x1, o.y1, 3.5, 0, TAU); ctx.fill();
    return;
  }
  const rot = propRad(o, 'rot'), c = padAt(o, out);
  ctx.save();
  ctx.translate(o.x1, o.y1);
  ctx.rotate(rot);
  // The base and the spring up to the pad (along "up", -y, in its own frame).
  ctx.fillStyle = '#52525b';
  ctx.beginPath(); ctx.roundRect(-w / 2 + 6, 4, w - 12, 6, 3); ctx.fill();
  ctx.strokeStyle = '#a1a1aa';
  ctx.lineWidth = 2;
  ctx.beginPath();
  const n = 6;
  for (let i = 0; i <= n; i++) ctx.lineTo((i % 2 ? 1 : -1) * w * 0.18, 4 + ((-out - 4) * i) / n);
  ctx.stroke();
  ctx.restore();
  slab(c, w, rot, '#15803d', '#bbf7d0', GADGET_TH);
}

/** Selected: where it goes and the way it throws. */
export function padSel(o: Obj): void {
  const e = padEnds(o, padStroke(o)), z = cam.zoom;
  ctx.save();
  ctx.strokeStyle = 'rgba(21,128,61,0.55)';
  ctx.fillStyle = 'rgba(21,128,61,0.55)';
  ctx.lineWidth = 2 / z;
  ctx.setLineDash([4 / z, 5 / z]);
  let from: Vec, dir: Vec;
  if (padFlip(o)) {
    const w = prop(o, 'w'), a0 = paddleAngle(o, 0), a1 = paddleAngle(o, padStroke(o));
    ctx.beginPath(); ctx.arc(o.x1, o.y1, w, Math.min(a0, a1), Math.max(a0, a1)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(e[0], e[1]); ctx.lineTo(e[2], e[3]); ctx.stroke();
    // The tip leaves at right angles to the paddle, the way it was turning.
    const s = Math.sign(a0 - a1);
    from = { x: e[2], y: e[3] }; dir = { x: Math.sin(a1) * s, y: -Math.cos(a1) * s };
  } else {
    const c = padAt(o, padStroke(o));
    ctx.beginPath(); ctx.moveTo(e[0], e[1]); ctx.lineTo(e[2], e[3]); ctx.stroke();
    from = c; dir = padAxis(o);
  }
  ctx.setLineDash([]);
  const L = 46, tip = { x: from.x + dir.x * L, y: from.y + dir.y * L }, h = 9;
  ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(tip.x, tip.y); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(tip.x + dir.x * 4, tip.y + dir.y * 4);
  ctx.lineTo(tip.x - dir.x * h - dir.y * h * 0.6, tip.y - dir.y * h + dir.x * h * 0.6);
  ctx.lineTo(tip.x - dir.x * h + dir.y * h * 0.6, tip.y - dir.y * h - dir.x * h * 0.6);
  ctx.closePath(); ctx.fill();
  ctx.restore();
}

// ---- Cannon: a carriage wheel at a and a barrel big enough to hold a rider

/**
 * Who is in each cannon this frame: its id → their colour (render/scene.ts
 * fills it, for us and from the others' poses). A rider in a cannon isn't
 * drawn: their helmet shows in its mouth instead.
 */
export const cannonRiders = new Map<string, string>();

function barrel(o: Obj, a: number, rider: string | undefined): void {
  // Drawn in its own units (70 long), scaled to its size (CANNON_SCALE).
  const S = CANNON_SCALE, hw = BARREL_HW / S, b = hw - 6, L = BARREL / S, grey = '#4b5563';
  ctx.save();
  ctx.translate(o.x1, o.y1);
  ctx.rotate(a);
  ctx.scale(S, S);
  // The breech cap behind the wheel and its knob (the cascabel), short enough
  // to stay clear of the ground at the usual aims; the carriage covers its middle.
  ctx.fillStyle = grey;
  ctx.beginPath(); ctx.arc(-17, 0, 3.5, 0, TAU); ctx.fill();
  ctx.fillStyle = '#1f2937';
  ctx.beginPath(); ctx.roundRect(-15, -hw + 11, 19, (hw - 11) * 2, hw - 11); ctx.fill();
  // The barrel: straight, rounded at the breech, swelling out just before the muzzle.
  ctx.beginPath();
  ctx.moveTo(-4, -b);
  ctx.lineTo(L - 18, -b);
  ctx.quadraticCurveTo(L - 10, -b, L - 8, -hw + 2);
  ctx.lineTo(L - 8, hw - 2);
  ctx.quadraticCurveTo(L - 10, b, L - 18, b);
  ctx.lineTo(-4, b);
  ctx.arc(-4, 0, b, Math.PI / 2, -Math.PI / 2);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  ctx.fillRect(-2, -b + 3, L - 22, 4);
  // A band halfway along, clear of the wheel.
  ctx.fillStyle = grey;
  ctx.beginPath(); ctx.roundRect(30, -b - 2, 6, b * 2 + 4, 2); ctx.fill();
  // The muzzle: a lip with rounded corners, and the bore, a dark opening set
  // just back from its face, so the mouth reads as a hole, not a flat end.
  const face = L + 1, boreX = face - 3;
  ctx.beginPath(); ctx.roundRect(L - 9, -hw - 1, 10, hw * 2 + 2, 4); ctx.fill();
  ctx.fillStyle = '#0b0f17';
  ctx.beginPath(); ctx.ellipse(boreX, 0, 3, hw - 8, 0, 0, TAU); ctx.fill();
  if (rider) {
    // Whoever is in it, coming out of the bore: their head (drawn as on
    // their vehicle: face, helmet in their colour, visor) leaning partway
    // from upright on screen towards the barrel's line (LEAN), facing the
    // way it aims, and their shoulders running back down the barrel; what
    // is behind the bore's centre line is hidden in it.
    const k = 1 / S, sUp = { x: -Math.sin(a), y: -Math.cos(a) }, sFwd = Math.cos(a) >= 0 ? { x: Math.cos(a), y: -Math.sin(a) } : { x: -Math.cos(a), y: Math.sin(a) }; // screen up and forward, in the barrel's frame
    const ux = sUp.x * (1 - LEAN) + LEAN, uy = sUp.y * (1 - LEAN), ul = Math.hypot(ux, uy) || 1, up = { x: ux / ul, y: uy / ul };
    let fwd = { x: -up.y, y: up.x };
    if (fwd.x * sFwd.x + fwd.y * sFwd.y < 0) fwd = { x: -fwd.x, y: -fwd.y };
    ctx.save();
    ctx.beginPath(); ctx.rect(boreX, -hw - 20, 60, hw * 2 + 40); ctx.clip();
    ctx.translate(face + 9, 0);
    ctx.scale(k, k);
    // The neck down from the head, then the shoulders back into the barrel (in head units).
    const neck = { x: -up.x * 7, y: -up.y * 7 };
    ctx.strokeStyle = rider; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(-up.x * 3, -up.y * 3); ctx.lineTo(neck.x, neck.y); ctx.lineTo(neck.x - 24, neck.y); ctx.stroke();
    drawHead({ x: 0, y: 0 }, rider, up, fwd);
    ctx.restore();
  }
  ctx.restore();
}

function carriage(o: Obj): void {
  // In the cannon's own units, like the barrel.
  const S = CANNON_SCALE, r = CANNON_BASE / S;
  ctx.save();
  ctx.translate(o.x1, o.y1);
  ctx.scale(S, S);
  o = { ...o, x1: 0, y1: 0 };
  ctx.fillStyle = '#78350f';
  ctx.beginPath(); ctx.arc(o.x1, o.y1, r, 0, TAU); ctx.fill();
  // Its rim, darker, so it reads as a wheel against the dark barrel.
  ctx.strokeStyle = '#5b2a0e';
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(o.x1, o.y1, r - 1.25, 0, TAU); ctx.stroke();
  ctx.strokeStyle = '#a16207';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < 3; i++) { const a = (i * TAU) / 6; ctx.moveTo(o.x1 - Math.cos(a) * (r - 4), o.y1 - Math.sin(a) * (r - 4)); ctx.lineTo(o.x1 + Math.cos(a) * (r - 4), o.y1 + Math.sin(a) * (r - 4)); }
  ctx.stroke();
  ctx.fillStyle = '#d6d3d1';
  ctx.beginPath(); ctx.arc(o.x1, o.y1, 5, 0, TAU); ctx.fill();
  ctx.restore();
}

export function drawCannon(o: Obj, t: number): void {
  // Where a swinging aim goes.
  if (prop<boolean>(o, 'sweep')) {
    const base = Math.atan2(o.y2 - o.y1, o.x2 - o.x1), amp = propRad(o, 'amp');
    ctx.strokeStyle = 'rgba(100,116,139,0.35)';
    ctx.lineWidth = 2 / cam.zoom;
    ctx.setLineDash([4 / cam.zoom, 4 / cam.zoom]);
    ctx.beginPath(); ctx.arc(o.x1, o.y1, BARREL + 10, base - amp, base + amp); ctx.stroke();
    ctx.setLineDash([]);
  }
  barrel(o, cannonAim(o, t), cannonRiders.get(o.id));
  carriage(o);
}
