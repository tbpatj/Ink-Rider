// Turns what a runner is doing (a Look) into a pose, frame by frame. One of
// these for each runner drawn: ours, every other player's, the gallery's.
// Nothing is allocated after it's made.
import { BEND, CLIPS, sample, type Clip, type ClipName } from './clips';
import { CH, CLIP_N, HOLD, newPose, type Pose } from './pose';
import type { Look, St } from './look';
import { TUNE } from '../tuning';

const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
const DEG = 180 / Math.PI;

/** How long a change of state takes to settle, seconds: quick where the player pressed something. */
const SETTLE: Record<St, number> = { loco: 0.13, skid: 0.09, crouch: 0.1, slide: 0.09, roll: 0.08, push: 0.12, air: 0.08, wall: 0.08, hang: 0.1, climb: 0.05, swim: 0.2 };
/** Kept up this long when lost for a moment (rough ground, a wall a hair away). */
const HOLD_ON: Partial<Record<St, number>> = { loco: 0.06, skid: 0.05, crouch: 0.05, slide: 0.06, roll: 0.06, wall: 0.06 };
/** Flips and rolls: the least they turn when they have to finish, degrees a second, and the most a roll does. */
const FINISH = 1000, ROLL_MAX = 1440;
/** A rolled up body's radius, px. */
const ROLL_R = 15;
/** Steps a second, at most. */
const CADENCE = 4.5;

/** How far a whole cycle of the push goes, px. */
const PUSH_STRIDE = 62;

/** Distance over a whole cycle (two steps) at a speed. */
export function stride(v: number): number {
  const s = v < 130 ? 46 + v * 0.13 : v < 360 ? 63 + (v - 130) * 0.313 : 135 + (v - 360) * 0.217;
  return Math.max(s, v / CADENCE);
}

/** Where a runner is, for the root's jumps. */
export interface Place { x: number; y: number; ux: number; uy: number }

export class Animator {
  readonly pose: Pose = newPose();
  /** Facing, eased from side to side as it turns round: -1..1, for jointsOf. */
  face = 1;
  private clipPose = newPose();
  private off = new Float32Array(CLIP_N);
  private offT = 0;
  private offFor = 0.1;
  private st: St = 'loco';
  /** What was shown last, finer than the state: any change of it is blended. */
  private shown = '';
  private hop = 0;
  private swing = 0;
  private swingV = 0;
  private lostT = 0;
  private stT = 0;
  private phase = 0;
  private time = 0;
  private still = 0;
  private flipT = -1;
  private flips = 0;
  private spin = 0;
  private seen = -1;
  private bend = 0;
  private bendV = 0;
  private bump = 0;
  private lean = 0;
  private lastFwd = 0;
  private was: Place = { x: NaN, y: 0, ux: 0, uy: -1 };
  private tvx = 0;
  private tvy = 0;
  private fresh = true;

  /** Start over: nothing to blend from. */
  reset(): void { this.fresh = true; this.was.x = NaN; }

  /**
   * On by `dt` seconds. `moved`: how far along the ground since the last
   * frame, px, when that's known better than by speed (other players').
   */
  step(look: Look, dir: number, at: Place, dt: number, moved?: number): Pose {
    dt = look.frozen ? 0 : Math.min(dt, 0.1);
    this.root(at, look, dt);
    if (this.fresh) { this.seen = look.n; this.st = look.st; this.lostT = 0; this.offT = 1e9; this.spin = 0; this.flipT = -1; this.bend = this.bendV = this.bump = this.lean = this.swing = this.swingV = 0; this.hop = look.hop; this.still = 0; this.lastFwd = look.fwd; }
    this.time += dt; this.stT += dt;
    const news = look.n !== this.seen ? look.ev : '';
    this.seen = look.n;

    // What to show: the state, but a ground or wall lost for a moment isn't lost.
    let st = look.st, changed = false;
    if (st !== this.st) {
      const hold = HOLD_ON[this.st];
      this.lostT += dt;
      if (hold && (st === 'air' || (this.st === 'wall' && st !== 'loco')) && this.lostT < hold && news !== 'jump' && news !== 'walljump' && news !== 'bounce') st = this.st;
      else { changed = true; this.lostT = 0; }
    } else this.lostT = 0;

    if (news === 'land') { this.bendV = Math.min(38, this.bendV + clamp(look.v / 1000, 0.12, 1) * 32); }
    if (news === 'grab') this.swingV = -180 - Math.min(500, Math.abs(look.v)) * 0.6;
    if (news === 'bump') this.bump = clamp(look.v / 500, 0.3, 1);
    // A jump at a run, off a wall, or a hard throw goes over once. Every other running jump, so it stays a treat.
    // One already turning over just goes on.
    if (this.flipT < 0 && !this.spin && ((news === 'jump' && Math.abs(look.fwd) > 480 && this.flips++ % 2 === 0) || news === 'walljump' || (news === 'bounce' && look.v > 500))) { this.flipT = 0; changed = true; }
    if (st !== 'air' && this.flipT >= 0) {
      this.flipT = -1; changed = true;
      if (this.spin < 60) { this.pose[CH.rootA] += this.spin; this.spin = 0; } // hardly begun: back up
    }

    if (changed) {
      if (st !== this.st) { this.stT = 0; this.still = 0; 
        // Caught an edge part way over: the hands have hold, so the rest of the turn is the body swinging in, the short way.
        if ((st === 'climb' || st === 'hang') && this.spin) { this.pose[CH.rootA] += this.spin > 180 ? this.spin - 360 : this.spin; this.spin = 0; }
      }
      this.st = st;
    }
    // On a wall it's drawn facing it, though it's set to leap the other way.
    const to = st === 'wall' ? -dir : dir;
    // A leap off a wall turns round inside the tuck, not edge-on in the open.
    if (this.fresh || (news === 'walljump' && this.flipT >= 0)) this.face = to;
    this.face += clamp(to - this.face, -dt / 0.045, dt / 0.045);
    const v = Math.abs(look.fwd), on = moved === undefined ? v * dt : Math.abs(moved);
    const o = this.clipPose;
    o.fill(0);
    const turning = this.spinOn(st, on, dt);
    const shown = this.show(o, st, look, v, on, dt, turning);
    if (shown !== this.shown) { this.shown = shown; changed = true; }
    this.extras(look, st, v, dt);

    // From what was shown to this: the difference dies away, quickest first.
    if (changed && !this.fresh) {
      for (let i = 0; i < CLIP_N; i++) this.off[i] = this.pose[i] - o[i] - this.added[i];
      this.off[CH.spin] = 0;
      for (const i of [CH.armN, CH.armF]) this.off[i] -= Math.round(this.off[i] / 360) * 360; // arms go the short way round
      this.offT = 0;
      // Up from the ground, down to it, or the body thrown right over is further to go.
      this.offFor = Math.max(Math.min(0.16, Math.abs(this.off[CH.hip]) / 170), Math.min(0.21, Math.abs(this.off[CH.torso]) / 430), news === 'jump' || news === 'walljump' ? 0.06 : SETTLE[st]);
    } else this.offT += dt;
    const left = 1 - clamp(this.offT / (this.offFor * 1.6), 0, 1), k = left * left * left;
    for (let i = 0; i < CLIP_N; i++) this.pose[i] = o[i] + this.off[i] * k + this.added[i];
    this.pose[CH.spin] = this.spin;
    this.hands(st);
    this.tails(look, dt);
    this.fresh = false;
    return this.pose;
  }

  /** The body's own jumps in place and angle: shown as a quick move. */
  private root(at: Place, look: Look, dt: number): void {
    const w = this.was, p = this.pose;
    if (!Number.isNaN(w.x) && !this.fresh) {
      const dx = at.x - w.x, dy = at.y - w.y;
      if (Math.hypot(dx, dy) > 80 + dt * 3000) this.reset();
      else {
        // Turned by more than a run round a tight curve does in a frame.
        const cross = w.ux * at.uy - w.uy * at.ux, turn = Math.atan2(cross, w.ux * at.ux + w.uy * at.uy) * DEG, landed = this.st === 'air' && look.st !== 'air';
        if (landed || Math.abs(turn) > 4 + 900 * dt) p[CH.rootA] -= turn * (this.face < 0 ? -1 : 1);
        p[CH.rootY] = clamp(p[CH.rootY] - (look.hop - this.hop), -16, 16);
      }
    }
    const k = Math.exp(-dt / 0.045);
    if (this.fresh) p[CH.rootA] = p[CH.rootY] = 0;
    p[CH.rootA] = clamp(p[CH.rootA] * k, -180, 180); p[CH.rootY] *= k;
    this.hop = look.hop;
    w.x = at.x; w.y = at.y; w.ux = at.ux; w.uy = at.uy;
  }

  /** Turn over: by the ground when rolling, by the flip, and always on to upright. True while it's well over. */
  private spinOn(st: St, on: number, dt: number): boolean {
    if (st === 'roll') { this.spin = (this.spin + Math.min((on / ROLL_R) * DEG, ROLL_MAX * dt)) % 360; return true; }
    if (this.flipT >= 0) {
      this.flipT += dt / CLIPS.flip.dur;
      if (this.flipT < 1) return true;
      this.flipT = -1; this.spin = 0;
      return false;
    }
    if (this.spin > 0) {
      this.spin += clamp((360 - this.spin) * 9, FINISH, 1900) * dt;
      if (this.spin >= 360) this.spin = 0;
    }
    return this.spin > 0 && this.spin < 290;
  }

  /** The clip (or mix) for a state, into o. Says what it showed: whatever has the same name runs on smoothly. */
  private show(o: Pose, st: St, look: Look, v: number, on: number, dt: number, turning: boolean): string {
    if (this.flipT >= 0) { sample(CLIPS.flip, this.flipT, o); this.spin = o[CH.spin]; return 'flip'; }
    if (turning) { sample(CLIPS.roll, 0, o); if (st === 'air' || st === 'wall' || st === 'swim' || st === 'hang' || st === 'climb') o[CH.hip] = 16; /* on the ground it rolls along it */ return o[CH.hip] === 16 ? 'tuck' : 'roll'; }
    const loop = (c: Clip): void => sample(c, this.time / c.dur, o);
    switch (st) {
      case 'loco': case 'crouch': {
        const go = v > 14;
        if (go) this.phase = (this.phase + on / (st === 'crouch' ? 44 : stride(v))) % 1;
        this.still = go ? 0 : this.still + dt;
        if (st === 'crouch') { if (go) sample(CLIPS.crawl, this.phase, o); else loop(CLIPS.crouch); return go ? 'crawl' : 'crouch'; }
        // Slower than a walk: part standing. Then walk, jog, sprint.
        const walk = clamp(v / 70, 0, 1), jog = clamp((v - 150) / 130, 0, 1), sprint = clamp((v - 400) / 230, 0, 1);
        const f = this.still % 9 - 5.6, bored = f > 0 && f < CLIPS.fidget.dur; // now and then, when nothing is going on
        if (walk < 1) sample(bored ? CLIPS.fidget : CLIPS.idle, bored ? f / CLIPS.fidget.dur : this.still / CLIPS.idle.dur, o, 1 - walk);
        if (walk > 0 && jog < 1) sample(CLIPS.walk, this.phase, o, walk * (1 - jog));
        if (jog > 0 && sprint < 1) sample(CLIPS.jog, this.phase, o, jog * (1 - sprint));
        if (sprint > 0) sample(CLIPS.sprint, this.phase, o, sprint);
        return bored ? 'fidget' : 'loco';
      }
      case 'push': {
        // Up a wall it scrambles; a block that moves is walked along, step by step; one that won't, strained at.
        const go = clamp((v - 8) / 20, 0, 1);
        this.phase = (this.phase + go * (on / PUSH_STRIDE) + (1 - go) * dt * (1.5 + Math.max(0, look.up) / 250)) % 1;
        sample(CLIPS.push, this.phase, o);
        return st;
      }
      case 'air': {
        const u = look.up, rise = clamp((u - 60) / 380, 0, 1), fall = clamp((-u - 60) / 420, 0, 1), wild = clamp((-u - 950) / 200, 0, 1);
        const launch = clamp((u - 520) / 200, 0, 1);
        if (launch > 0) sample(CLIPS.launch, 0, o, launch);
        if (rise > 0) sample(CLIPS.rise, 0, o, rise * (1 - launch));
        if (rise + fall < 1) sample(CLIPS.apex, 0, o, 1 - rise - fall);
        if (fall > 0) sample(CLIPS.fall, 0, o, fall * (1 - wild));
        if (wild > 0) sample(CLIPS.flail, this.time / CLIPS.flail.dur, o, fall * wild);
        return st;
      }
      case 'climb': sample(CLIPS.climb, this.stT / TUNE.climbTime, o); return st;
      default: loop(CLIPS[st satisfies ClipName]); return st;
    }
  }

  /** What's put on top of any clip, kept to be taken off again when a new one starts. */
  private added = new Float32Array(CLIP_N);
  private extras(look: Look, st: St, v: number, dt: number): void {
    const a = this.added;
    a.fill(0);
    // A landing: a spring through the knees.
    for (let n = Math.ceil(dt * 120), h = dt / n; n > 0; n--) { // small steps, so slow frames don't throw the springs
      this.bendV += (-this.bend * 420 - this.bendV * 30) * h;
      this.bend = clamp(this.bend + this.bendV * h, -0.15, 1);
      this.swingV += (-this.swing * 90 - this.swingV * 5) * h;
      this.swing += this.swingV * h;
    }
    this.bump *= Math.exp(-dt / 0.09);
    const acc = dt > 0 ? clamp((look.fwd - this.lastFwd) / dt, -3000, 3000) : 0;
    this.lastFwd = look.fwd;
    this.lean += ((st === 'loco' ? clamp(acc / 150, -12, 12) + clamp(look.slope * 0.22, -12, 12) : 0) - this.lean) * (1 - Math.exp(-dt / 0.07));
    const stood = st === 'loco' || st === 'skid' || st === 'push';
    if (stood) for (let i = 0; i < CLIP_N; i++) a[i] = BEND[i] * this.bend * (1 - 0.35 * clamp(v / 660, 0, 1));
    if (stood || st === 'air') { a[CH.torso] += this.lean - this.bump * 26; a[CH.head] += -this.lean * 0.6 + this.bump * 20; }
    if (st === 'air' && this.flipT < 0) a[CH.squash] = -clamp((Math.abs(look.up) - 250) / 900, 0, 1) * 0.1;
    if (stood) a[CH.squash] = this.bend * 0.12;
    if (st === 'hang') { const s = Math.min(8, this.swing); /* the wall's in front */ a[CH.thighN] = s; a[CH.thighF] = s * 0.8; a[CH.kneeN] = Math.abs(this.swing) * 0.5; a[CH.torso] = -this.swing * 0.3; a[CH.shift] = this.swing * 0.08; }
  }

  /** Where the hands hold: the edge, which goes down past the body as it climbs (the controller's climb, by time). */
  private hands(st: St): void {
    const p = this.pose;
    if (st !== 'climb') { p[CH.holdX] = HOLD.x; p[CH.holdY] = HOLD.y; return; }
    const k = clamp(this.stT / TUNE.climbTime, 0, 1), q = k * (2 - k), w0 = (1 - q) * (1 - q), w1 = 2 * q * (1 - q), w2 = q * q;
    p[CH.holdX] = HOLD.x * (w0 + w1) - 11 * w2;
    p[CH.holdY] = HOLD.y * w0 - 11 * (w1 + w2);
  }

  /** The headband's tails: they lag behind however we move, and flutter with speed. */
  private tails(look: Look, dt: number): void {
    const p = this.pose, k = 1 - Math.exp(-dt / 0.09), v = Math.hypot(look.fwd, look.up);
    this.tvx += (-look.fwd - this.tvx) * k; this.tvy += (-look.up - this.tvy) * k;
    const vx = this.tvx - 110, vy = this.tvy - 150, // hanging, they still stand off the neck
      l = Math.hypot(vx, vy) || 1, len = 11 + Math.min(4, v / 160);
    p[CH.tailX] = (vx / l) * len; p[CH.tailY] = (vy / l) * len;
    p[CH.wave] = (p[CH.wave] + dt * (0.6 + Math.min(4, v / 170))) % 1;
  }
}
