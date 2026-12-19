// Scenery drawing kit. Everything is drawn in "local" coordinates through a
// transform, so the same shapes work upright on land and upside down in the sky.
import { poly, arcPts } from './geo.mjs';
export const D2R = Math.PI / 180;
// Seeded random, so the map is the same every build.
let seed = 7;
export const rnd = (a = 0, b = 1) => { seed = (seed * 16807) % 2147483647; return a + (b - a) * ((seed - 1) / 2147483646); };
export function kit(out) {
  let tf = (p) => p;
  const K = {};
  K.with = (f, fn) => { const prev = tf; tf = (p) => prev(f(p)); fn(); tf = prev; };
  K.L = (pts, type = 's') => { if (pts.length > 1) poly(pts.map(tf), type, out); };
  K.line = (x1, y1, x2, y2) => K.L([[x1, y1], [x2, y2]]);
  K.rect = (x, y, w, h) => K.L([[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]);
  K.circle = (cx, cy, r, n = Math.max(8, Math.min(28, Math.round(r / 6)))) => K.L(arcPts(cx, cy, r, 0, 360, 2 * Math.PI * r / n));
  K.arc = (cx, cy, r, a0, a1, step = 20) => K.L(arcPts(cx, cy, r, a0, a1, step));
  K.ellipse = (cx, cy, rx, ry, n = 20) => K.L(Array.from({ length: n + 1 }, (_, i) => [cx + rx * Math.cos(i / n * 2 * Math.PI), cy + ry * Math.sin(i / n * 2 * Math.PI)]));
  // --- nature ---
  K.pine = (x, y, h) => {
    const w = h * 0.42;
    K.line(x, y, x, y - h * 0.18);
    for (let i = 0; i < 3; i++) { const b = y - h * (0.15 + i * 0.25), t = b - h * 0.42, ww = w * (1 - i * 0.22);
      K.L([[x - ww, b], [x, t], [x + ww, b], [x - ww, b]]); }
  };
  K.snowPine = (x, y, h) => { K.pine(x, y, h); const t = y - h * 0.92; K.L([[x - h * 0.06, t + h * 0.08], [x, t], [x + h * 0.06, t + h * 0.08]]); };
  K.tree = (x, y, h) => {
    K.L([[x - 4, y], [x - 3, y - h * 0.45], [x + 3, y - h * 0.45], [x + 4, y]]);
    const r = h * 0.32, cy = y - h * 0.68;
    K.L(Array.from({ length: 10 }, (_, i) => { const a = i / 9 * 2 * Math.PI, rr = r * (1 + 0.12 * Math.sin(a * 5)); return [x + rr * Math.cos(a), cy + rr * Math.sin(a) * 0.9]; }));
  };
  K.bush = (x, y, w) => K.L(Array.from({ length: 9 }, (_, i) => { const a = Math.PI + i / 8 * Math.PI; return [x + w / 2 * Math.cos(a), y + w * 0.35 * Math.sin(a) * (1 + 0.15 * Math.sin(a * 6))]; }));
  K.rock = (x, y, w) => K.L([[x - w / 2, y], [x - w * 0.42, y - w * 0.3], [x - w * 0.1, y - w * 0.46], [x + w * 0.3, y - w * 0.36], [x + w / 2, y]]);
  K.grass = (x, y) => K.L([[x - 5, y - 9], [x, y], [x + 4, y - 11]]);
  K.mushroom = (x, y, h) => { K.line(x - 3, y, x - 3, y - h * 0.6); K.line(x + 3, y, x + 3, y - h * 0.6); K.arc(x, y - h * 0.6, h * 0.45, 180, 360, 8); K.line(x - h * 0.45, y - h * 0.6, x + h * 0.45, y - h * 0.6); K.circle(x - h * 0.15, y - h * 0.78, 3, 6); K.circle(x + h * 0.18, y - h * 0.72, 3, 6); };
  K.cloud = (x, y, w) => {
    const n = Math.max(3, Math.min(7, Math.round(w / 110))), r = w / n / 1.6, pts = [[x - w / 2, y]];
    for (let i = 0; i < n; i++) { const cx = x - w / 2 + (i + 0.5) * w / n, rr = r * (1 + 0.5 * Math.sin(i * 2.1 + w)); pts.push(...arcPts(cx, y, rr, 180, 360, Math.max(30, rr * 0.8)).slice(1)); }
    pts.push([x + w / 2, y], [x - w / 2, y]);
    K.L(pts);
  };
  K.bird = (x, y, s = 10) => K.L([[x - s, y - s * 0.4], [x - s * 0.4, y - s * 0.5], [x, y], [x + s * 0.4, y - s * 0.5], [x + s, y - s * 0.4]]);
  K.star = (x, y, s = 6) => { K.line(x - s, y, x + s, y); K.line(x, y - s, x, y + s); };
  K.waves = (x0, x1, y, amp = 6, len = 60) => { for (let x = x0; x < x1 - len; x += len * 2.4) K.L(Array.from({ length: 5 }, (_, i) => [x + i * len / 4, y + amp * Math.sin(i / 4 * 2 * Math.PI)])); };
  // --- buildings ---
  K.windows = (x, y, w, h, cols, rows, ww = 14, wh = 18) => {
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
      const wx = x + (c + 0.5) * w / cols - ww / 2, wy = y + (r + 0.5) * h / rows - wh / 2;
      K.rect(wx, wy, ww, wh);
    }
  };
  K.house = (x, y, w, h, roof = 'gable') => { // x,y: bottom-left on the ground
    K.L([[x, y], [x, y - h], [x + w, y - h], [x + w, y]]);
    if (roof === 'gable') K.L([[x - 12, y - h], [x + w / 2, y - h - w * 0.45], [x + w + 12, y - h]]);
    K.rect(x + w * 0.42, y - 44, w * 0.16 + 4, 44);
    K.windows(x, y - h, w, h - 50, 2, Math.max(1, Math.round((h - 50) / 60)));
  };
  K.chimney = (x, y, h = 40) => { K.L([[x, y], [x, y - h], [x + 20, y - h], [x + 20, y]]); for (let i = 0; i < 3; i++) K.circle(x + 10 + i * 9, y - h - 14 - i * 16, 6 + i * 3, 8); };
  K.lamp = (x, y, h = 90) => { K.line(x, y, x, y - h); K.L([[x, y - h], [x + 18, y - h - 6]]); K.L([[x + 12, y - h - 4], [x + 24, y - h - 4], [x + 21, y - h + 8], [x + 15, y - h + 8], [x + 12, y - h - 4]]); };
  K.fence = (x0, x1, y, h = 26) => { for (let x = x0; x <= x1; x += 30) K.line(x, y, x, y - h); K.line(x0, y - h * 0.4, x1, y - h * 0.4); K.line(x0, y - h * 0.8, x1, y - h * 0.8); };
  K.flag = (x, y, h = 70, dir = 1) => { K.line(x, y, x, y - h); K.L([[x, y - h], [x + 34 * dir, y - h + 10], [x, y - h + 20]]); };
  K.sign = (x, y, text, s = 14, h = 60) => {
    const w = textWidth(text, s) + s * 1.2;
    K.line(x, y, x, y - h); K.rect(x - w / 2, y - h - s * 2.1, w, s * 2.1); K.text(text, x - w / 2 + s * 0.6, y - h - s * 0.55, s);
  };
  // truss between two points: two rails and a zigzag
  K.truss = (a, b, wdt = 30, step = 50) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy), ux = dx / l, uy = dy / l, nx = -uy * wdt / 2, ny = ux * wdt / 2;
    K.line(a[0] + nx, a[1] + ny, b[0] + nx, b[1] + ny); K.line(a[0] - nx, a[1] - ny, b[0] - nx, b[1] - ny);
    const n = Math.max(1, Math.round(l / step)), z = [];
    for (let i = 0; i <= n; i++) { const t = i / n, s = i % 2 ? 1 : -1; z.push([a[0] + dx * t + nx * s, a[1] + dy * t + ny * s]); }
    K.L(z);
  };
  K.text = (str, x, y, s = 14) => { // y is the baseline; s is cap height / 6 * 6
    let cx = x;
    for (const ch of str.toUpperCase()) {
      const g = FONT[ch];
      if (g) for (const stroke of g) K.L(stroke.map(([gx, gy]) => [cx + gx * s / 6, y - (6 - gy) * s / 6]));
      cx += (ch === ' ' ? 4 : 5.2) * s / 6;
    }
  };
  return K;
}
export const textWidth = (str, s) => [...str].reduce((w, ch) => w + (ch === ' ' ? 4 : 5.2) * s / 6, 0) - 1.2 * s / 6;
// A tiny stroke font on a 4 x 6 grid (y down).
const FONT = {
  A: [[[0, 6], [0, 2], [2, 0], [4, 2], [4, 6]], [[0, 3.5], [4, 3.5]]],
  B: [[[0, 6], [0, 0], [3, 0], [4, 1], [4, 2], [3, 3], [0, 3]], [[3, 3], [4, 4], [4, 5], [3, 6], [0, 6]]],
  C: [[[4, 1], [3, 0], [1, 0], [0, 1], [0, 5], [1, 6], [3, 6], [4, 5]]],
  D: [[[0, 0], [0, 6], [2.5, 6], [4, 4.5], [4, 1.5], [2.5, 0], [0, 0]]],
  E: [[[4, 0], [0, 0], [0, 6], [4, 6]], [[0, 3], [3, 3]]],
  F: [[[4, 0], [0, 0], [0, 6]], [[0, 3], [3, 3]]],
  G: [[[4, 1], [3, 0], [1, 0], [0, 1], [0, 5], [1, 6], [3, 6], [4, 5], [4, 3.5], [2, 3.5]]],
  H: [[[0, 0], [0, 6]], [[4, 0], [4, 6]], [[0, 3], [4, 3]]],
  I: [[[1, 0], [3, 0]], [[2, 0], [2, 6]], [[1, 6], [3, 6]]],
  J: [[[4, 0], [4, 5], [3, 6], [1, 6], [0, 5]]],
  K: [[[0, 0], [0, 6]], [[4, 0], [0, 3.5]], [[1.3, 2.7], [4, 6]]],
  L: [[[0, 0], [0, 6], [4, 6]]],
  M: [[[0, 6], [0, 0], [2, 3], [4, 0], [4, 6]]],
  N: [[[0, 6], [0, 0], [4, 6], [4, 0]]],
  O: [[[1, 0], [3, 0], [4, 1], [4, 5], [3, 6], [1, 6], [0, 5], [0, 1], [1, 0]]],
  P: [[[0, 6], [0, 0], [3, 0], [4, 1], [4, 2], [3, 3], [0, 3]]],
  R: [[[0, 6], [0, 0], [3, 0], [4, 1], [4, 2], [3, 3], [0, 3]], [[2, 3], [4, 6]]],
  S: [[[4, 1], [3, 0], [1, 0], [0, 1], [0, 2], [1, 3], [3, 3], [4, 4], [4, 5], [3, 6], [1, 6], [0, 5]]],
  T: [[[0, 0], [4, 0]], [[2, 0], [2, 6]]],
  U: [[[0, 0], [0, 5], [1, 6], [3, 6], [4, 5], [4, 0]]],
  V: [[[0, 0], [2, 6], [4, 0]]],
  W: [[[0, 0], [1, 6], [2, 3], [3, 6], [4, 0]]],
  X: [[[0, 0], [4, 6]], [[4, 0], [0, 6]]],
  Y: [[[0, 0], [2, 3], [4, 0]], [[2, 3], [2, 6]]],
  Z: [[[0, 0], [4, 0], [0, 6], [4, 6]]],
  0: [[[1, 0], [3, 0], [4, 1], [4, 5], [3, 6], [1, 6], [0, 5], [0, 1], [1, 0]], [[4, 1], [0, 5]]],
  1: [[[1, 1], [2, 0], [2, 6]], [[1, 6], [3, 6]]],
  2: [[[0, 1], [1, 0], [3, 0], [4, 1], [4, 2], [0, 6], [4, 6]]],
  3: [[[0, 1], [1, 0], [3, 0], [4, 1], [4, 2], [3, 3], [1.5, 3]], [[3, 3], [4, 4], [4, 5], [3, 6], [1, 6], [0, 5]]],
  4: [[[3, 6], [3, 0], [0, 4], [4, 4]]],
  5: [[[4, 0], [0, 0], [0, 3], [3, 3], [4, 4], [4, 5], [3, 6], [0, 6]]],
  6: [[[3, 0], [1, 0], [0, 1], [0, 5], [1, 6], [3, 6], [4, 5], [4, 4], [3, 3], [0, 3]]],
  7: [[[0, 0], [4, 0], [1.5, 6]]],
  8: [[[1, 0], [3, 0], [4, 1], [4, 2], [3, 3], [1, 3], [0, 4], [0, 5], [1, 6], [3, 6], [4, 5], [4, 4], [3, 3]], [[1, 3], [0, 2], [0, 1], [1, 0]]],
  9: [[[4, 3], [1, 3], [0, 2], [0, 1], [1, 0], [3, 0], [4, 1], [4, 5], [3, 6], [1, 6]]],
  '!': [[[2, 0], [2, 4]], [[2, 5.4], [2, 6]]],
  '&': [[[4, 6], [1, 2], [1, 1], [2, 0], [3, 1], [3, 2], [0, 4.5], [0, 5], [1, 6], [2.5, 6], [4, 4]]],
  '-': [[[1, 3], [3, 3]]],
  "'": [[[2, 0], [1.6, 1.6]]],
  '.': [[[2, 5.6], [2, 6]]],
  '>': [[[0, 0.5], [4, 3], [0, 5.5]]],
  '<': [[[4, 0.5], [0, 3], [4, 5.5]]],
  '^': [[[0, 3], [2, 0], [4, 3]], [[2, 0], [2, 6]]],
};
