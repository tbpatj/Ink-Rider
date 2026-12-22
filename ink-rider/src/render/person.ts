// Riders: a person drawn from joints, on a vehicle or as a ragdoll.
import { ctx } from '../dom';
import type { DrawFrame } from '../physics/frame';
import { RIDER, riderJoints, type Joints } from '../physics/rider';
import { along, type Vec } from '../util/math';
import { dot, INK, limb, PANTS, SHOE, SKIN } from './primitives';
import { drawBareHead } from './runner';
import type { DrawPose } from './vehicles';

/** A head with a helmet over the top and back and a visor at the front. */
export function drawHead(h: Vec, color: string, up: Vec, fwd: Vec): void {
  dot(h, 7, SKIN);
  const a = Math.atan2(up.y, up.x), lean = fwd.x * up.y - fwd.y * up.x > 0 ? 1 : -1; // which way round is forward
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(h.x, h.y, 7.6, a - lean * 1.2, a + lean * 2.0, lean < 0);
  ctx.lineTo(h.x + up.x * 1.5, h.y + up.y * 1.5);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = INK; ctx.lineWidth = 1.8;
  limb({ x: h.x + up.x * 2.6 + fwd.x * 6, y: h.y + up.y * 2.6 + fwd.y * 6 }, { x: h.x + up.x * 1.6 + fwd.x * 10, y: h.y + up.y * 1.6 + fwd.y * 10 });
  dot({ x: h.x + fwd.x * 4.2 - up.x * 0.6, y: h.y + fwd.y * 4.2 - up.y * 0.6 }, 1.1, INK);
}

/**
 * A person from joints: far leg and arm first, fainter, then torso, near leg
 * and arm, head.
 */
function drawPerson(j: Joints & { H: Vec }, color: string, fwdHint: Vec, bare = false): void {
  const leg = (hip: Vec, k: Vec, foot: Vec): void => {
    ctx.strokeStyle = PANTS; ctx.lineWidth = 4.5; limb(hip, k, foot);
    const l = Math.hypot(foot.x - k.x, foot.y - k.y) || 1, sx = (foot.x - k.x) / l, sy = (foot.y - k.y) / l;
    let tx = -sy, ty = sx; // the shoe points forward, square to the shin
    if (tx * fwdHint.x + ty * fwdHint.y < 0) { tx = -tx; ty = -ty; }
    ctx.strokeStyle = SHOE; ctx.lineWidth = 3.2; limb(foot, { x: foot.x + tx * 3.5, y: foot.y + ty * 3.5 });
  };
  const arm = (sh: Vec, e: Vec, hand: Vec): void => { ctx.strokeStyle = color; ctx.lineWidth = 3.6; limb(sh, e, hand); dot(hand, 2, SKIN); };
  const a0 = ctx.globalAlpha;
  ctx.globalAlpha = a0 * 0.55;
  leg(j.hip, j.knees[1], j.feet[1]);
  arm(j.sh, j.elbows[1], j.hands[1]);
  ctx.globalAlpha = a0;
  ctx.strokeStyle = color; ctx.lineWidth = 7; limb(j.hip, j.neck);
  leg(j.hip, j.knees[0], j.feet[0]);
  arm(j.sh, j.elbows[0], j.hands[0]);
  const ux = j.H.x - j.neck.x, uy = j.H.y - j.neck.y, l = Math.hypot(ux, uy) || 1, up = { x: ux / l, y: uy / l };
  let fwd = { x: -up.y, y: up.x };
  if (fwd.x * fwdHint.x + fwd.y * fwdHint.y < 0) fwd = { x: -fwd.x, y: -fwd.y };
  if (bare) drawBareHead(j.H, color, up, fwd); else drawHead(j.H, color, up, fwd);
}

/** The rider on their vehicle (nothing once they have come off). */
export function drawRider(pose: DrawPose, g: DrawFrame, color: string): void {
  const rider = RIDER[pose.v];
  if (pose.crashed || !rider) return;
  const H = pose.pts[2];
  drawPerson({ ...riderJoints(g, H, rider(pose.pts, g)), H }, color, g.fwd);
}

/** The rider come off: points 2.. are the ragdoll (see physics/crash.ts). `bare`: no helmet (a runner). */
export function drawRag(pts: readonly Vec[], color: string, bare = false): void {
  const [H, sh, hip, kn, fn, kf, ff, en, hn, ef, hf] = pts.slice(2);
  const neck = along(H, sh, 8.5);
  // Forward is whichever side the knees point, so the face and shoes agree.
  const sx = sh.x - hip.x, sy = sh.y - hip.y, l = Math.hypot(sx, sy) || 1;
  let fwd = { x: -sy / l, y: sx / l };
  const kx = (kn.x + kf.x) / 2 - hip.x, ky = (kn.y + kf.y) / 2 - hip.y;
  if (fwd.x * kx + fwd.y * ky < 0) fwd = { x: -fwd.x, y: -fwd.y };
  drawPerson({ H, neck, sh, hip, knees: [kn, kf], feet: [fn, ff], elbows: [en, ef], hands: [hn, hf] }, color, fwd, bare);
}
