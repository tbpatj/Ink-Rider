// Draws a runner (src/character/) from its animation pose: the same person as
// the vehicles' riders, on foot and bareheaded, with a headband in the
// player's colour whose tails stream behind.
import { ctx } from '../dom';
import { CH, jointsOf, newJoints, newPose } from '../character/anim/pose';
import { CLIPS, sample } from '../character/anim/clips';
import { bodyAt } from '../character/anim/look';
import type { Vec } from '../util/math';
import { INK, limb, PANTS, SHOE, SKIN, dot } from './primitives';
import type { DrawPose } from './vehicles';

/** Standing easy, for a runner nobody animates (the vehicle picker). */
let easy: Float32Array | null = null;
function easyPose(): Float32Array {
  if (!easy) { easy = newPose(); sample(CLIPS.idle, 0, easy); easy[CH.tailX] = -8; easy[CH.tailY] = -9; }
  return easy;
}

const J = newJoints(), at = { x: 0, y: 0, ux: 0, uy: -1 };

/** Two tails from the back of the head, streaming along (tx, ty) (world), waving. */
function tails(b: Vec, tx: number, ty: number, wave: number, color: string): void {
  const l = Math.hypot(tx, ty) || 1, nx = -ty / l, ny = tx / l;
  ctx.strokeStyle = color; ctx.lineWidth = 2.2;
  for (const [len, off, amp] of [[1, 0, 1], [0.76, 0.35, -1.2]]) {
    const w = (u: number): number => Math.sin((u * 0.9 - wave * 1 + off) * Math.PI * 2) * 3.2 * u * amp;
    const p = (u: number): Vec => ({ x: b.x + tx * u * len + nx * w(u), y: b.y + ty * u * len + ny * w(u) });
    const m = p(0.5), e = p(1), q = p(0.75);
    ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.quadraticCurveTo(p(0.25).x, p(0.25).y, m.x, m.y); ctx.quadraticCurveTo(q.x, q.y, e.x, e.y); ctx.stroke();
  }
}

/** A bare head: hair over the top and back, the headband, an eye. up and fwd: unit, its own. */
export function drawBareHead(h: Vec, color: string, up: Vec, fwd: Vec, tail?: { x: number; y: number; wave: number }): void {
  const p = (f: number, u: number): Vec => ({ x: h.x + fwd.x * f + up.x * u, y: h.y + fwd.y * f + up.y * u });
  if (tail) tails(p(-6.2, 1.6), tail.x, tail.y, tail.wave, color);
  dot(h, 7, SKIN);
  // Hair: a cap from the forehead round to the nape, with a tuft.
  const hair = [p(5.4, 4.2), p(4.2, 7.2), p(0.5, 8.6), p(-3.8, 7.8), p(-7, 4.4), p(-7.6, 0), p(-6.4, -3.2), p(-4.4, -1), p(-3, 2.4), p(1.5, 3.4)];
  ctx.fillStyle = INK;
  ctx.beginPath(); ctx.moveTo(hair[0].x, hair[0].y);
  for (let i = 1; i < hair.length; i++) { const a = hair[i], b = hair[(i + 1) % hair.length]; ctx.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2); }
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = color; ctx.lineWidth = 2.6; limb(p(6.6, 2.6), p(-6.8, 1.4));
  dot(p(4.4, -0.6), 1.1, INK);
}

/** The runner, unless it has come off its feet (then it's a ragdoll: drawRag). */
export function drawRunner(pose: DrawPose, color: string): void {
  if (pose.crashed) return;
  const p = pose.body ?? easyPose(), face = pose.face ?? pose.dir;
  bodyAt(pose.pts, at);
  const j = jointsOf(p, at.x, at.y, at.ux, at.uy, face, J);
  const leg = (k: Vec, foot: Vec, toe: Vec): void => {
    ctx.strokeStyle = PANTS; ctx.lineWidth = 4.5; limb(j.hip, k, foot);
    ctx.strokeStyle = SHOE; ctx.lineWidth = 3.4; limb(foot, toe);
  };
  const arm = (el: Vec, hand: Vec): void => { ctx.strokeStyle = color; ctx.lineWidth = 3.6; limb(j.sh, el, hand); dot(hand, 2.1, SKIN); };
  const a0 = ctx.globalAlpha;
  ctx.globalAlpha = a0 * 0.55;
  arm(j.elF, j.handF);
  leg(j.kneeF, j.footF, j.toeF);
  ctx.globalAlpha = a0;
  leg(j.kneeN, j.footN, j.toeN);
  ctx.strokeStyle = color; ctx.lineWidth = 7;
  // The back bows when the chin is tucked, the more the rounder (a roll is a ball).
  const f = face < 0 ? -1 : 1, bx = j.neck.x - j.hip.x, by = j.neck.y - j.hip.y, bow = Math.max(-0.12, Math.min(0.85, p[CH.head] * 0.014)) * f;
  ctx.beginPath(); ctx.moveTo(j.hip.x, j.hip.y); ctx.quadraticCurveTo((j.hip.x + j.neck.x) / 2 + by * bow, (j.hip.y + j.neck.y) / 2 - bx * bow, j.neck.x, j.neck.y); ctx.stroke();
  // The head's own way up, from the neck; forward is square to it, the way it faces.
  const ux = j.H.x - j.neck.x, uy = j.H.y - j.neck.y, l = Math.hypot(ux, uy) || 1, up = { x: ux / l, y: uy / l };
  const tx = p[CH.tailX], ty = p[CH.tailY];
  drawBareHead(j.H, color, up, { x: -up.y * f, y: up.x * f }, { x: -at.uy * tx * f + at.ux * ty, y: at.ux * tx * f + at.uy * ty, wave: p[CH.wave] });
  arm(j.elN, j.handN);
  // The near arm a shade darker, or it's lost against the shirt.
  ctx.strokeStyle = 'rgba(0,0,0,.2)'; ctx.lineWidth = 3.6; limb(j.sh, j.elN, { x: j.elN.x + (j.handN.x - j.elN.x) * 0.8, y: j.elN.y + (j.handN.y - j.elN.y) * 0.8 });
}
