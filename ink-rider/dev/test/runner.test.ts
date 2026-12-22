// How the runner moves (src/character/), on the playground's own stations.
import { expect, flat, line, near, on, put, clear, Sim, trace } from './lib';
import { arcPts, curve, type Pt } from '../playground/course';
import { TUNE } from '../../src/character/tuning';
import { BALL, blankMover, CIRCLE, fields, HITS, KILL, movers, SEG, type Field, type Mover } from '../../src/physics/body';
import { DT } from '../../src/physics/constants';
import { BALL_R, PEND_R, PLAT_TH } from '../../src/track/objects';
import { segs } from '../../src/track/track';
import { ray, gather } from '../../src/character/world';

void trace;
const FLOOR = line([[-5000, 0], [20000, 0]]);
const DEG = 180 / Math.PI;

export const tests: Record<string, () => string | void> = {
  'stands still where it lands'() {
    const s = flat(FLOOR).run('.', 1);
    expect(s.s.mode === 'ground', 'on the ground');
    near(s.s.y, -11, 0.1, 'foot height');
    const x = s.s.x; s.run('.', 2); near(s.s.x, x, 0.01, 'still');
  },
  'gets to a jog at once and a run in time'() {
    const s = flat(FLOOR).run('.', 0.3);
    let jog = 0, run = 0; const t0 = s.b.t;
    s.run('r', 2, (r, b) => { if (!jog && r.gs >= 350) jog = b.t - t0; if (!run && r.gs >= 650) run = b.t - t0; });
    expect(jog < 0.22, `a jog in 0.22 s, took ${jog}`); expect(run > 0.5 && run < 1, `a run in 0.5 to 1 s, took ${run}`);
    let turn = 0; const t1 = s.b.t;
    s.run('l', 1, (r, b) => { if (r.gs < 0) { turn = b.t - t1; return true; } });
    expect(turn < 0.3, `turned round in 0.3 s, took ${turn}`);
    return `jog ${jog.toFixed(2)} s, run ${run.toFixed(2)} s, turn ${turn.toFixed(2)} s`;
  },
  'jumps higher for holding on'() {
    const top = (hold: number): number => { const s = flat(FLOOR).run('.', 0.3); let y = 0; s.jump('', hold, (r) => { y = Math.min(y, r.y); }).run('.', 1, (r) => { y = Math.min(y, r.y); }); return -y - 11; };
    const tap = top(0.03), held = top(0.6);
    near(held, 170, 30, 'held jump'); expect(tap < held * 0.55, `a tap well under it, got ${tap}`);
    return `tap ${tap.toFixed(0)}, held ${held.toFixed(0)}`;
  },
  'same run whichever way gravity points'() {
    const go = (turn: number): { x: number; y: number }[] => {
      const s = on('hills', -150, turn), out: { x: number; y: number }[] = [];
      s.run('.', 0.4).run('r', 1).jump('r', 0.3).run('r', 1).run('rd', 0.6).run('r', 1, () => { out.push(s.at()); });
      return out;
    };
    const a = go(0);
    for (const t of [90, 180, 37]) { const b = go(t / DEG), i = a.length - 1; near(Math.hypot(a[i].x - b[i].x, a[i].y - b[i].y), 0, 12, `the same place turned ${t}`); }
  },
  'joints cost nothing, kerbs neither'() {
    const s = flat(line(curve(-200, 5000, () => 0, 9, 0)), 0).run('.', 0.3).run('r', 2);
    near(s.s.gs, 660, 1, 'top speed');
    const k = on('run', 500).run('.', 0.3);
    let least = 1e9, air = 0;
    k.run('r', 0.5); k.run('r', 0.6, (r) => { least = Math.min(least, r.gs); if (r.mode !== 'ground') air++; });
    expect(k.s.x > 900, `over the first two kerbs, at ${k.s.x.toFixed(0)}`); expect(least > 300, `no stop, slowest ${least.toFixed(0)}`);
    return `slowest ${least.toFixed(0)}, ${air} steps in the air`;
  },
  'walks over 6 and 12 px kerbs, not 20'() {
    const s = on('run', 680).run('.', 0.3).run('r', 0.12).run('.', 0.3).run('r', 0.4);
    expect(s.s.x > 720, `past the 6 px one, at ${s.s.x.toFixed(0)}`);
    s.run('r', 0.8); expect(s.s.x > 1020, `past the 12 px one, at ${s.s.x.toFixed(0)}`);
    s.run('r', 1.2); near(s.s.x, 1289, 2, 'stopped by the 20 px one'); s.jump('r', 0.5); expect(s.s.x > 1310, 'over it with a jump');
  },
  'wobbly ground at 1200'() {
    const s = flat([...FLOOR.map((q) => ({ ...q, x2: 0 })), ...line(curve(0, 9000, () => 0, 9, 2.2, 7))], -100).run('.', 0.3).run('r', 1);
    s.s.gs = 1200; s.s.vx = 1200;
    s.b.pts.forEach((p) => { p.ox = p.x - 1200 * DT; });
    let air = 0, n = 0; const v0 = s.s.gs;
    s.run('r', 1.5, (r) => { n++; if (r.mode !== 'ground') air++; });
    expect(air < n * 0.05, `on the ground nearly all the time, in the air ${((air / n) * 100).toFixed(0)}%`);
    expect(s.s.gs > v0 - 1.5 * 90 - 100, `speed kept, now ${s.s.gs.toFixed(0)}`);
    return `${air}/${n} in the air, ${s.s.gs.toFixed(0)} px/s left`;
  },
  'runs the hand-drawn station'() {
    const s = on('wobble').run('.', 0.3);
    let slow = 0; s.run('r', 9, (r, b) => { if (b.t > 1 && Math.abs(r.vx) < 60) slow++; return r.x > 4600; });
    expect(s.s.x > 4600, `to the end, got to ${s.s.x.toFixed(0)}`);
    return `${s.b.t.toFixed(1)} s, ${(slow * DT).toFixed(2)} s nearly stopped`;
  },
  'half pipe: up the wall and on to the ceiling'() {
    const s = on('pipe', -300).run('.', 0.3);
    let up = 0, ceil = false;
    s.run('r', 1.1).run('rd', 0.01); s.s.gs = 1100; s.s.vx = 1100; s.b.pts.forEach((p) => { p.ox = p.x - 1100 * DT; });
    s.run('r', 3, (r) => { up = Math.min(up, r.y); if (r.mode === 'ground' && r.ny > 0.9) ceil = true; return ceil && r.mode === 'air'; });
    expect(ceil, `on the ceiling, highest ${up.toFixed(0)}`);
    const from = s.s.y; s.run('r', 0.9); expect(s.s.y > from + 100, 'comes down again');
  },
  'a run goes up a quarter pipe, runs out, and comes back down'() {
    const s = on('pipe', 1100).run('.', 0.3);
    let top = 0; s.run('r', 4, (r) => { top = Math.min(top, r.y); });
    expect(top < -330, `well up the wall, got ${top.toFixed(0)}`);
    return `up to ${(-top).toFixed(0)}`;
  },
  'spiral loop all the way round'() {
    const s = on('loop', -800).run('.', 0.3);
    let upside = 0, turned = 0, a0: number | null = null;
    s.run('r', 4, (r) => {
      if (r.mode === 'ground' && r.ny > 0.9) upside++;
      const a = Math.atan2(r.ny, r.nx); if (r.mode === 'ground') { if (a0 !== null) { let d = a - a0; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; turned += d; } a0 = a; }
      return Math.abs(turned) > 6;
    });
    expect(upside > 0, 'upside down at the top'); expect(Math.abs(turned) > 6, `all the way round, turned ${(turned * DEG).toFixed(0)}`);
  },
  'round the outside of a sticky ball'() {
    const s = on('loop', 1360).run('.', 0.3);
    let under = false; s.run('r', 3.5, (r) => { if (r.mode === 'ground' && r.ny > 0.95) under = true; return under && r.ny < -0.9; });
    expect(under, 'underneath'); expect(s.s.ny < -0.9 && s.s.mode === 'ground', 'back on top');
  },
  'gravity ring: round it with gravity turning'() {
    const s = on('lines', 3450).run('.', 0.3);
    let under = false; s.run('r', 3, (r) => { if (r.mode === 'ground' && r.ny > 0.95) under = true; });
    expect(under, 'underneath'); expect(s.s.mode === 'ground', 'still on it');
  },
  'up a shaft by wall jumps'() {
    const s = on('walls', 100).run('.', 0.3);
    // Under the shaft's left wall and up between the two.
    s.run('r', 0.8); s.run('.', 0.3);
    s.s.x = 230; const p = s.b.pts; const dx = 230 - (p[0].x + p[1].x) / 2; p.forEach((q) => { q.x += dx; q.ox = q.x; q.oy = q.y; });
    s.run('.', 0.2).jump('r', 0.4);
    let n = 0, dir = 'r', top = 0;
    s.run('r', 8, (r) => { top = Math.min(top, r.y); return true; });
    for (let i = 0; i < 4000 && s.s.y > -600; i++) {
      s.run(dir, DT); top = Math.min(top, s.s.y);
      const w = s.s;
      if (w.mode === 'air' && w.wallT > 0.09 && (dir === 'r' ? w.wall < 0 : w.wall > 0)) { dir = dir === 'r' ? 'l' : 'r'; s.jump(dir, 0.2); n++; }
      if (w.mode === 'ground' && w.y > -100) break;
    }
    expect(top < -500, `up it, got ${top.toFixed(0)} in ${n} jumps`);
    return `${n} jumps`;
  },
  'slides down a wall slower than it falls, and climbs one wall'() {
    const s = flat([...FLOOR, ...line([[100, 200], [100, -3000]])], 60, -1000);
    s.run('r', 1.2);
    expect(s.s.sliding, 'sliding'); near(s.s.vy, TUNE.slide1, 5, 'slide speed');
    const y = s.s.y; s.jump('r', 0.25).run('r', 0.25); expect(s.s.y < y - 40, `higher after a climbing jump: ${(y - s.s.y).toFixed(0)}`);
  },
  'grabs and climbs every ledge on the way'() {
    const s = on('ledges', 0).run('.', 0.3), got: string[] = [];
    // 110 and 160: jump, hang, climb.
    for (const [x, h] of [[460, 110], [820, 160], [820, 195]]) {
      const t = flat([...line([[-300, 0], [x, 0], [x, -h], [x + 1800, -h]])], x - 60).run('.', 0.3);
      let hung = false; t.jump('r', 0.5, (r) => { if (r.mode === 'hang') hung = true; }).run('r', 0.8, (r) => { if (r.mode === 'hang' || r.mode === 'climb') hung = true; });
      expect(t.s.mode === 'ground' && t.s.y < -h, `on top of ${h}, at ${t.s.y.toFixed(0)} ${t.s.mode}`); got.push(`${h}${hung ? ' hung' : ''}`);
    }
    void s;
    return got.join(', ');
  },
  'hangs from a floating line and drops with down'() {
    const s = flat([...FLOOR, ...line([[100, -190], [300, -190]])], 40).run('.', 0.3);
    s.jump('r', 0.8, (r) => r.mode === 'hang'); expect(s.s.mode === 'hang', `hanging, is ${s.s.mode} at ${s.s.y.toFixed(0)}`);
    s.run('.', 0.5); expect(s.s.mode === 'hang', 'still hanging'); near(s.s.y, -190 + 44, 1, 'hanging height');
    s.run('d', 0.6); expect(s.s.mode === 'ground' && s.s.y > -20, 'dropped');
  },
  'slides under a low ceiling and stays down until there is room'() {
    const s = on('crouch', 100).run('.', 0.3).run('r', 0.5).run('rd', 0.6);
    expect(s.s.slide, 'sliding');
    let under = false; s.run('r', 1.6, (r) => { if (r.x > 510 && r.x < 690) { under = true; expect(r.crouch, 'ducked under it'); } });
    expect(under && s.s.x > 720, `through, at ${s.s.x.toFixed(0)}`); expect(!s.s.crouch || s.s.x > 1080, 'up again');
  },
  'a slope: stands on 35, slides down from 65'() {
    const slope = (a: number): Sim => { const w = 600 / Math.tan(a / DEG); return flat(line([[-200, 0], [0, 0], [w, -600], [w + 200, -600]]), w / 2, -300 - 40).run('.', 1.2); };
    const a = slope(35), x = a.s.x; a.run('.', 1); near(a.s.x, x, 0.5, 'still on 35'); expect(a.s.mode === 'ground', 'on it');
    const b = slope(65); expect(b.s.y > -200, `slid off 65, at ${b.s.y.toFixed(0)}`);
  },
  'boost speeds up, honey slows down, bouncy throws up'() {
    const b = on('lines', 100).run('.', 0.3).run('r', 0.9); expect(b.s.gs > 900, `boosted, ${b.s.gs.toFixed(0)}`);
    const h = on('lines', 1300).run('.', 0.3).run('r', 0.8); expect(h.s.gs < 200, `slowed, ${h.s.gs.toFixed(0)} at ${h.s.x.toFixed(0)}`);
    const o = on('lines', 1000, 0, -200).run('.', 0.8); let y = 0; o.run('.', 0.6, (r) => { y = Math.min(y, r.y); }); expect(y < -100, `thrown up, ${y.toFixed(0)}`);
  },
  'no edge to grab where a wall stands on it'() {
    // Down a wall with a floor behind its foot; the same with the floor bent, sloping, and with a gap under the wall too small to climb through.
    const shapes: [string, Pt[][]][] = [
      ['corner', [[[0, -400], [0, 0], [-400, 0]]]],
      ['two lines', [[[0, -400], [0, 0]], [[0, 0], [-400, 0]]]],
      ['sloping', [[[0, -400], [0, 0], [-400, -90]]]],
      ['poking out', [[[0, -400], [0, 0]], [[6, 0], [-400, 0]]]],
      ['a gap', [[[0, -400], [0, -14]], [[0, 0], [-400, 0]]]],
    ];
    for (const [name, lines] of shapes) for (const way of [1, -1]) for (const turn of [0, 1.1, Math.PI]) {
      const segs = lines.flatMap((l) => line(l.map(([x, y]): Pt => [x * way, y])));
      const s = flat([...segs, ...line([[-600, 500], [600, 500]])], 14 * way, -250, turn);
      let hung = false;
      s.run(way > 0 ? 'l' : 'r', 2.5, (r) => { if (r.mode === 'hang' || r.mode === 'climb') hung = true; });
      expect(!hung, `no grab: ${name}, side ${way}, turned ${turn}`);
    }
    // The same corner with no wall on it is one.
    let hung = false;
    flat([...line([[0, 0], [-400, 0]]), ...line([[-600, 500], [600, 500]])], 20, 12).run('l', 1.5, (r) => { if (r.mode === 'hang') hung = true; });
    expect(hung, 'an open edge still grabbed');
  },
  'a pendulum or a tennis ball knocks it off its feet'() {
    // A ball from the left at a runner standing, running, in the air, and one it comes down on.
    const cases: [string, number, number, number, number, number, string][] = [
      ['pendulum, standing', PEND_R, -120, -30, 300, 0, '.'], ['pendulum, slow', PEND_R, -60, -20, 60, 0, '.'],
      ['tennis ball, standing', BALL_R, -200, -30, 700, 0, '.'], ['tennis ball, running at it', BALL_R, 200, -25, -500, 0, 'r'],
      ['pendulum under it', PEND_R, 0, -60, 0, 0, 'up'],
    ];
    for (const [name, r, x, y, vx, vy, keys] of cases) {
      const s = flat(FLOOR, 0, keys === 'up' ? -200 : 0);
      if (keys !== 'up') s.run('.', 0.1);
      let bx = x, by = y;
      s.before = () => { bx += vx * DT; by += vy * DT; movers.list[0] = Object.assign(blankMover(), { shape: BALL, x1: bx, y1: by, x2: bx, y2: by, th: r, vx1: vx * DT, vy1: vy * DT, vx2: vx * DT, vy2: vy * DT, flags: HITS }); movers.n = 1; };
      let mode = '';
      s.run(keys === 'up' ? '.' : keys, 1.5, () => { if (s.crashed) { mode = s.crashed; return true; } return; });
      expect(mode === 'kill', `${name}: crashed`);
      if (vx && keys === '.') expect(s.s.vx > 40, `${name}: thrown along, ${s.s.vx.toFixed(0)}`);
    }
  },
  'a ball crashes it at any speed and timing'() {
    const missed: string[] = [];
    for (const r of [PEND_R, BALL_R]) for (const v of [40, 150, 400, 700, 712, 1200, 2000]) for (const at of [0, 0.3, 0.6, 0.9]) for (const h of [-12, -30, -48]) for (const keys of ['.', 'l', 'r']) {
      const s = flat(FLOOR).run(keys, 0.1), from = s.s.x + 100 + at * v * DT, y = h - (h === -12 && r === PEND_R ? 5 : 0);
      let bx = from, popped = false;
      movers.onTouch = () => { popped = true; };
      s.before = () => { bx -= v * DT; movers.list[0] = Object.assign(blankMover(), { shape: BALL, x1: bx, y1: y, x2: bx, y2: y, th: r, vx1: -v * DT, vx2: -v * DT, flags: HITS, tag: 1 }); movers.n = popped ? 0 : 1; };
      s.run(keys, Math.min(4, 400 / v), () => popped || !!s.crashed);
      if (popped !== !!s.crashed || (!popped && !(keys === 'l' && v < 700))) missed.push(`r ${r} v ${v} at ${at} h ${h} ${keys} popped ${popped}`);
    }
    expect(!missed.length, `missed: ${missed.length}, ${missed.slice(0, 4).join('; ')}`);
  },
  'grabs a ferris wheel gondola as it comes by, and climbs on'() {
    const got: string[] = [];
    // [how the seat moves, px/s, and its tilt]
    for (const [vx, vy, tilt] of [[0, 0, 0], [0, -90, 0], [0, 90, 0], [80, 40, 0], [-80, -60, 0], [0, 60, 0.2], [0, -300, 0]]) for (const way of [1, -1]) {
      const s = flat(line([[-900, 600], [900, 600]]), 0, 0);
      let cx = way * (20 + 54), cy = -36;
      const c = Math.cos(tilt) * 54, d = Math.sin(tilt) * 54;
      s.before = () => {
        cx += vx * DT; cy += vy * DT;
        movers.list[0] = Object.assign(blankMover(), { shape: SEG, x1: cx - c, y1: cy - d, x2: cx + c, y2: cy + d, th: PLAT_TH, vx1: vx * DT, vy1: vy * DT, vx2: vx * DT, vy2: vy * DT }); movers.n = 1;
      };
      s.s.vy = vy; // as if it had fallen in beside it
      let hung = false, on = false;
      s.run(way > 0 ? 'r' : 'l', 1.2, (r) => { if (r.mode === 'hang') hung = true; if (hung && r.mode === 'ground' && r.onMover) { on = true; return true; } return; });
      got.push(`${vx},${vy}${tilt ? ' tilted' : ''} ${way}: ${hung ? 'hung' : '-'}${on ? ' on' : ''}`);
    }
    expect(got.every((g) => g.endsWith('hung on')), `every one grabbed and climbed: ${got.join('; ')}`);
  },
  'hanging, it is not carried through floors or walls, nor off by something else, and never by a ball'() {
    const plank = (x: number, y: number, vx: number, vy: number, src: string): Mover => Object.assign(blankMover(), { shape: SEG, x1: x, y1: y, x2: x + 108, y2: y, th: PLAT_TH, vx1: vx * DT, vx2: vx * DT, vy1: vy * DT, vy2: vy * DT, src });
    for (const keys of ['.', 'r']) {
      // Down on to a floor, and sideways into a wall.
      const s = flat(line([[-9000, 60], [9000, 60]])); let cy = -36, hung = false;
      s.s.vy = 90; s.before = () => { cy += 90 * DT; movers.list[0] = plank(20, cy, 0, 90, 'a'); movers.n = 1; };
      s.run('r', 0.05, (r) => { hung ||= r.mode === 'hang'; }); expect(hung, 'hangs');
      s.run(keys, 2.5, (r) => { expect(r.y < 53, `stays over the floor (${keys}): ${r.y.toFixed(0)}`); });
    }
    const w = flat([...line([[-900, 900], [900, 900]]), ...line([[-80, -300], [-80, 300]])]); let wx = 20;
    w.before = () => { wx -= 90 * DT; movers.list[0] = plank(wx, -36, -90, 0, 'a'); movers.n = 1; };
    w.run('r', 0.05); expect(w.s.mode === 'hang', 'hangs');
    w.run('.', 1.5, (r) => { expect(r.x > -73, `stays on its side of the wall: ${r.x.toFixed(0)}`); });
    // Another platform passes its hands.
    const o = flat(line([[-900, 900], [900, 900]])); let ox = 400;
    o.before = () => { ox -= 200 * DT; movers.list[0] = plank(ox, -52, -200, 0, 'b'); movers.list[1] = plank(20, -36, 0, 0, 'a'); movers.n = 2; };
    o.run('r', 0.05); expect(o.s.mode === 'hang', 'hangs');
    o.run('.', 3, (r) => { expect(r.mode !== 'hang' || Math.abs(r.x) < 8, `not carried off: ${r.x.toFixed(0)}`); });
    for (let x0 = 24; x0 < 60; x0 += 4) for (let y0 = -60; y0 <= -20; y0 += 5) for (const v of [0, -100, -300]) {
      const b = flat(line([[-900, 900], [900, 900]])); let bx = x0;
      b.before = () => { bx += v * DT; movers.list[0] = Object.assign(blankMover(), { shape: BALL, x1: bx, x2: bx, y1: y0, y2: y0, th: BALL_R, vx1: v * DT, vx2: v * DT, flags: HITS }); movers.n = 1; };
      b.run('r', 0.15, (r) => { expect(r.mode !== 'hang', `no hanging from a ball at ${x0},${y0}`); });
    }
  },
  'with a taco it runs over spikes, lands on them and jumps off'() {
    const spikes = (): void => { movers.list[0] = Object.assign(blankMover(), { shape: SEG, x1: 200, y1: -4, x2: 700, y2: -4, th: 5, flags: KILL }); movers.n = 1; };
    const s = flat(FLOOR).run('.', 0.1); s.b.tough = true; s.before = spikes;
    s.run('r', 2); expect(s.s.x > 750, `over them: ${s.s.x.toFixed(0)}`);
    const t = flat(FLOOR, 400, -80); t.b.tough = true; t.before = spikes;
    t.run('.', 0.8); expect(t.s.mode === 'ground', 'stands on them');
    let top = 0; t.jump('.', 0.4, (r) => { top = Math.min(top, r.y); }); expect(top < -80, `jumps off them: ${top.toFixed(0)}`);
    const n = flat(FLOOR).run('.', 0.1); n.before = spikes; n.run('r', 1); expect(n.crashed === 'kill', 'without one they kill');
  },
  'keeps its momentum out of a zero-G bubble'() {
    const bubble = { shape: CIRCLE, cx: 0, cy: -130, ux: 1, uy: 0, hl: 150, hw: 150, g: 0, wind: 0, drag: 0, feather: 20 } as Field;
    const go = (keys: string, held: number, g = 0): { inside: number; out: number; top: number; vx: number } => {
      const s = flat(FLOOR).run('.', 0.2);
      fields.list[0] = { ...bubble, g }; fields.n = 1;
      let inside = 0, out = 0, top = 0, vx = 0;
      const see = (r: { x: number; y: number; vx: number; vy: number }): void => { top = Math.max(top, -r.y); if (r.y > -270) { if (!out) inside = -r.vy; } else if (r.y < -310 && !out) { out = -r.vy; vx = r.vx; } };
      s.jump(keys, held, see).run(keys, 1.6, see);
      fields.n = 0;
      return { inside, out, top, vx };
    };
    const tap = go('.', 0.03), hold = go('.', 0.6), run = go('r', 0.03);
    expect(tap.inside > 400 && tap.inside < 600, `a tap floats up, not a rocket: ${tap.inside.toFixed(0)}`);
    expect(hold.inside > tap.inside + 150, `held goes faster: ${hold.inside.toFixed(0)}`);
    for (const [n, g] of [['tap', tap], ['hold', hold], ['run', run]] as const) {
const slowed = Math.sqrt(Math.max(0, g.inside * g.inside - 2 * 1000 * 45));
      expect(g.out > slowed - 40, `${n}: only gravity slows it as it leaves, ${g.inside.toFixed(0)} to ${g.out.toFixed(0)}, not ${slowed.toFixed(0)}`);
      const most = 281 + (g.inside * g.inside) / 2000;
      expect(g.top > most - 60, `${n}: carried up by it to about ${most.toFixed(0)}, got ${g.top.toFixed(0)}`);
    }
    return `tap ${tap.inside.toFixed(0)} px/s to ${tap.top.toFixed(0)} up, held ${hold.inside.toFixed(0)} to ${hold.top.toFixed(0)}`;
  },
  'walks off a ledge and falls, a slow one too'() {
    for (const v of [130, 660]) {
      const s = flat([...line([[-500, 0], [200, 0], [200, 190]]), ...line([[200, 190], [2000, 190]])], 0).run('.', 0.3);
      s.run('r', 2, (r) => { if (r.gs > v && r.mode === 'ground') r.gs = v; return r.y > 170; });
      expect(s.s.y > 170 && s.s.x > 205, `down at ${v}, at ${s.s.x.toFixed(0)},${s.s.y.toFixed(0)}`);
    }
  },
  'a shelf with a wall just past it: it flies'() {
    const s = flat([...line([[-900, 0], [200, 0]]), ...line([[240, -200], [240, 600]]), ...line([[-100, 400], [400, 400]])], -600).run('.', 0.2);
    let low = -99; s.run('r', 4, (r) => { low = Math.max(low, r.y); });
    expect(low > 380, `down the gap, got to ${low.toFixed(0)}`);
  },
  '45 degree V pit: in and out'() {
    const s = flat(line([[-600, 0], [0, 0], [150, 150], [300, 0], [900, 0]]), -300).run('.', 0.2);
    s.run('r', 3); expect(s.s.x > 400, `out the other side, at ${s.s.x.toFixed(0)},${s.s.y.toFixed(0)}`);
  },
  'pipe entry at 1200'() {
    const s = flat([...line([[-3000, 0], [0, 0]]), ...line(arcPts(0, -260, 260, 90, -90))], -900).run('.', 0.2);
    s.s.gs = 1200; s.s.vx = 1200; s.b.pts.forEach((p) => { p.ox = p.x - 1200 * DT; });
    let air = 0, ceil = false; s.run('r', 1.6, (r) => { if (r.mode === 'ground' && r.ny > 0.9) ceil = true; if (!ceil && r.mode !== 'ground') air++; return ceil; });
    expect(ceil && air < 5, `round to the top without leaving it (${air} steps in the air)`);
  },
  'a line end in the ribs does not hold it'() {
    for (let y = -70; y <= 0; y += 3) {
      const s = flat([...line([[100, y], [400, y]]), ...line([[-500, 300], [900, 300]])], 60, y + 30);
      s.s.vx = 500; s.b.pts.forEach((p) => { p.ox = p.x - 500 * DT; });
      s.run('.', 0.3); const x = s.s.x, yy = s.s.y; s.run('.', 0.4);
      expect(s.s.mode === 'ground' || Math.hypot(s.s.x - x, s.s.y - yy) > 20, `moving on, tip at ${y}, stuck at ${x.toFixed(0)},${yy.toFixed(0)}`);
    }
  },
  'never through a line, never stuck: 60 random runs'() {
    let worst = 0;
    for (let seed = 1; seed <= 60; seed++) {
      let a = seed * 7919; const r = (): number => { a = (a * 1103515245 + 12345) & 0x7fffffff; return a / 0x7fffffff; };
      clear();
      // A closed box with hand-drawn clutter in it.
      put(line([[-600, -600], [600, -600], [600, 300], [-600, 300], [-600, -600]]));
      for (let i = 0; i < 9; i++) { const x = r() * 1000 - 500, y = r() * 700 - 450, an = r() * 6.3, pts: Pt[] = [[x, y]]; let h = an; for (let j = 0; j < 14; j++) { h += (r() - 0.5) * 0.7; const p = pts[pts.length - 1]; pts.push([p[0] + Math.cos(h) * 16, p[1] + Math.sin(h) * 16]); } put(line(pts)); }
      const s = new Sim(0, -100);
      let px = s.s.x, py = s.s.y;
      const n0 = segs.size;
      for (let i = 0; i < 60; i++) {
        const keys = ['l', 'r', 'r', 'l', '.', 'rd', 'ld'][Math.floor(r() * 7)];
        const go = r() < 0.5 ? (f: (q: typeof s.s) => void) => s.jump(keys, 0.25, f) : (f: (q: typeof s.s) => void) => s.run(keys, 0.25, f);
        go((q) => {
          if (Number.isNaN(px)) { px = q.x; py = q.y; return; }
          const dx = q.x - px, dy = q.y - py, d = Math.hypot(dx, dy);
          if (d > 1e-6 && s.b.t > 0.02) { gather(px, py, 60); if (ray(px, py, dx / d, dy / d, d) < d) throw new Error(`expected no line crossed: seed ${seed} t ${s.b.t.toFixed(3)} ${q.mode} ${px.toFixed(1)},${py.toFixed(1)} -> ${q.x.toFixed(1)},${q.y.toFixed(1)}`); }
          worst = Math.max(worst, d); px = q.x; py = q.y;
        });
        expect(Math.abs(s.s.x) < 600 && s.s.y > -600 && s.s.y < 300, `inside the box, seed ${seed}: ${s.s.x.toFixed(0)},${s.s.y.toFixed(0)}`);
      }
      void n0;
    }
    return `longest step ${worst.toFixed(1)} px`;
  },
};
