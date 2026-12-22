// Other players: their cursors and vehicles as they arrive, and their
// vehicles smoothed for drawing.
import { isVehicleId, VEHICLES, type VehicleDef } from '../physics/vehicles';
import type { DrawPose, PosePoint } from '../render/vehicles';
import { Animator } from '../character/anim/animator';
import { bodyAt, readLook, STILL, type Look } from '../character/anim/look';
import { room, type Ghost } from '../state';

/** How far in the past other players are drawn, to glide between updates. */
export const DELAY_MS = 100;

export function onCursor(from: string, d: Record<string, unknown>): void {
  const p = room.peers.get(from);
  const { x, y } = d;
  if (!p || typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const c = p.cursor || (p.cursor = { snaps: [], t: 0 });
  c.t = performance.now();
  c.snaps.push({ t: c.t, x, y });
  if (c.snaps.length > 4) c.snaps.shift();
}

export function onPose(from: string, d: Record<string, unknown>): void {
  const peer = room.peers.get(from);
  const q = d.q;
  if (!peer || !isVehicleId(d.v) || !Array.isArray(q)) return;
  if (q.length < 6 || q.length > 32 || q.length % 2 || !q.every(Number.isFinite)) return;
  const p = (q as number[]).map((v, i) => i < 2 ? v : v + q[i % 2]); // back to world units
  const g = peer.ghost || (peer.ghost = { snaps: [], ang: [] });
  g.snaps.push({ t: performance.now(), v: d.v, dir: d.d === -1 ? -1 : 1, crashed: !!d.c, paused: !!d.z, p, fx: Number.isInteger(d.f) ? (d.f as number) & 255 : 0,
    look: readLook(d.a) ?? undefined,
    cannon: typeof d.n === 'string' && d.n.length <= 64 ? d.n : undefined });
  if (g.snaps.length > 4) g.snaps.shift();
}

/**
 * Wheel angles are not sent: turn each wheel by how far it rolled along the
 * ground since the last frame (distance / radius), the same rule the physics
 * uses. "Along the ground" is across the vehicle, away from the rider's head.
 */
function rollWheels(g: Ghost, def: VehicleDef, pts: PosePoint[]): void {
  const prev = g.prev;
  g.prev = pts.map((p) => ({ x: p.x, y: p.y }));
  const w0 = pts[0], w1 = pts[1], head = pts[2];
  let ux = w1.x - w0.x, uy = w1.y - w0.y;
  const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
  let nx = uy, ny = -ux; // a normal to the wheelbase, turned to point at the head
  if ((head.x - (w0.x + w1.x) / 2) * nx + (head.y - (w0.y + w1.y) / 2) * ny < 0) { nx = -nx; ny = -ny; }
  const tx = -ny, ty = nx;
  for (let i = 0; i < pts.length; i++) {
    if (pts[i].kind !== 'wheel') continue;
    let ang = g.ang[i] || 0;
    if (prev && prev.length === pts.length) {
      const dx = pts[i].x - prev[i].x, dy = pts[i].y - prev[i].y;
      if (dx * dx + dy * dy < 200 * 200) ang += (dx * tx + dy * ty) / (def.pts[i]?.r || 10); // not across a respawn
    }
    g.ang[i] = pts[i].ang = ang % (Math.PI * 2);
  }
}

const place = { x: 0, y: 0, ux: 0, uy: -1 };

/** Another player's runner: animated here from what they say it's doing and how far it's drawn to move. */
function animate(g: Ghost, look: Look | undefined, dir: number, paused: boolean, pts: PosePoint[]): Pick<DrawPose, 'body' | 'face'> {
  const now = performance.now();
  bodyAt(pts, place);
  const m = (g.anim ??= { a: new Animator(), t: now, x: place.x, y: place.y });
  const dt = (now - m.t) / 1000, dx = place.x - m.x, dy = place.y - m.y;
  if (dt > 1) m.a.reset(); // out of sight a while
  m.t = now; m.x = place.x; m.y = place.y;
  m.a.step(paused || !look ? { ...STILL, n: look?.n ?? 0 } : look, dir, place, dt, Math.hypot(dx, dy));
  return { body: m.a.pose, face: m.a.face };
}

/** Where a player's rider last was (its first point), if we've had a pose: to check what they say happened near them. */
export function riderAt(from: string): { x: number; y: number } | null {
  const p = room.peers.get(from)?.ghost?.snaps.at(-1)?.p;
  return p ? { x: p[0], y: p[1] } : null;
}

/** Faster than this between two poses (px/ms, a little over the physics' speed limit) is a jump, not a glide... */
const JUMP_SPEED = 3;
/** ...and so is anything this far (px) with poses close together in time. */
const JUMP_MIN = 300;

/** Another rider DELAY_MS in the past, between the two poses around then. */
export function ghostPose(g: Ghost): DrawPose {
  const snaps = g.snaps, t = performance.now() - DELAY_MS;
  let a = snaps[snaps.length - 1], b = a, k = 0;
  for (let i = snaps.length - 1; i > 0; i--) {
    if (snaps[i - 1].t <= t) { a = snaps[i - 1]; b = snaps[i]; k = Math.min(1, (t - a.t) / Math.max(1, b.t - a.t)); break; }
  }
  // Not across a jump (a teleporter, a respawn): straight to the newer pose.
  if (a.p.length !== b.p.length || a.v !== b.v || Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1]) > Math.max(JUMP_MIN, JUMP_SPEED * (b.t - a.t))) { a = b; k = 0; }
  const pts: PosePoint[] = [];
  const def = VEHICLES[b.v];
  for (let i = 0; i < b.p.length / 2; i++) {
    const kind = def.pts[i]?.kind || 'rag';
    pts.push({ x: a.p[2 * i] + (b.p[2 * i] - a.p[2 * i]) * k, y: a.p[2 * i + 1] + (b.p[2 * i + 1] - a.p[2 * i + 1]) * k, kind, ang: 0 });
  }
  if (def.character && !b.crashed) {
    // Everything as it was at the time drawn: what they do and the way they face from the same pose.
    const s = k < 1 ? a : b;
    return { v: b.v, dir: s.dir, crashed: false, paused: b.paused, pts, fx: b.fx, cannon: b.cannon, ...animate(g, s.look, s.dir, b.paused, pts) };
  }
  rollWheels(g, def, pts);
  return { v: b.v, dir: b.dir, crashed: b.crashed, paused: b.paused, pts, fx: b.fx, cannon: b.cannon };
}
