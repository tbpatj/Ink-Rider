// Draws the race maps' menu thumbnails: node dev/raceThumbs.mjs <map.json>...
// Each map becomes src/maps/thumbs/<name>.png (480×270): its riding lines in
// their line-type colours, scenery faint, and the flags as dots. No
// dependencies: lines are stamped into a 3× buffer, shrunk down for smooth
// edges, and written as a PNG with node:zlib. Dev-only; never part of the build.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const W = 480, H = 270, SS = 3, PAD = 14;
const OUT = join(dirname(fileURLToPath(import.meta.url)), '../src/maps/thumbs');
const COLORS = { n: '#111111', s: '#c4c8cf', b: '#e11d48', k: '#9333ea', g: '#2563eb', o: '#f59e0b', h: '#b45309', t: '#78716c' };
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function render(map) {
  const lines = Object.values(map.chunks).flatMap((c) => Object.values(c || {}));
  // Frame the riding lines and flags (scenery like far clouds can sprawl).
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const take = (x, y) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); };
  for (const l of lines) if ((l.type || 'n') !== 's') { take(l.from.x, l.from.y); take(l.to.x, l.to.y); }
  const f = map.flags || {};
  const flagPts = [f.s && [f.s, '#16a34a'], ...(f.c || []).map((c) => [[c[1], c[2]], '#2563eb']), f.f && [f.f, '#dc2626']].filter(Boolean);
  for (const [[x, y]] of flagPts) take(x, y);
  const BW = W * SS, BH = H * SS;
  const k = Math.min((BW - 2 * PAD * SS) / (x1 - x0), (BH - 2 * PAD * SS) / (y1 - y0));
  const ox = BW / 2 - k * (x0 + x1) / 2, oy = BH / 2 - k * (y0 + y1) / 2;
  const buf = new Float32Array(BW * BH * 3).fill(255);
  const dot = (cx, cy, r, [cr, cg, cb], a) => {
    for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(BH - 1, Math.ceil(cy + r)); y++)
      for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(BW - 1, Math.ceil(cx + r)); x++) {
        if ((x - cx) ** 2 + (y - cy) ** 2 > r * r) continue;
        const i = (y * BW + x) * 3;
        buf[i] += (cr - buf[i]) * a; buf[i + 1] += (cg - buf[i + 1]) * a; buf[i + 2] += (cb - buf[i + 2]) * a;
      }
  };
  const seg = (l, r, col, a) => {
    const ax = ox + k * l.from.x, ay = oy + k * l.from.y, bx = ox + k * l.to.x, by = oy + k * l.to.y;
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (r * 0.7)));
    for (let i = 0; i <= n; i++) dot(ax + (bx - ax) * i / n, ay + (by - ay) * i / n, r, col, a);
  };
  // Scenery first and faint, then the lines you ride, then the flags on top.
  for (const l of lines) if (l.type === 's') seg(l, 0.6 * SS / 2, rgb(COLORS.s), 0.35);
  for (const l of lines) if ((l.type || 'n') !== 's') seg(l, 1.7 * SS / 2, rgb(COLORS[l.type || 'n'] || COLORS.n), 1);
  for (const [[x, y], col] of flagPts) { dot(ox + k * x, oy + k * y, 3.2 * SS, [255, 255, 255], 1); dot(ox + k * x, oy + k * y, 2.4 * SS, rgb(col), 1); }
  // Shrink SS×SS blocks to one pixel.
  const px = Buffer.alloc(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    px[y * (1 + W * 3)] = 0;
    for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) {
      let s = 0;
      for (let dy = 0; dy < SS; dy++) for (let dx = 0; dx < SS; dx++) s += buf[((y * SS + dy) * BW + x * SS + dx) * 3 + c];
      px[y * (1 + W * 3) + 1 + x * 3 + c] = Math.round(s / (SS * SS));
    }
  }
  return png(px);
}

const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = (b) => { let c = -1; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
function png(raw) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

mkdirSync(OUT, { recursive: true });
for (const file of process.argv.slice(2)) {
  const out = join(OUT, basename(file).replace(/\.json$/, '.png'));
  writeFileSync(out, render(JSON.parse(readFileSync(file, 'utf8'))));
  console.log('wrote', out);
}
