import { kit, rnd, textWidth } from './shapes.mjs';
import { arcPts } from './geo.mjs';

export function decorate(T, I) {
  const out = [];
  const K = kit(out);
  const counts = {}; let lastN = 0, lastName = 'start'; const mark = (n) => { counts[lastName] = out.length - lastN; lastN = out.length; lastName = n; };
  const XT = I.tower.x, YT = I.tower.y1;
  const toSky = (p) => [XT - p[0], YT - p[1]];
  const solid = T.filter((s) => s[4] !== 's');
  // Top surface of course A at x (screen), and of the sky road at u (local).
  const surf = (segs, x) => { let best = null; for (const s of segs) { const [a, b] = s[0] <= s[2] ? [[s[0], s[1]], [s[2], s[3]]] : [[s[2], s[3]], [s[0], s[1]]]; if (x < a[0] || x > b[0] || b[0] - a[0] < 1e-6) continue; const y = a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); if (best === null || y < best) best = y; } return best; };
  const Aseg = [...T.slice(0, I.nA), ...T.slice(I.nSky1)].filter((s) => s[4] !== 's');
  const Sseg = T.slice(I.nSky0, I.nSky1).map((s) => [...toSky([s[0], s[1]]), ...toSky([s[2], s[3]]), s[4]]);
  const gA = (x) => surf(Aseg, x), gS = (u) => surf(Sseg, u);
  const along = (g, x0, x1, step, fn) => { for (let x = x0; x <= x1; x += step * (0.7 + rnd(0, 0.6))) { const y = g(x); if (y !== null) fn(x, y); } };
  const person = (x, y, s = 1, wave = false) => { K.circle(x, y - 46 * s, 7 * s, 8); K.line(x, y - 39 * s, x, y - 18 * s); K.L([[x - 9 * s, y], [x, y - 18 * s], [x + 9 * s, y]]); K.L(wave ? [[x - 12 * s, y - 34 * s], [x, y - 32 * s], [x + 10 * s, y - 52 * s]] : [[x - 11 * s, y - 24 * s], [x, y - 34 * s], [x + 11 * s, y - 24 * s]]); };
  const crowd = (x0, x1, g) => along(g, x0, x1, 26, (x, y) => person(x, y + 2, 0.8 + rnd(0, 0.3), rnd() < 0.4));
  const valley = (a, b, depth, g = null) => { // ground under a jump: down from the lip, a floor, up to the landing
    const floor = Math.max(a[1], b[1]) + depth;
    K.L([[a[0], a[1]], [a[0] + 30, a[1] + 40], [a[0] + 80, floor - 40], [a[0] + 160, floor], [b[0] - 160, floor], [b[0] - 60, floor - 30], [b[0] - 10, b[1] + 30], [b[0], b[1]]]);
    return floor;
  };
  const strata = (g, x0, x1, depths = [70, 170]) => { for (const d of depths) for (let x = x0; x < x1; x += 140) { const y0 = g(x), y1 = g(x + 70); if (y0 !== null && y1 !== null) K.line(x, y0 + d + rnd(-8, 8), x + 70, y1 + d + rnd(-8, 8)); } };

  mark('BACKGROUND PEAKS (only drawn w');
  // ================= BACKGROUND PEAKS (only drawn where they stand above the ground) =================
  const gI = (x) => { const y = gA(x); if (y !== null) return y; let l = null, r = null; for (let d = 50; d < 4000 && (l === null || r === null); d += 50) { if (l === null) l = gA(x - d) !== null ? [x - d, gA(x - d)] : null; if (r === null) r = gA(x + d) !== null ? [x + d, gA(x + d)] : null; } if (l && r) return l[1] + (r[1] - l[1]) * (x - l[0]) / (r[0] - l[0]); return (l || r || [0, 2000])[1]; };
  const range = (x0, x1, lift, amp, snow) => { // a ridge line behind the course, cut off where it would dip below the ground
    let pts = [];
    const ridge = (x) => gI(x) - lift - amp * (0.55 + 0.45 * Math.sin(x / 900 + lift) * Math.cos(x / 1500)) - 60 * Math.sin(x / 260);
    for (let x = x0; x <= x1; x += 70) { const y = ridge(x); if (y < gI(x) - 150) pts.push([x, y]); else { K.L(pts); pts = []; } }
    K.L(pts);
    if (snow) for (let x = x0 + 200; x < x1; x += 50) { const y = ridge(x); if (ridge(x - 50) > y && ridge(x + 50) > y && y < gI(x) - 500) K.L([[x - 70, y + 60], [x - 30, y + 40], [x, y + 70], [x + 35, y + 38], [x + 70, y + 60]]); }
  };
  range(3400, 11400, 450, 700, true);
  range(-600, 2600, 650, 500, true);
  mark('1 SUMMIT: observatory, start a');
  // ================= 1 SUMMIT: observatory, start arch =================
  { const y = 50, bx = -235, bw = 220, bh = 110;
    K.L([[bx, y], [bx, y - bh], [bx + bw, y - bh], [bx + bw, y]]);
    K.rect(bx + 90, y - 50, 40, 50);
    K.windows(bx, y - bh + 10, bw, 40, 3, 1);
    const cx = bx + bw / 2, cy = y - bh, R = 100;
    K.arc(cx, cy, R, 180, 360, 14);
    K.line(cx - R - 8, cy, cx + R + 8, cy);
    K.L([[cx - 14, cy - R + 2], [cx - 14, cy - 40]]); K.L([[cx + 14, cy - R + 2], [cx + 14, cy - 40]]);
    K.L([[cx - 8, cy - 60], [cx + 70, cy - 150], [cx + 86, cy - 136], [cx + 8, cy - 46]]); // telescope
    K.line(bx + 10, cy, bx + 10, cy - 200); K.circle(bx + 10, cy - 208, 8, 8); K.L([[bx - 20, cy - 150], [bx + 10, cy - 180], [bx + 40, cy - 150]]);
    K.text('OBSERVATORY', bx + 14, y - bh + 26, 11);
    // start / finish arch
    const ax0 = 150, ax1 = 410, top = y - 170;
    K.line(ax0, y, ax0, top); K.line(ax1, y, ax1, top); K.line(ax0 - 8, y, ax0 - 8, top); K.line(ax1 + 8, y, ax1 + 8, top);
    K.rect(ax0 - 20, top - 46, ax1 - ax0 + 40, 46);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) if ((i + j) % 2 === 0) { K.rect(ax0 - 14 + i * 9, top - 40 + j * 17, 9, 17); K.rect(ax1 - 22 + i * 9, top - 40 + j * 17, 9, 17); }
    K.text('START', (ax0 + ax1) / 2 - textWidth('START', 22) / 2, top - 12, 22);
    K.flag(-300, y, 90); K.flag(470, y + 2, 80, -1);
    K.text('SUMMIT TO SKY', -620, -420, 40); K.text('AN INK RIDER FREERIDE MAP', -540, -380, 14);
    K.text('HOLD ^ AND HANG ON', -560, -340, 14);
    for (let i = 0; i < 9; i++) K.star(-700 + i * 160 + rnd(-40, 40), -520 - rnd(0, 120), 5);
  }

  mark('2 SKI RUN');
  // ================= 2 SKI RUN =================
  along(gA, 520, 2600, 180, (x, y) => { if (rnd() < 0.75) K.snowPine(x + rnd(-30, 30), y + 4, 70 + rnd(0, 90)); });
  { // ski lift: towers above the slope, a cable, chairs
    const towers = [600, 1150, 1700, 2250].map((x) => [x, gA(x) - 280]);
    for (const [x, t] of towers) { K.line(x - 6, t + 280, x, t); K.line(x + 6, t + 280, x, t); K.line(x - 30, t, x + 30, t); }
    for (let i = 1; i < towers.length; i++) {
      const [a, b] = [towers[i - 1], towers[i]];
      K.L(Array.from({ length: 9 }, (_, j) => { const t = j / 8; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + 30 * Math.sin(t * Math.PI)]; }));
      for (const t of [0.3, 0.7]) { const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t + 30 * Math.sin(t * Math.PI); K.line(x, y, x, y + 50); K.L([[x - 18, y + 50], [x - 18, y + 70], [x + 14, y + 70], [x + 14, y + 52]]); }
    }
    // chalet
    const hx = 690, hy = gA(hx + 150);
    K.house(hx, hy + 4, 150, 90); K.chimney(hx + 100, hy + 4 - 90 - 40, 30);
    along(gA, 700, 2500, 260, (x, y) => K.flag(x, y, 50, rnd() < 0.5 ? 1 : -1));
  }
  { // ski jump: scaffold under the kicker, a valley, the judges' tower, a crowd at the landing
    const k = I.kicker, L = I.skiLand.start;
    const floor = valley(k, L, 420);
    for (let x = k[0] - 380; x <= k[0]; x += 95) { const y = gA(x); if (y !== null) K.line(x, y, x, floor); }
    K.L([[k[0] - 380, floor], [k[0], floor]]);
    along((x) => floor, k[0] + 200, L[0] - 200, 120, (x, y) => K.snowPine(x, y, 90 + rnd(0, 120)));
    const jx = k[0] - 520, jy = gA(jx);
    K.line(jx, jy, jx, jy - 260); K.line(jx + 60, jy, jx + 60, jy - 260); K.rect(jx - 20, jy - 330, 100, 70); K.windows(jx - 20, jy - 330, 100, 70, 3, 1, 18, 22); K.L([[jx - 30, jy - 330], [jx + 30, jy - 370], [jx + 90, jy - 330]]);
    K.text('SKI JUMP', jx - 8, jy - 340, 12);
    crowd(I.skiLand.land[0] + 250, I.skiLand.land[0] + 700, gA);
    K.sign(I.skiLand.land[0] + 800, gA(I.skiLand.land[0] + 800), 'NICE AIR!', 13, 70);
  }

  mark('3 FOREST');
  // ================= 3 FOREST =================
  along(gA, I.forest0[0] - 700, I.forest1[0] + 200, 120, (x, y) => {
    const r = rnd(); if (r < 0.4) K.pine(x, y + 3, 120 + rnd(0, 160)); else if (r < 0.75) K.tree(x, y + 3, 110 + rnd(0, 120)); else if (r < 0.85) K.bush(x, y + 2, 50 + rnd(0, 40)); else if (r < 0.92) K.mushroom(x, y + 1, 26 + rnd(0, 16)); else K.rock(x, y + 2, 30 + rnd(0, 40));
  });
  along(gA, I.forest0[0], I.forest1[0], 60, (x, y) => K.grass(x, y + 1));
  strata(gA, I.forest0[0], I.forest1[0]);
  { const x = I.forestTop[0] - 600, y = gA(x); // log cabin
    for (let i = 0; i < 6; i++) K.line(x, y - i * 16, x + 170, y - i * 16);
    K.L([[x - 14, y - 96], [x + 85, y - 170], [x + 184, y - 96]]); K.rect(x + 66, y - 60, 36, 60); K.rect(x + 18, y - 70, 30, 26); K.chimney(x + 130, y - 150, 30);
    K.sign(x - 120, y, 'FOREST TRAIL', 12, 60); }
  for (const [k, L] of I.tables) { const f = valley(k, L, 110); for (let x = k[0] + 120; x < L[0] - 120; x += 70) K.line(x, f, x + 30, f - 20); K.rock(k[0] + 140, f, 50); }

  mark('4 CANYON: broken suspension br');
  // ================= 4 CANYON: broken suspension bridge, spring mesa, river, waterfall =================
  { const b0 = I.bridge0, e = I.bridgeEdge, far = I.bridgeFar, river = 2250;
    const deck = b0[1];
    for (let x = b0[0]; x <= e[0]; x += 28) K.line(x, deck + 2, x, deck + 16);
    K.line(b0[0], deck + 16, e[0], deck + 16);
    for (let x = b0[0]; x <= e[0]; x += 70) K.line(x, deck, x, deck - 36);
    K.line(b0[0], deck - 36, e[0], deck - 36);
    // tower and cables, the far cable snapped and hanging
    const tx = b0[0] + 60;
    K.line(tx - 14, deck, tx - 14, deck - 320); K.line(tx + 14, deck, tx + 14, deck - 320); K.line(tx - 22, deck - 320, tx + 22, deck - 320); K.line(tx - 14, deck - 200, tx + 14, deck - 200);
    K.L(Array.from({ length: 12 }, (_, i) => { const t = i / 11, x = tx + (e[0] - tx) * t; return [x, deck - 320 + 290 * Math.sin(t * Math.PI / 2) ** 1.6]; }));
    for (let x = tx + 80; x < e[0]; x += 80) { const t = (x - tx) / (e[0] - tx); K.line(x, deck - 320 + 290 * Math.sin(t * Math.PI / 2) ** 1.6, x, deck - 36); }
    K.L([[e[0], deck], [e[0] + 10, deck + 60], [e[0] - 4, deck + 120], [e[0] + 6, deck + 180]]); // dangling deck
    K.L([[e[0] - 28, deck + 16], [e[0] - 20, deck + 90], [e[0] - 30, deck + 150]]);
    for (let i = 0; i < 4; i++) K.rect(e[0] - 10 + i * 6, deck + 200 + i * 40, 28, 7); // falling planks
    // canyon walls and river
    K.L([[b0[0] - 300, deck], [b0[0] - 40, deck + 10], [b0[0], deck + 4], [b0[0] - 20, deck + 200], [b0[0] + 30, deck + 420], [b0[0] - 10, deck + 620], [b0[0] + 40, river]]);
    K.L([[far[0] - 30, far[1] + 30], [far[0] - 90, far[1] + 220], [far[0] - 40, far[1] + 430], [far[0] - 110, river]]);
    K.waves(b0[0] + 60, far[0] - 120, river, 7, 70);
    // spring mesa under the trampoline
    const [t0, ty, t1] = I.tramp;
    K.L([[t0 + 40, ty + 30], [t0 + 10, ty + 260], [t0 + 60, ty + 500], [t0 - 20, river]]);
    K.L([[t1 - 40, ty + 30], [t1 - 10, ty + 300], [t1 - 70, ty + 520], [t1 + 20, river]]);
    K.L([[t0 + 30, ty + 30], [t1 - 30, ty + 30]]);
    for (let x = t0 + 40; x < t1 - 30; x += 50) K.L([[x, ty + 2], [x + 8, ty + 9], [x - 8, ty + 16], [x + 8, ty + 23], [x, ty + 30]]);
    K.text('BOING!', (t0 + t1) / 2 - 50, ty + 90, 24);
    K.sign(b0[0] - 200, gA(b0[0] - 200), 'BRIDGE OUT!', 13, 70);
  }
  { // waterfall off the cliff, mist, a rainbow
    const c = I.cliff, L = I.cliffLand.start, pool = Math.max(L[1], c[1]) + 1300;
    K.L([[c[0], c[1]], [c[0] + 40, c[1] + 80], [c[0] + 10, c[1] + 400], [c[0] + 70, c[1] + 800], [c[0] + 30, pool]]);
    for (let i = 0; i < 5; i++) { const x0 = c[0] + 60 + i * 30; K.L(Array.from({ length: 16 }, (_, j) => { const t = j / 15; return [x0 + 80 * t * t + 6 * Math.sin(j * 1.7 + i), c[1] + 10 + (pool - c[1] - 10) * t]; })); }
    for (let i = 0; i < 7; i++) K.circle(c[0] + 160 + i * 60 + rnd(-20, 20), pool - 20 - rnd(0, 40), 20 + rnd(0, 20), 9);
    K.waves(c[0] + 100, L[0] + 800, pool + 30, 7, 70);
    K.L([[L[0] - 10, L[1] + 20], [L[0] - 150, L[1] + 300], [L[0] - 60, L[1] + 700], [L[0] - 140, pool]]);
    for (let r = 0; r < 4; r++) K.arc(c[0] + 1100, pool - 100, 700 - r * 26, 200, 340, 40);
    along(gA, c[0] - 900, c[0] - 80, 150, (x, y) => K.tree(x, y + 2, 90 + rnd(0, 90)));
  }

  mark('5 LOOP 1: scaffold');
  // ================= 5 LOOP 1: scaffold =================
  const loopDeco = (g, info, label) => {
    const { r, at } = info, lead = 260, c = at[0] + lead + r, cy = at[1] - r, H = info.H || 170, floor = at[1] + H;
    for (const a of [-60, -30, 0, 30]) { const x = c + r * Math.cos(a * Math.PI / 180), y = cy + r * Math.sin(a * Math.PI / 180); K.line(x + 4, y, x + 4 + (a + 60) * 0.3, floor); }
    K.line(c + r + 10, cy, c + r + 10, floor); K.line(c + r + 50, cy - r * 0.4, c + r + 50, floor);
    for (let y = cy; y < floor; y += 60) K.line(c + r + 10, y, c + r + 50, y + 30);
    K.text(label, c - textWidth(label, 26) / 2, cy - r - 50, 26);
    K.arc(c, cy, r + 26, 200, 340, 24);
  };
  loopDeco(gA, I.loop1, 'LOOP!');

  mark('6 MINE');
  // ================= 6 MINE =================
  { const m0 = I.mine0, sh = I.shaft, W = I.shaftW, top = I.shaftTop[1], base = I.shaftBase, ceil = 230;
    // mountain: from the loop floor up over the mine to the plateau
    K.L([[m0[0] - 200, m0[1]], [m0[0] + 120, m0[1] - 300], [m0[0] + 500, m0[1] - 700], [m0[0] + 900, top - 300], [W - 400, top - 520], [W - 160, top - 160], [W - 160, top]]);
    // tunnel: mouth frame, ceiling, beams, lanterns, rail ties
    const mx = m0[0] + 200, my = gA(mx);
    K.L([[mx, my], [mx, my - ceil], [mx + 30, my - ceil], [mx + 30, my]]); K.L([[mx - 20, my - ceil], [mx + 50, my - ceil - 20]]);
    K.text('MINE', mx - 10, my - ceil - 40, 22);
    const tc = (x) => (gA(x) ?? base) - ceil;
    K.L(Array.from({ length: 30 }, (_, i) => { const x = mx + 30 + (W - 200 - mx - 30) * i / 29; return [x, tc(x)]; }));
    for (let x = mx + 260; x < W - 260; x += 260) { const y = gA(x); K.line(x, y, x, y - ceil); K.line(x + 22, y, x + 22, y - ceil); K.line(x - 20, y - ceil + 14, x + 42, y - ceil + 14); K.line(x + 11, y - ceil + 14, x + 11, y - ceil + 50); K.rect(x + 3, y - ceil + 50, 16, 22); }
    for (let x = m0[0]; x < sh[0]; x += 30) { const y = gA(x); if (y !== null) K.line(x, y + 2, x, y + 10); }
    // mine cart on a siding (drawn behind)
    { const x = mx + 400, y = gA(x) + 0; K.L([[x, y - 14], [x - 10, y - 60], [x + 90, y - 60], [x + 80, y - 14], [x, y - 14]]); K.circle(x + 15, y - 8, 9, 8); K.circle(x + 65, y - 8, 9, 8); for (let i = 0; i < 4; i++) K.circle(x + 12 + i * 20, y - 68, 12, 7); }
    // shaft: far wall, headframe with its wheel at the top
    K.line(W - 160, base - ceil, W - 160, top);
    for (let y = base - 300; y > top + 100; y -= 260) K.line(W - 160, y, W, y - 40);
    const hx = W - 80, hy = top;
    K.line(hx - 120, hy, hx, hy - 300); K.line(hx + 120, hy, hx, hy - 300); K.line(hx - 60, hy - 150, hx + 60, hy - 150);
    K.circle(hx, hy - 300, 46, 16); for (let a = 0; a < 180; a += 45) { const r = a * Math.PI / 180; K.line(hx - 46 * Math.cos(r), hy - 300 - 46 * Math.sin(r), hx + 46 * Math.cos(r), hy - 300 + 46 * Math.sin(r)); }
    K.text('ELEVATOR', W - 340, base - 560, 16);
  }

  mark('7 VILLAGE');
  // ================= 7 VILLAGE =================
  { const v0 = I.village0, street = I.street[1] - 40;
    // a church and houses on the plateau road down into town
    const cx = v0[0] + 150, cy = gA(cx);
    K.L([[cx, cy], [cx, cy - 160], [cx + 200, cy - 160], [cx + 200, cy]]); K.L([[cx - 12, cy - 160], [cx + 100, cy - 240], [cx + 212, cy - 160]]);
    K.L([[cx + 140, cy - 200], [cx + 140, cy - 360], [cx + 190, cy - 360], [cx + 190, cy - 160]]); K.L([[cx + 130, cy - 360], [cx + 165, cy - 450], [cx + 200, cy - 360]]);
    K.line(cx + 165, cy - 450, cx + 165, cy - 490); K.line(cx + 152, cy - 476, cx + 178, cy - 476); K.circle(cx + 165, cy - 320, 16, 10);
    K.L([[cx + 80, cy], [cx + 80, cy - 70], [cx + 100, cy - 90], [cx + 120, cy - 70], [cx + 120, cy]]);
    along(gA, v0[0] + 450, I.roofs[0].x0 - 400, 260, (x, y) => { K.house(x, y + 2, 110 + rnd(0, 60), 90 + rnd(0, 50)); });
    along(gA, v0[0] + 400, I.roofs[0].x0 - 300, 300, (x, y) => K.lamp(x + 120, y + 1));
    // buildings under the rooftops, washing lines across the alleys
    let prev = null;
    for (const r of I.roofs) {
      const h0 = street - r.y0, x0 = r.x0, x1 = r.x1;
      K.L([[x0, r.y0], [x0, street]]); K.L([[x1, r.y], [x1, street]]);
      K.line(x0 + 30, street, x1 - 30, street);
      K.windows(x0 + 20, r.y + 60, x1 - x0 - 40, street - r.y - 140, Math.round((x1 - x0) / 140), Math.max(1, Math.round((street - r.y - 140) / 110)), 22, 30);
      K.rect((x0 + x1) / 2 - 25, street - 70, 50, 70);
      K.line(x1 - 120, r.y, x1 - 120, r.y - 70); K.L([[x1 - 140, r.y - 70], [x1 - 100, r.y - 70]]); K.L([[x1 - 135, r.y - 50], [x1 - 105, r.y - 50]]); // antenna
      if (prev) { const a = [prev.x1, prev.y + 90], b = [x0, r.y0 + 90]; K.L(Array.from({ length: 9 }, (_, i) => { const t = i / 8; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + 40 * Math.sin(t * Math.PI)]; })); for (const t of [0.25, 0.5, 0.75]) { const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t + 40 * Math.sin(t * Math.PI); K.rect(x - 12, y, 24, 30); } }
      prev = r;
    }
    K.text('ROOFTOP RUN', I.roofs[0].x0 + 40, I.roofs[0].y - 160, 26);
    K.line(I.roofs[0].x0 - 700, street, I.roofs.at(-1).x1 + 600, street);
    along(gA, I.roofLand.start[0], I.street[0] + 1200, 280, (x, y) => K.lamp(x, y + 1));
    // the clock tower by the street
    const kx = I.roofLand.land[0] + 300, ky = gA(kx);
    K.L([[kx, ky], [kx, ky - 420], [kx + 120, ky - 420], [kx + 120, ky]]); K.circle(kx + 60, ky - 340, 40, 16); K.line(kx + 60, ky - 340, kx + 60, ky - 368); K.line(kx + 60, ky - 340, kx + 80, ky - 330); K.L([[kx - 10, ky - 420], [kx + 60, ky - 520], [kx + 130, ky - 420]]);
  }

  mark('8 HARBOUR');
  // ================= 8 HARBOUR =================
  loopDeco(gA, I.loop2, 'LOOP 2');
  { const sea = I.pier[2] + 260, k = I.harbourKick, P = I.pier;
    K.waves(k[0] - 200, XT + 2000, sea, 8, 90); K.waves(k[0] + 100, XT + 1800, sea + 70, 5, 70);
    K.L([[k[0], k[1]], [k[0] + 20, sea + 40]]); // quay wall
    for (let x = P[0]; x <= P[1]; x += 120) K.line(x, P[2], x, sea + 60);
    K.line(P[0], P[2] + 30, P[1], P[2] + 30);
    // lighthouse on the quay
    const lx = k[0] - 380, ly = gA(lx);
    K.L([[lx - 50, ly], [lx - 30, ly - 360], [lx + 30, ly - 360], [lx + 50, ly]]);
    for (let i = 1; i < 4; i++) K.line(lx - 50 + i * 5, ly - i * 90, lx + 50 - i * 5, ly - i * 90);
    K.rect(lx - 34, ly - 420, 68, 60); K.L([[lx - 40, ly - 420], [lx, ly - 470], [lx + 40, ly - 420]]);
    K.L([[lx + 34, ly - 400], [lx + 400, ly - 470]]); K.L([[lx + 34, ly - 380], [lx + 400, ly - 330]]);
    K.L([[lx - 34, ly - 400], [lx - 400, ly - 470]]); K.L([[lx - 34, ly - 380], [lx - 400, ly - 330]]);
    // boats
    const boat = (x, y, w) => { K.L([[x - w / 2, y - 30], [x - w / 2 + 30, y + 10], [x + w / 2 - 20, y + 10], [x + w / 2, y - 30], [x - w / 2, y - 30]]); K.line(x, y - 30, x, y - 30 - w * 1.1); K.L([[x, y - 40 - w * 1.05], [x + w * 0.45, y - 40], [x, y - 40]]); K.L([[x - 4, y - 50 - w * 0.9], [x - w * 0.35, y - 45], [x - 4, y - 45]]); };
    boat(k[0] + 120, sea - 4, 140); boat(P[0] + 700, sea - 4, 110); boat(XT + 900, sea - 4, 180);
    // crates and a crane on the pier
    for (let i = 0; i < 3; i++) K.rect(P[0] + 1000 + i * 44, P[2] - 40, 40, 40);
    K.rect(P[0] + 1022, P[2] - 80, 40, 40);
    const cx = P[0] + 300; K.L([[cx, P[2]], [cx, P[2] - 380], [cx + 380, P[2] - 380]]); K.line(cx, P[2] - 300, cx + 80, P[2] - 380); K.line(cx + 340, P[2] - 380, cx + 340, P[2] - 230); K.rect(cx + 320, P[2] - 230, 40, 30);
    for (let i = 0; i < 8; i++) K.bird(k[0] - 400 + i * 260 + rnd(-60, 60), sea - 700 - rnd(0, 400), 12);
    K.text('HARBOUR', k[0] - 600, k[1] - 260, 26);
  }

  mark('9 LAUNCH TOWER and the rocket');
  // ================= 9 LAUNCH TOWER and the rocket =================
  { const tw = I.tower;
    K.truss([tw.x + 40, tw.y0 - 300], [tw.x + 40, tw.y1 + 300], 60, 70);
    for (let y = tw.y0 - 400; y > tw.y1 + 400; y -= 700) K.line(tw.x + 10, y, tw.x + 150, y);
    const nums = ['3', '2', '1', 'GO!']; nums.forEach((n, i) => K.text(n, tw.x + 110, tw.y0 - 500 - i * 900, 60));
    // the rocket beside it
    const rx = tw.x + 420, rb = tw.y0 - 40, rh = 1500, rw = 160;
    K.L([[rx - rw / 2, rb], [rx - rw / 2, rb - rh], [rx, rb - rh - 260], [rx + rw / 2, rb - rh], [rx + rw / 2, rb]]);
    K.L([[rx - rw / 2, rb - 120], [rx - rw / 2 - 90, rb + 20], [rx - rw / 2, rb]]); K.L([[rx + rw / 2, rb - 120], [rx + rw / 2 + 90, rb + 20], [rx + rw / 2, rb]]);
    for (let i = 0; i < 3; i++) K.circle(rx, rb - rh + 120 + i * 180, 34, 14);
    for (let i = 0; i < 5; i++) K.line(rx - rw / 2, rb - 300 - i * 230, rx + rw / 2, rb - 300 - i * 230);
    for (let i = 0; i < 6; i++) K.cloud(rx - 300 + i * 120, rb + 60 - rnd(0, 60), 200);
    K.text('SKY', rx - 30, rb - 700, 30);
    K.text('LAUNCH TOWER', tw.x - 640, tw.y0 - 520, 24);
  }

  mark('10 THE SKY (stars, moon, plane');
  // ================= 10 THE SKY (stars, moon, planets in screen space) =================
  { const x0 = I.drop.x - 600, x1 = XT + 1000;
    const skyY = (x) => { const u = XT - x, v = gS(u); return v === null ? null : YT - v; };
    for (let i = 0; i < 130; i++) {
      const x = rnd(x0, x1), sy = skyY(x); if (sy === null) continue;
      const y = rnd(-1, 1) < 0 ? sy - rnd(250, 1400) : sy + rnd(350, 900);
      if (y > -700) continue;
      if (rnd() < 0.7) K.star(x, y, rnd(3, 7)); else K.circle(x, y, 2, 4);
    }
  }
  // ---- sky road scenery, drawn right way up in the road's own frame (so it hangs upside down) ----
  K.with(toSky, () => {
    // clouds that the road runs through
    along(gS, 600, I.home[0], 700, (u, v) => { if (rnd() < 0.5) K.cloud(u, v + 40 + rnd(0, 60), 220 + rnd(0, 300)); });
    // floating islands: rock cones under each island, dangling roots, a tree on top
    for (const is of I.islands) {
      const a = is.x0, b = is.x1, y = gS((a + b) / 2) ?? is.y, mid = (a + b) / 2, d = (b - a) * 0.55;
      K.L([[a, gS(a) ?? y], [a + (b - a) * 0.2, y + d * 0.35], [mid - 30, y + d * 0.8], [mid, y + d], [mid + 40, y + d * 0.75], [b - (b - a) * 0.15, y + d * 0.3], [b, gS(b) ?? y]]);
      for (let i = 0; i < 4; i++) { const x = a + (b - a) * (0.25 + i * 0.15); K.L([[x, y + d * 0.4], [x + 10, y + d * 0.5 + 40], [x - 6, y + d * 0.5 + 90]]); }
      K.tree(mid + 120, (gS(mid + 120) ?? y) + 2, 130); K.mushroom(mid - 160, (gS(mid - 160) ?? y) + 1, 34);
    }
    const sl = I.islands[0].lip;
    K.L([[sl[0], sl[1]], [sl[0] - 200, sl[1] + 260], [sl[0] - 700, sl[1] + 380]]);
    K.text('UPSIDE-DOWN ISLANDS', I.islands[0].x0, I.islands[0].y - 260, 24);
    // cloud trampoline: a big cloud under the pad
    { const [t0, ty, t1] = I.skyTramp; K.cloud((t0 + t1) / 2, ty + 70, t1 - t0 + 200); K.cloud((t0 + t1) / 2 - 150, ty + 170, 400); for (let x = t0 + 30; x < t1 - 20; x += 60) K.L([[x, ty + 2], [x + 8, ty + 10], [x - 8, ty + 18], [x, ty + 26]]); K.text('CLOUD NINE', t0 + 30, ty + 300, 22); }
    loopDeco(gS, I.loop3, 'UPSIDE DOWN LOOP');
    // moon jump: valley of clouds, the moon in the gap
    { const k = I.moonKick, L = I.moonLand.start, mx = (k[0] + L[0]) / 2; K.circle(mx, k[1] + 380, 170, 26); K.circle(mx - 50, k[1] + 340, 30, 10); K.circle(mx + 60, k[1] + 420, 22, 8); K.circle(mx + 30, k[1] + 320, 14, 7); K.text('OVER THE MOON', mx - 160, k[1] + 640, 22); }
    for (const [k, L] of I.cloudHops) K.cloud((k[0] + L[0]) / 2, Math.max(k[1], L[1]) + 140, Math.abs(L[0] - k[0]) + 100);
    // the sky castle: walls under the roofs, towers, banners
    for (const r of I.castle) {
      const base = r.y + 650;
      K.L([[r.x0, r.y0], [r.x0, base]]); K.L([[r.x1, r.y], [r.x1, base]]); K.line(r.x0, base, r.x1, base);
      for (let x = r.x0; x < r.x1 - 30; x += 60) K.rect(x + 10, r.y + 20, 30, 40); // merlons as windows of the battlement
      K.L([[(r.x0 + r.x1) / 2 - 40, base], [(r.x0 + r.x1) / 2 - 40, base - 120], [(r.x0 + r.x1) / 2, base - 170], [(r.x0 + r.x1) / 2 + 40, base - 120], [(r.x0 + r.x1) / 2 + 40, base]]);
      K.windows(r.x0 + 40, r.y + 120, r.x1 - r.x0 - 80, 300, Math.round((r.x1 - r.x0) / 200), 2, 20, 40);
      K.flag(r.x1 - 60, r.y, 110, -1);
      K.cloud((r.x0 + r.x1) / 2, base + 30, r.x1 - r.x0 + 300);
    }
    K.text('CASTLE IN THE CLOUDS', I.castle[0].x0, I.castle[0].y - 300, 26);
    // the beanstalk: a vine winding up the sticky wall, leaves
    { const b = I.bean, W = b.W;
      for (const ph of [0, Math.PI]) K.L(Array.from({ length: 40 }, (_, i) => { const y = b.base - (b.base - b.top + 120) * i / 39; return [W + 30 + 40 * Math.sin(i * 0.5 + ph), y]; }));
      for (let i = 0; i < 9; i++) { const y = b.base - 100 - i * (b.base - b.top) / 9, s = i % 2 ? 1 : -1, x = W + 30 + 70 * s; K.L([[W + 30, y], [x, y - 30], [x + 40 * s, y - 10], [W + 30, y]]); }
      K.text('BEANSTALK', W - 320, (b.base + b.top) / 2, 26); K.cloud(W + 300, b.top + 60, 700); }
    loopDeco(gS, I.dbl1, 'DOUBLE'); loopDeco(gS, I.dbl2, 'TROUBLE');
    // the comet
    { const k = I.cometKick, L = I.cometLand.start; K.text('RIDE THE COMET', I.jet[0], I.jet[2] - 200, 26); for (let x = I.jet[0]; x < I.jet[1]; x += 90) K.L([[x, I.jet[2] + 20], [x + 30, I.jet[2] + 30], [x, I.jet[2] + 40]]);
      const cx = (k[0] + L[0]) / 2 + 300, cy = k[1] + 420; K.circle(cx, cy, 70, 16); for (let i = -3; i <= 3; i++) K.L([[cx - 60, cy + i * 18], [cx - 600 - rnd(0, 300), cy + i * 40]]); }
    // homeward
    K.text('HOME', I.home[0] - 400, gS(I.home[0] - 400) - 160, 30);
  });
  // ambient sky things in screen space: planets, an airship, the drop tower truss
  { const p1 = [XT - 9000, -2700], p2 = [XT - 26000, -4300];
    K.circle(p1[0], p1[1], 120, 24); K.ellipse(p1[0], p1[1], 230, 50, 24);
    K.circle(p2[0], p2[1], 80, 18); K.ellipse(p2[0], p2[1], 160, 30, 20);
    const ax = XT - 15000, ay = -3900; K.ellipse(ax, ay, 300, 90, 28); K.rect(ax - 60, ay + 100, 120, 40); K.line(ax - 40, ay + 88, ax - 40, ay + 100); K.line(ax + 40, ay + 88, ax + 40, ay + 100);
    K.L([[ax - 280, ay - 20], [ax - 360, ay - 90], [ax - 330, ay], [ax - 360, ay + 90], [ax - 280, ay + 20]]); K.text('INK AIR', ax - 80, ay + 10, 26);
    const d = I.drop; K.truss([d.x - 50, d.y0 + 400], [d.x - 50, d.y1 - 400], 60, 80);
    K.text('DOWN WE GO', d.x - 420, (d.y0 + d.y1) / 2, 26);
  }
  mark('SUMMIT ROAD');
  // ================= SUMMIT ROAD =================
  { const [xe, x0, yb] = I.summitRoad;
    along(gA, x0, -800, 120, (x, y) => K.line(x, y, x, y - 26));
    along(gA, x0, -800, 400, (x, y) => { if (rnd() < 0.7) K.snowPine(x + 40, y + 2, 90 + rnd(0, 80)); });
    K.sign(x0 - 300, yb, 'SUMMIT ^', 14, 70); K.sign(-1800, gA(-1800), 'LAP AGAIN!', 14, 70);
    K.line(xe, yb + 2, x0, yb + 2); for (let x = xe; x < x0; x += 200) K.line(x, yb + 2, x + 100, yb + 2 + 0.01);
    along(gA, xe + 600, x0 - 200, 500, (x, y) => K.rock(x, y + 2, 40 + rnd(0, 40)));
  }
  mark('end'); console.log(counts);
  return out;
}
