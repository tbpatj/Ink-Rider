// Vehicle drawings, in each vehicle's own drawing space (y up, see
// physics/frame.ts), plus the name label over other players.
import { ctx } from '../dom';
import { frameOf, type DrawFrame } from '../physics/frame';
import { pedals } from '../physics/rider';
import { isGroundKind, VEHICLES, type PointKind, type VehicleId } from '../physics/vehicles';
import type { Vec } from '../util/math';
import { cam, worldUp } from './camera';
import { drawOutlined } from './outline';
import { drawRag, drawRider } from './person';
import { drawRunner } from './runner';
import { arcPts, dot, INK, limb, poly, SKIN } from './primitives';

/** A point of a vehicle as drawn: ours from the physics, others' from their poses. */
export interface PosePoint extends Vec {
  kind: PointKind;
  /** Wheel angle. */
  ang: number;
  r?: number;
}

export interface DrawPose {
  v: VehicleId;
  dir: number;
  crashed: boolean;
  paused?: boolean;
  pts: PosePoint[];
  /** Effects on the rider (game/effects.ts FX bits), drawn as an outline. */
  fx?: number;
  /** On foot: the animation's pose (character/anim/pose.ts), and how far round it faces (-1..1). */
  body?: ArrayLike<number>;
  face?: number;
  /** The cannon they're sitting in (object id), if any: drawn as their head in its mouth, not their vehicle. */
  cannon?: string;
}

interface WheelStyle {
  tyre?: number;
  spokes?: number;
  hub?: string;
  hubR?: number;
  lugs?: number;
}

function drawWheel(p: PosePoint, r: number, o: WheelStyle = {}): void {
  const tyre = o.tyre ?? 3, spokes = o.spokes ?? (r >= 9 ? 3 : 0), inner = r - tyre;
  ctx.strokeStyle = INK; ctx.lineWidth = tyre;
  ctx.beginPath(); ctx.arc(p.x, p.y, r - tyre / 2, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < spokes; i++) {
    const a = p.ang + (i * Math.PI) / spokes, c = Math.cos(a) * inner, s = Math.sin(a) * inner;
    ctx.moveTo(p.x - c, p.y - s); ctx.lineTo(p.x + c, p.y + s);
  }
  ctx.stroke();
  if (o.hub) {
    const hubR = o.hubR as number;
    dot(p, o.hubR || 2, o.hub);
    for (let i = 0; i < (o.lugs || 0); i++) {
      const a = p.ang + (i * 2 * Math.PI) / (o.lugs as number);
      dot({ x: p.x + Math.cos(a) * hubR * 0.55, y: p.y + Math.sin(a) * hubR * 0.55 }, 0.9, INK);
    }
  }
  dot(p, r >= 9 ? 1.4 : 1.8, r >= 9 ? INK : '#9aa0ab');
}

function drawBike(pose: DrawPose, g: DrawFrame, color: string): void {
  const { Q } = g, pts = pose.pts;
  drawWheel(pts[0], 12); drawWheel(pts[1], 12);
  const ra = Q(-21, 0), fa = Q(21, 0), bb = Q(1, 3), st = Q(-7, 23), ht = Q(13, 23), hb = Q(15, 15);
  const stem = Q(13.5, 29.5), grip = Q(10.5, 31.5);
  ctx.strokeStyle = color; ctx.lineWidth = 3;
  limb(ra, bb, st, ra); limb(st, ht); limb(bb, hb);
  ctx.strokeStyle = INK; ctx.lineWidth = 2.5;
  limb(hb, ht); limb(hb, fa); limb(ht, stem, grip);
  ctx.lineWidth = 4; limb(Q(-12, 25.5), Q(-3, 25.5)); // saddle
  const [p1, p2] = pedals(pts, g);
  ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(bb.x, bb.y, 3.2, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 2; limb(p1, p2);
  drawRider(pose, g, color);
}

function drawScooter(pose: DrawPose, g: DrawFrame, color: string): void {
  const { Q } = g, pts = pose.pts;
  drawWheel(pts[0], 7); drawWheel(pts[1], 7);
  ctx.strokeStyle = INK; ctx.lineWidth = 2;
  limb(...arcPts(Q, -18, 0, 9.5, 0.35, 2.3, 8)); // rear fender
  limb(Q(-18, 0), Q(-15, 5.5));
  limb(Q(18, 0), Q(15.5, 9), Q(11, 5.5));
  ctx.lineWidth = 2.6; limb(Q(15.5, 9), Q(10.5, 45));
  ctx.lineWidth = 3.2; limb(Q(6, 45.6), Q(15, 44.4));
  ctx.strokeStyle = color; ctx.lineWidth = 4; limb(Q(-15, 5.5), Q(11, 5.5));
  drawRider(pose, g, color);
}

function drawSkateboard(pose: DrawPose, g: DrawFrame, color: string): void {
  const { Q } = g, pts = pose.pts;
  ctx.strokeStyle = INK; ctx.lineWidth = 2;
  limb(Q(-15, 0), Q(-13, 6.5)); limb(Q(15, 0), Q(13, 6.5));
  drawWheel(pts[0], 5); drawWheel(pts[1], 5);
  ctx.strokeStyle = color; ctx.lineWidth = 3.6;
  limb(Q(-24, 11.5), Q(-18, 7.8), Q(18, 7.8), Q(24, 11.5));
  drawRider(pose, g, color);
}

function drawWheelchair(pose: DrawPose, g: DrawFrame, color: string): void {
  const { Q } = g, pts = pose.pts;
  drawWheel(pts[1], 5);
  ctx.strokeStyle = INK; ctx.lineWidth = 2.4;
  limb(Q(2, 12), Q(12, 3), Q(15, -9)); // caster fork
  drawWheel(pts[0], 14, { spokes: 4 });
  ctx.strokeStyle = '#8a909c'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.arc(pts[0].x, pts[0].y, 10.5, 0, Math.PI * 2); ctx.stroke(); // hand rim
  ctx.strokeStyle = INK; ctx.lineWidth = 2.4;
  limb(Q(-22, 35), Q(-17, 34), Q(-13, 12), Q(7, 12), Q(14, -3), Q(19, -3));
  limb(Q(-11, 12), Q(-15, 0));
  limb(Q(-12, 21), Q(3, 21));
  ctx.strokeStyle = color; ctx.lineWidth = 4; limb(Q(-12, 14), Q(6, 14));
  ctx.strokeStyle = '#5b606b'; limb(Q(-15, 16), Q(-17, 31));
  drawRider(pose, g, color);
}

/**
 * The truck follows its body (points 2 and 3), not its wheels. Turning around
 * swaps it end for end, so wheel 0 is always under the drawing's x = -27.
 */
function drawTruck(pose: DrawPose, _g: DrawFrame, color: string): void {
  const pts = pose.pts, g = frameOf(pts, pose.dir, VEHICLES.truck, 2, 3), Q = g.Q;
  ctx.strokeStyle = '#7b8190'; ctx.lineWidth = 3; // suspension, wheel to body
  limb(pts[0], Q(-27, 14)); limb(pts[1], Q(27, 14));
  const body = [[-42, 10], [44, 10], [46.5, 20], [43.5, 27], [31, 29.5], [24, 44], [4, 44], [2, 27], [-42, 27]];
  poly(body.map(([x, y]) => Q(x, y)), color, INK, 2);
  for (const x of [-27, 27]) poly(arcPts(Q, x, 6, 16, 0, Math.PI), '#2d3038', null);
  poly([Q(6, 30.5), Q(28.5, 30.5), Q(22.8, 41.5), Q(6, 41.5)], '#cfe6ff', INK, 1.2); // window
  dot(Q(15, 35), 3.8, SKIN);
  ctx.strokeStyle = INK; ctx.lineWidth = 2.2; limb(...arcPts(Q, 15, 35, 3.8, 0.3, 2.9, 6)); // driver's hair
  ctx.lineWidth = 1.2; limb(Q(3, 12), Q(3, 27)); limb(Q(6, 24), Q(10, 24)); // door, handle
  ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 2; limb(Q(-40, 22.5), Q(0, 22.5)); // bed wall
  dot(Q(43.8, 22.5), 2.4, '#fde047');
  poly([Q(-42.5, 16), Q(-39.5, 16), Q(-39.5, 23), Q(-42.5, 23)], '#ef4444', null);
  ctx.strokeStyle = '#5b606b'; ctx.lineWidth = 3.5; limb(Q(-45, 11), Q(-38, 11)); limb(Q(40, 11), Q(48, 11));
  for (const i of [0, 1]) drawWheel(pts[i], 13, { tyre: 5, spokes: 0, hub: '#c8ccd2', hubR: 5, lugs: 5 });
}

/** A wooden sled: two runners curling up at the front, a slatted seat. */
function drawSled(pose: DrawPose, g: DrawFrame, color: string): void {
  const { Q } = g;
  ctx.strokeStyle = INK; ctx.lineWidth = 2.4;
  limb(Q(-21, -4), Q(15, -4), ...arcPts(Q, 15, 4, 8, -Math.PI / 2, Math.PI * 0.75, 8)); // runner and its curl
  ctx.lineWidth = 1.8;
  for (const x of [-12, 0, 11]) limb(Q(x, -3), Q(x, 4)); // struts
  ctx.strokeStyle = '#a16207'; ctx.lineWidth = 4; limb(Q(-21, 5), Q(13, 5)); // seat
  ctx.strokeStyle = color; ctx.lineWidth = 1.4; limb(Q(13, 6), Q(13.5, 15)); // the rope they hold
  drawRider(pose, g, color);
}

/** The glow under a hover pad. */
function padGlow(Q: DrawFrame['Q'], x: number, y: number, w: number): void {
  ctx.strokeStyle = 'rgba(34,211,238,.35)'; ctx.lineWidth = 3;
  limb(Q(x - w * 0.7, y - 4), Q(x + w * 0.7, y - 4));
  ctx.strokeStyle = 'rgba(34,211,238,.18)'; ctx.lineWidth = 2;
  limb(Q(x - w * 0.5, y - 8), Q(x + w * 0.5, y - 8));
  poly([Q(x - w, y), Q(x + w, y), Q(x + w * 0.7, y + 2.5), Q(x - w * 0.7, y + 2.5)], '#22d3ee', INK, 1);
}

function drawHoverboard(pose: DrawPose, g: DrawFrame, color: string): void {
  const { Q } = g;
  padGlow(Q, -15, 0, 6); padGlow(Q, 15, 0, 6);
  poly([Q(-24, 6.5), Q(-19, 3.5), Q(19, 3.5), Q(24, 6.5), Q(19, 6.5), Q(-19, 6.5)], color, INK, 1.6);
  drawRider(pose, g, color);
}

function drawHoverbike(pose: DrawPose, g: DrawFrame, color: string): void {
  const { Q } = g;
  padGlow(Q, -22, 0, 8); padGlow(Q, 22, 0, 8);
  ctx.strokeStyle = INK; ctx.lineWidth = 2.2;
  limb(Q(-22, 2.5), Q(-17, 9)); limb(Q(22, 2.5), Q(18, 9)); // pad struts
  limb(Q(9, 17), Q(13.5, 28), Q(15.5, 28.5)); // fork and bars
  const hull = [[-29, 14], [-24, 8], [20, 8], [30, 12], [26, 18], [10, 21], [-4, 18], [-14, 22], [-29, 20]];
  poly(hull.map(([x, y]) => Q(x, y)), color, INK, 1.8);
  poly([Q(-16, 21.5), Q(-3, 21.5), Q(-4, 24), Q(-15, 24)], '#2d3038', null); // seat
  poly([Q(14, 17), Q(23, 17.5), Q(18, 22)], '#cfe6ff', INK, 1); // windscreen
  dot(Q(28, 14), 1.8, '#fde047');
  drawRider(pose, g, color);
}

const DRAW: Record<VehicleId, (pose: DrawPose, g: DrawFrame, color: string) => void> = {
  bike: drawBike, scooter: drawScooter, skateboard: drawSkateboard, wheelchair: drawWheelchair, truck: drawTruck,
  sled: drawSled, hoverboard: drawHoverboard, hoverbike: drawHoverbike, runner: (pose, _g, color) => drawRunner(pose, color),
};

/** How far a drawing reaches past its points (the rider's head over the frame), in world units. */
const REACH = 60;
/** Outline width, CSS pixels, and how much it breathes. */
const OUTLINE_W = 1.75, OUTLINE_PULSE = 0.3;

/**
 * A vehicle and its rider (or ragdoll), with a name label when given one,
 * and an outline in `outline` (the colour of the effects on them) when given one.
 */
export function drawVehicle(pose: DrawPose, color: string, alpha: number, label: string | null, outline: string | null = null): void {
  const { v, dir, crashed, pts } = pose, def = VEHICLES[v];
  const g = frameOf(pts, dir, def);
  const body = (a: number): void => {
    ctx.save();
    ctx.globalAlpha = a;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    DRAW[v](pose, g, color);
    if (crashed && pts.length >= 13) drawRag(pts, color, !!def.character);
    ctx.restore();
  };
  if (outline) {
    const w = OUTLINE_W + Math.sin(performance.now() / 160) * OUTLINE_PULSE;
    drawOutlined(pts, REACH, outline, w, alpha, () => body(1));
  } else body(alpha);
  if (label) {
    // Above the vehicle as the screen sees it (the view may be turned), upright.
    const up = worldUp(), along = (q: Vec): number => q.x * up.x + q.y * up.y;
    let top = -Infinity, cx = 0, cy = 0;
    for (const q of pts) { top = Math.max(top, along(q) + (isGroundKind(q.kind) ? q.r || def.pts[0].r : 8)); cx += q.x / pts.length; cy += q.y / pts.length; }
    top = Math.max(top, along(g.Q(-15, def.top)), along(g.Q(15, def.top)));
    const lift = top - along({ x: cx, y: cy }) + 6 / cam.zoom;
    ctx.save();
    ctx.translate(cx + up.x * lift, cy + up.y * lift);
    ctx.rotate(-cam.rot);
    ctx.fillStyle = color;
    ctx.font = `600 ${12 / cam.zoom}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(label, 0, 0);
    ctx.restore();
  }
}
