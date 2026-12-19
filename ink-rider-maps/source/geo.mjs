// Geometry helpers. A segment is [x1, y1, x2, y2, type].
export const R = (v) => Math.round(v * 10) / 10;
export function poly(pts, type = 'n', out) {
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.5) continue;
    const n = Math.ceil(len / 2000); // the game drops lines over 5000 px
    for (let k = 0; k < n; k++) out.push([R(a[0] + (b[0] - a[0]) * k / n), R(a[1] + (b[1] - a[1]) * k / n), R(a[0] + (b[0] - a[0]) * (k + 1) / n), R(a[1] + (b[1] - a[1]) * (k + 1) / n), type]);
  }
  return pts.at(-1);
}
// Arc points: centre, radius, angles in degrees (screen: 0 right, 90 down), step length.
export function arcPts(cx, cy, r, a0, a1, step = 24) {
  const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) * Math.PI / 180 * r / step));
  return Array.from({ length: n + 1 }, (_, i) => { const a = (a0 + (a1 - a0) * i / n) * Math.PI / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });
}
export function bez(p0, p1, p2, p3, step = 24) {
  const len = Math.hypot(p3[0] - p0[0], p3[1] - p0[1]) + Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) * 0.3 + Math.hypot(p3[0] - p2[0], p3[1] - p2[1]) * 0.3;
  const n = Math.max(2, Math.ceil(len / step));
  return Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t;
    return [u*u*u*p0[0] + 3*u*u*t*p1[0] + 3*u*t*t*p2[0] + t*t*t*p3[0], u*u*u*p0[1] + 3*u*u*t*p1[1] + 3*u*t*t*p2[1] + t*t*t*p3[1]]; });
}
// Smooth connection from p (heading angle a0 deg) to q (heading a1), tangents scaled by k.
export function ease(p, a0, q, a1, k = 0.4, step = 24) {
  const d = Math.hypot(q[0] - p[0], q[1] - p[1]) * k, r0 = a0 * Math.PI / 180, r1 = a1 * Math.PI / 180;
  return bez(p, [p[0] + Math.cos(r0) * d, p[1] + Math.sin(r0) * d], [q[0] - Math.cos(r1) * d, q[1] - Math.sin(r1) * d], q, step);
}
// Function y = f(x) sampled from x0 to x1.
export function fn(x0, x1, f, step = 24) {
  const n = Math.max(1, Math.ceil(Math.abs(x1 - x0) / step));
  return Array.from({ length: n + 1 }, (_, i) => { const x = x0 + (x1 - x0) * i / n; return [x, f(x)]; });
}
