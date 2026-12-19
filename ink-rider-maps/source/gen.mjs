import { poly, arcPts, ease, fn } from './geo.mjs';
import { dropLoop } from './looptest.mjs';
import { sim } from './sim.mjs';
const D2R = Math.PI / 180;
export const log = []; export let last;

// A frame maps local course coordinates (x right, y down, gravity down) to the screen.
// flip: rotated 180 degrees about (ox, oy), for the upside-down sky road.
function frame(flip = false, ox = 0, oy = 0) {
  const S = (p) => flip ? [ox - p[0], oy - p[1]] : p;
  return {
    flip, S, L: S, V: (v) => flip ? [-v[0], -v[1]] : v,
    past: (u) => flip ? `(R) => ride.gy < 0 && R.x < ${ox - u}` : `(R) => R.x > ${u}`,
    pastFar: (u, v) => flip ? `(R) => ride.gy < 0 && R.x < ${ox - u} && R.y < ${oy - v}` : `(R) => R.x > ${u} && R.y > ${v}`,
  };
}

export function makeBuilder() {
  const T = []; last = T;
  const B = { T, F: frame(), I: {} };
  B.seg = (pts, type = 'n') => { poly(pts.map(B.F.S), type, T); return pts.at(-1); };
  B.raw = (localSegs) => { for (const s of localSegs) { const a = B.F.S([s[0], s[1]]), b = B.F.S([s[2], s[3]]); T.push([...a, ...b, s[4]].map((v, i) => i < 4 ? Math.round(v * 10) / 10 : v)); } };
  B.probe = async (u) => {
    const r = await sim(T, { secs: 200, every: 1 / 240, stopAt: B.F.past(u) });
    if (r.ev.what !== 'stop') throw Object.assign(new Error(`probe to ${Math.round(u)}: ${r.ev.what} at ${Math.round(r.ev.x)},${Math.round(r.ev.y)}`), { r });
    const t = r.trace.at(-1), [x, y] = B.F.L([t[0], t[1]]), [vx, vy] = B.F.V([t[5], t[6]]);
    return { x, y, vx, vy, v: t[2], t: r.ev.t };
  };
  B.speed = async (name, u) => { const s = await B.probe(u); log.push(`${name}: v=${s.v} t=${s.t.toFixed(1)}`); return s; };
  // Fly off the end of the track with several riders and lay one straight
  // landing ramp (at `deg`) under all their flight paths.
  B.configs = [['bike', 0.8], ['bike', 0.4], ['bike', 1.1], ['scooter', 0.8], ['skateboard', 0.8], ['wheelchair', 0.8], ['truck', 0.8]];
  B.fly = async (lipU, { deg = 30, pre = 500, len = 300, type = 'n', clear = 90, only = [['bike', 0.8]] } = {}) => {
    const lip = B.F.L(T.at(-1).slice(2, 4)), lipV = lip[1], tan = Math.tan(deg * D2R);
    const paths = [];
    for (const [vehicle, nose] of only) {
      const r = await sim(T, { vehicle, nose, secs: 200, every: 1 / 120, stopAt: B.F.pastFar(lipU, lipV + 3000) });
      const tr = r.trace.map((t) => { const [x, y] = B.F.L([t[0], t[1]]), [vx, vy] = B.F.V([t[5], t[6]]), [lx, ly] = B.F.L([t[7], t[8]]); return [x, y, t[2], 0, t[4], vx, vy, lx, ly]; });
      const i0 = tr.findIndex((t) => t[0] > lipU && (B.F.flip ? t[4] === 1 : true));
      const ok = (r.ev.what === 'stop' || r.ev.what === 'lost') && i0 >= 0;
      if (!ok) { if (!paths.length) throw Object.assign(new Error(`fly ${Math.round(lipU)}: ${r.ev.what} at ${Math.round(r.ev.x)},${Math.round(r.ev.y)}`), { r }); continue; }
      const f = tr.slice(i0).map((t) => [t[7], t[8], t[5], t[6], t[2]]);
      let k = f.findIndex((t) => t[3] > t[2] * tan);
      if (k < 0) k = f.length - 1;
      paths.push({ f, k, c: f[k][1] - tan * f[k][0], name: vehicle + nose });
    }
    // Landing hill: the main path, dropped away from it more and more before
    // touchdown, so shorter flights still come down onto it; then straight on.
    const P = paths[0], f = P.f, k = P.k, [lx, ly] = [f[k][0], f[k][1] + 2];
    const pts = [];
    for (let j = 0; j < k; j += 3) { const d = lx - f[j][0]; if (d <= pre && d > 0) { const q = d / pre; pts.push([f[j][0], f[j][1] + 2 + clear * q * q]); } }
    const a = Math.atan2(f[k][3], f[k][2]);
    pts.push([lx, ly], [lx + Math.cos(a) * len, ly + Math.sin(a) * len]);
    B.seg(pts, type);
    return { p: pts.at(-1), deg: a / D2R, land: [lx, ly], start: pts[0], v: f[k][4] };
  };
  // Bend a landing slope back to `to` degrees with a radius that suits speed v.
  B.runout = (L, to = 0, min = 500) => {
    const R = Math.max(min, (L.v || 1500) ** 2 / 2000), a = L.deg, p = L.p;
    const c = [p[0] + R * Math.sin(a * D2R), p[1] - R * Math.cos(a * D2R)];
    return B.seg(arcPts(c[0], c[1], R, a + 90, to + 90, 30));
  };
  // Edge -> trampoline D below -> landing. Tries depths until the bike rides 900 px past the landing.
  B.bounce = async (p, depths, w = 300) => {
    const n0 = T.length;
    for (const deg of [20, 26, 15, 32]) for (const D of depths) {
      T.length = n0;
      try {
        const s = await B.probe(p[0] - 2);
        const cx = s.x + s.vx * Math.sqrt(2 * D / 1000);
        B.seg([[cx - w, p[1] + D], [cx + w, p[1] + D]], 'o');
        const L = await B.fly(cx + 400, { deg, pre: 500, len: 150 });
        const q = B.runout(L);
        B.seg([q, [q[0] + 900, q[1]]]);
        await B.probe(q[0] + 880);
        log.push(`bounce ok at D=${D} deg=${deg}`);
        return { tramp: [cx - w, p[1] + D, cx + w], land: L.start, p: q };
      } catch (e) { log.push(`bounce D=${D} failed: ${e.message}`); }
    }
    throw new Error('no bounce worked');
  };
  // Sticky wall climb: quarter pipe, wall (boosts low down), rounded lip, ledge.
  // Build variants in turn until the bike gets `check` px past the end of one.
  B.attempt = async (name, variants, fn, check = 20) => {
    const n0 = T.length;
    for (const v of variants) {
      T.length = n0;
      try { const r = await fn(v); await B.probe(r.p[0] - check); log.push(`${name} ok ${JSON.stringify(v)}`); return r; }
      catch (err) { log.push(`${name} ${JSON.stringify(v)} failed: ${err.message}`); B.lastErr = err; }
    }
    throw Object.assign(new Error(`no ${name} worked`), { r: B.lastErr?.r });
  };
  B.shaft = (p, Hc = 1000, Rq = 240, rho = 240, BH = 400) => {
    const W = p[0] + Rq, y = p[1];
    B.seg(arcPts(p[0], p[1] - Rq, Rq, 90, 0), 'k');
    for (let h = 0; h < Hc; h += 200) {
      if (h >= BH) { B.seg([[W, y - Rq - h], [W, y - Rq - Math.min(Hc, h + 200)]], 'k'); continue; }
      B.seg([[W, y - Rq - h], [W, y - Rq - h - 80]], 'k'); B.seg([[W, y - Rq - h - 80], [W, y - Rq - h - 200]], 'b');
    }
    const top = y - Rq - Hc;
    B.seg(arcPts(W + rho, top, rho, 180, 270), 'k');
    return { p: B.seg([[W + rho, top - rho], [W + rho + 150, top - rho]], 'k'), W, base: y, top: top - rho };
  };
  // A run of tabletop jumps: [run, kick angle, landing angle].
  B.tables = async (p, list) => {
    const out = [];
    for (const [run, kick, land] of list) {
      p = B.seg(ease(p, 0, [p[0] + run, p[1] - 20], kick, 0.45));
      const k = p;
      const L = await B.fly(p[0] - 2, { deg: land, len: 120 });
      p = B.runout(L);
      out.push([k, L.start, p]);
    }
    return { p, list: out };
  };
  // Buildings: fly onto each roof (a slope then flat) and off its edge.
  B.roofs = async (p, list) => {
    const out = []; let L;
    for (const [w, deg] of list) {
      if (!w) { L = await B.fly(p[0] - 2, { deg, pre: 500, len: 260 }); break; }
      const r = await B.attempt('roof', [[deg, 70], [deg, 200], [deg + 4, 150], [deg - 4, 200], [deg + 8, 250]], async ([d, len]) => {
        const L = await B.fly(p[0] - 2, { deg: d, pre: 500, len });
        let q = B.runout(L);
        q = B.seg([q, [q[0] + w, q[1]]]);
        return { p: q, L };
      }, 10);
      p = r.p;
      out.push({ x0: r.L.start[0], y0: r.L.start[1], x1: p[0], y: p[1] });
    }
    return { roofs: out, L };
  };
  B.loop = (p, opts) => { const L = []; const e = dropLoop(L, p[0], p[1], opts); B.raw(L); return e; };
  // Try loop variants until the bike comes out riding.
  B.loopTry = async (p, variants) => {
    const n0 = T.length;
    for (const v of variants) {
      T.length = n0;
      const e = B.loop(p, v);
      try { await B.probe(e[0] - 20); log.push(`loop ok ${JSON.stringify(v)}`); return { p: e, v }; }
      catch (err) { log.push(`loop ${JSON.stringify(v)} failed: ${err.message}`); B.lastErr = err; }
    }
    throw Object.assign(new Error('no loop worked'), { r: B.lastErr?.r });
  };
  return B;
}

export async function build() {
  const B = makeBuilder(), I = B.I, seg = B.seg;
  let p, L, s;
  // ===== A: SUMMIT TO SEA =====
  // 1 summit platform
  I.summit = [-260, 420, 50];
  seg([[-260, 50], [420, 50]]);
  // 2 ski run with moguls into the big kicker
  p = seg(ease([420, 50], 0, [900, 210], 24));
  { const x0 = p[0], y0 = p[1], tn = Math.tan(24 * D2R);
    p = seg(fn(x0, x0 + 1300, (x) => y0 + (x - x0) * tn + 18 * Math.sin((x - x0) / 1300 * Math.PI * 4) * Math.sin((x - x0) / 1300 * Math.PI))); }
  I.skiRun = [420, p[0]];
  p = seg(ease(p, 24, [p[0] + 480, p[1] + 110], -10, 0.45));
  I.kicker = p;
  L = await B.fly(p[0] - 2, { deg: 28, len: 200, pre: 500 });
  I.skiLand = L;
  // 3 forest: runout, long climb, two tabletops
  p = B.runout(L);
  p = seg([p, [p[0] + 400, p[1]]]);
  I.forest0 = p;
  p = seg(ease(p, 0, [p[0] + 1500, p[1] - 380], -16, 0.45));
  p = seg(ease(p, -16, [p[0] + 1100, p[1] - 160], 0, 0.45));
  I.forestTop = p;
  { const r = await B.tables(p, [[350, -9, 20], [450, -12, 22]]); p = r.p; I.tables = r.list; }
  I.forest1 = p;
  // 4 canyon: broken bridge, trampoline below
  p = seg([p, [p[0] + 300, p[1]]]);
  I.bridge0 = p;
  p = seg([p, [p[0] + 700, p[1]]]);
  I.bridgeEdge = p;
  { const r = await B.bounce(p, [180, 220, 260, 300, 340]);
    I.tramp = r.tramp; I.bridgeFar = r.land;
    p = seg([r.p, [r.p[0] + 350, r.p[1]]]);
    I.bridgeFarEnd = p; }
  // 5 waterfall cliff jump into loop #1
  I.cliff = p;
  L = await B.fly(p[0] - 2, { deg: 42, pre: 500, len: 450 });
  I.cliffLand = L;
  p = B.runout(L);
  p = seg([p, [p[0] + 300, p[1]]]);
  I.loop1In = p;
  await B.speed('loop1 entry', p[0]);
  { const r = await B.loopTry(p, [{ r: 190, boostLen: 260, run: 500 }, { r: 210, boostLen: 0, run: 500 }, { r: 170, boostLen: 0, run: 500, hole: [-16, 150] }]);
    p = r.p; I.loop1 = { ...r.v, at: I.loop1In }; }
  // 6 mine: rails into the mountain, sticky shaft climb with boosts
  I.mine0 = p;
  p = seg(ease(p, 0, [p[0] + 900, p[1] + 120], 0, 0.45));
  p = seg([p, [p[0] + 500, p[1]]]);
  I.shaft = p;
  { const r = B.shaft(p); p = r.p; I.shaftTop = p; I.shaftW = r.W; I.shaftBase = r.base; }
  p = seg([p, [p[0] + 500, p[1]]]);
  await B.speed('shaft top', p[0] - 10);
  // 7 village: road down into town, then a rooftop run
  I.village0 = p;
  p = seg(ease(p, 0, [p[0] + 1100, p[1] + 220], 0, 0.45));
  p = seg(ease(p, 0, [p[0] + 400, p[1] - 30], -14, 0.45));
  { const r = await B.roofs(p, [[420, 22], [380, 24], [460, 22], [0, 26]]); I.roofs = r.roofs; L = r.L; }
  I.roofLand = L;
  p = B.runout(L, 12);
  I.street = p;
  // 8 harbour highway: boost, loop #2, jump over the water onto the pier
  p = seg([p, [p[0] + 900, p[1] + 900 * Math.tan(12 * D2R)]]);
  p = seg(ease(p, 12, [p[0] + 700, p[1] + 80], 0, 0.45));
  I.loop2In = p;
  await B.speed('loop2 entry', p[0]);
  { const r = await B.loopTry(p, [{ r: 230, boostLen: 0, run: 500, H: 180, hole: [-16, 150] }, { r: 250, boostLen: 0, run: 500, H: 180, hole: [-16, 170] }]);
    p = r.p; I.loop2 = { ...r.v, at: I.loop2In }; }
  p = seg(ease(p, 0, [p[0] + 700, p[1] + 40], -16, 0.45));
  I.harbourKick = p;
  L = await B.fly(p[0] - 2, { deg: 18, pre: 500, len: 100 });
  I.pierLand = L;
  p = B.runout(L);
  p = seg([p, [p[0] + 900, p[1]]]);
  I.pier = [L.start[0], p[0], p[1]];
  await B.speed('pier end', p[0] - 10);
  // ===== LAUNCH TOWER: quarter pipe into a vertical gravity wall =====
  I.nA = B.T.length;
  const YTOP = -1200, RQ = 320;
  const XT = p[0] + RQ;
  { const yp = p[1];
    seg(arcPts(p[0], yp - RQ, RQ, 90, 0, 20), 'g');
    let y = yp - RQ; const strips = [[300, 300], [900, 300]]; // [start above base, length] boosts
    const cuts = [y];
    for (const [a, l] of strips) cuts.push(yp - RQ - a, yp - RQ - a - l);
    cuts.push(YTOP + RQ);
    for (let i = 0; i < cuts.length - 1; i++) B.seg([[XT, cuts[i]], [XT, cuts[i + 1]]], i % 2 ? 'b' : 'g');
    seg(arcPts(XT - RQ, YTOP + RQ, RQ, 0, -90, 20), 'g');
    I.tower = { x: XT, y0: yp, y1: YTOP, r: RQ };
  }
  // ===== B: THE UPSIDE-DOWN SKY ROAD (built right-way-up, turned 180 degrees) =====
  I.nSky0 = B.T.length;
  B.F = frame(true, XT, YTOP);
  const RL = 320;
  p = seg([[RQ, 0], [RQ + 300, 0]], 'g');
  p = seg([p, [p[0] + 300, 0]]);
  I.sky0 = p;
  await B.speed('sky start', p[0]);
  // cloud climb to take the rocket speed off
  p = seg(ease(p, 0, [p[0] + 1200, p[1] - 380], -16, 0.45));
  p = seg(ease(p, -16, [p[0] + 900, p[1] - 120], 0, 0.45));
  I.skyTop = p;
  await B.speed('sky climb top', p[0]);
  // floating islands
  I.islands = [];
  for (const [w, deg] of [[500, 22], [420, 24], [520, 22]]) {
    const lip = p;
    L = await B.fly(p[0] - 2, { deg, pre: 500, len: 80 });
    p = B.runout(L);
    p = seg([p, [p[0] + w, p[1]]]);
    I.islands.push({ x0: L.start[0], x1: p[0], y: p[1], lip });
  }
  // cloud trampoline
  p = seg(ease(p, 0, [p[0] + 800, p[1] - 260], -14, 0.45));
  p = seg(ease(p, -14, [p[0] + 500, p[1] - 60], 0, 0.45));
  p = seg([p, [p[0] + 400, p[1]]]);
  I.cloudDeck = p;
  { const r = await B.bounce(p, [180, 220, 260, 300, 340], 280);
    I.skyTramp = r.tramp; I.skyTrampLand = r.land; p = r.p; }
  // loop #3, upside down
  p = seg([p, [p[0] + 800, p[1]]]);
  I.loop3In = p;
  await B.speed('loop3 entry', p[0]);
  { const r = await B.loopTry(p, [{ r: 200, boostLen: 300, run: 500 }, { r: 200, boostLen: 0, run: 500 }, { r: 220, boostLen: 150, run: 500, hole: [-16, 150] }, { r: 180, boostLen: 0, run: 500, hole: [-16, 150] }, { r: 240, boostLen: 0, run: 500, hole: [-16, 150] }]);
    p = r.p; I.loop3 = { ...r.v, at: I.loop3In }; }
  // the moon jump
  p = seg(ease(p, 0, [p[0] + 600, p[1] - 30], -16, 0.45));
  I.moonKick = p;
  L = await B.fly(p[0] - 2, { deg: 26, pre: 500, len: 200 });
  I.moonLand = L;
  p = B.runout(L);
  p = seg([p, [p[0] + 300, p[1]]]);
  // cloud hops
  { const r = await B.tables(p, [[400, -12, 22], [400, -14, 24], [500, -18, 28]]); p = r.p; I.cloudHops = r.list; }
  // climb up to the sky castle and over its towers
  p = seg(ease(p, 0, [p[0] + 1300, p[1] - 420], -18, 0.45));
  p = seg(ease(p, -18, [p[0] + 700, p[1] - 120], 0, 0.45));
  p = seg([p, [p[0] + 300, p[1]]]);
  I.castle0 = p;
  p = seg(ease(p, 0, [p[0] + 300, p[1] - 15], -10, 0.45));
  { const r = await B.roofs(p, [[360, 22], [300, 24], [420, 22], [0, 26]]); I.castle = r.roofs; L = r.L; }
  p = B.runout(L);
  p = seg([p, [p[0] + 600, p[1]]]);
  // the beanstalk: a sticky climb
  I.bean0 = p;
  { const r = await B.attempt('beanstalk', [[1200, 400], [1000, 400], [1200, 600], [1200, 200], [800, 400], [1400, 600]], async ([H, BH]) => {
      const r = B.shaft(p, H, 240, 240, BH); r.p = B.seg([r.p, [r.p[0] + 600, r.p[1]]]); return r; }, 100);
    p = r.p; I.bean = r; }
  await B.speed('beanstalk top', p[0] - 10);
  // down the cloud slide into the double loop
  p = seg(ease(p, 0, [p[0] + 900, p[1] + 380], 28, 0.45));
  p = seg(ease(p, 28, [p[0] + 900, p[1] + 260], 0, 0.45));
  I.dbl1In = p;
  { const r = await B.loopTry(p, [{ r: 200, boostLen: 200, run: 400 }, { r: 200, boostLen: 0, run: 400 }, { r: 230, boostLen: 0, run: 400, hole: [-16, 150] }]);
    p = r.p; I.dbl1 = { ...r.v, at: I.dbl1In }; }
  I.dbl2In = p;
  { const r = await B.loopTry(p, [{ r: 200, boostLen: 300, run: 600 }, { r: 200, boostLen: 0, run: 600 }, { r: 230, boostLen: 150, run: 600, hole: [-16, 150] }, { r: 180, boostLen: 0, run: 600, hole: [-16, 150] }]);
    p = r.p; I.dbl2 = { ...r.v, at: I.dbl2In }; }
  // the comet: a jet-stream boost into the biggest kicker on the map
  p = seg([p, [p[0] + 600, p[1]]], 'b');
  I.jet = [p[0] - 600, p[0], p[1]];
  p = seg([p, [p[0] + 300, p[1]]]);
  p = seg(ease(p, 0, [p[0] + 600, p[1] - 60], -20, 0.45));
  I.cometKick = p;
  L = await B.fly(p[0] - 2, { deg: 30, pre: 500, len: 400 });
  I.cometLand = L;
  p = B.runout(L);
  p = seg([p, [p[0] + 300, p[1]]]);
  await B.speed('comet landed', p[0] - 10);
  // home straight to the drop tower
  I.skyEnd0 = p;
  // The drop tower lands at YB, well below the summit; a climb up the mountain
  // road then bleeds the speed so every lap reaches the summit like the first.
  const YB = 1800, CLIMB = Math.tan(24 * D2R);
  const climbX0 = -260 - 500 - (YB - 50 - 120) / CLIMB - 700; // where the runway starts climbing
  const UEND = Math.max(XT - (climbX0 - 400 - RL), p[0] + 700), XE = XT - UEND;
  I.home = [p[0], UEND];
  p = seg([p, [UEND - 200, p[1]]]);
  p = seg([p, [UEND, p[1]]], 'g');
  I.skyEnd = p;
  I.nSky1 = B.T.length;
  // ===== DROP TOWER back down to the summit =====
  B.F = frame();
  { const [xe, ye] = [XE, YTOP - p[1]];
    seg(arcPts(xe, ye + RL, RL, -90, -180, 20), 'g');
    seg([[xe - RL, ye + RL], [xe - RL, YB - RL]], 'g');
    seg(arcPts(xe, YB - RL, RL, 180, 90, 20), 'g');
    let q = seg([[xe, YB], [xe + 400, YB]], 'g');
    q = seg([q, [climbX0, YB]]);
    q = seg(ease(q, 0, [q[0] + 700, q[1] - 60], -24, 0.45));
    q = seg([q, [-260 - 500, 50 + 60]]);
    seg(ease(q, -24, [-260, 50], 0, 0.5));
    I.drop = { x: xe - RL, y0: ye, y1: YB, r: RL };
    I.summitRoad = [xe, climbX0, YB];
    I.nRoad0 = I.nSky1;
  }
  return B;
}
