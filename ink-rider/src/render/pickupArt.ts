// Flat pictures for the pickups (and the effects they give), each on a
// 32x32 grid. One drawing serves both the track, where it's drawn once onto a
// canvas (artSprite) and stamped from there, and the menus and HUD, as inline
// SVG (artSvg). Shapes are filled, with one darker shade and a light accent
// each; no outlines, so they stay crisp small.
import type { PickupId } from '../track/pickups';

export type ArtId = PickupId;

/** Star points round (cx, cy): `n` points, radii `ro` and `ri`. */
function star(cx: number, cy: number, n: number, ro: number, ri: number, turn = -Math.PI / 2): string {
  let d = '';
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 ? ri : ro, a = turn + (i * Math.PI) / n;
    d += `${i ? 'L' : 'M'}${(cx + Math.cos(a) * r).toFixed(2)} ${(cy + Math.sin(a) * r).toFixed(2)}`;
  }
  return d + 'Z';
}

const ART: Record<ArtId, string> = {
  taco: `<g transform="rotate(-10 16 16)">
    <path fill="#16a34a" d="M3.5 17C3 12.5 6 10.5 8 12.5C8.5 9 12 8.5 13.5 11C14.5 8 18.5 8 19.5 11C21 8.5 24.5 9 25 12.5C27 10.5 30 12.5 29.5 17Z"/>
    <path fill="#4ade80" d="M6 15.5C6 13.5 7.5 13 8.5 14C9.5 12 12 12 13 13.5C14 11.8 17 11.8 18 13.5C19.5 12 22 12 23 14C24.5 13 26 13.5 26 15.5Z"/>
    <circle fill="#ef4444" cx="11" cy="11.5" r="2.2"/><circle fill="#ef4444" cx="21" cy="11" r="2.2"/>
    <rect fill="#fde047" x="14.6" y="9.2" width="3" height="3" rx="0.6" transform="rotate(20 16 10.7)"/>
    <path fill="#f59e0b" d="M2.5 15.5H29.5A13.5 12 0 0 1 2.5 15.5Z"/>
    <path fill="#fbbf24" d="M5 15.5H27A11 9.5 0 0 1 5 15.5Z"/>
    <circle fill="#d97706" cx="10" cy="19" r="1"/><circle fill="#d97706" cx="15.5" cy="22" r="1"/><circle fill="#d97706" cx="21" cy="18.5" r="1"/><circle fill="#d97706" cx="18.5" cy="23.5" r="0.8"/><circle fill="#d97706" cx="12.5" cy="17.5" r="0.8"/>
  </g>`,
  coin: `<circle fill="#a16207" cx="16" cy="17.5" r="13"/>
    <circle fill="#eab308" cx="16" cy="16" r="13"/>
    <circle fill="#fde047" cx="16" cy="16" r="9.5"/>
    <path fill="#ca8a04" d="${star(16, 16.4, 5, 6, 2.5)}"/>
    <path fill="none" stroke="#fef9c3" stroke-width="1.8" stroke-linecap="round" d="M8.5 11.5A9 9 0 0 1 12 8"/>`,
  zerog: `<g transform="rotate(-22 16 16)">
    <path fill="none" stroke="#f59e0b" stroke-width="2.6" d="M2.5 16A13.5 4.5 0 0 1 29.5 16"/>
    <circle fill="#a78bfa" cx="16" cy="16" r="9"/>
    <path fill="#7c3aed" d="M7.2 14.2C11 12.8 21 12.8 24.8 14.2A9 9 0 0 1 23.4 20.8C20 19.8 12 19.8 8.6 20.8A9 9 0 0 1 7.2 14.2Z"/>
    <path fill="#7c3aed" d="M21.5 23.1C18 22.4 14 22.4 10.5 23.1A9 9 0 0 0 21.5 23.1Z"/>
    <path fill="none" stroke="#fbbf24" stroke-width="2.6" d="M2.5 16A13.5 4.5 0 0 0 29.5 16"/>
  </g>`,
  reverse: `<g fill="none" stroke-width="3.6" stroke-linecap="round">
      <path stroke="#db2777" d="M7 13.5A9.4 9.4 0 0 1 24.2 11.2"/><path stroke="#9d174d" d="M25 18.5A9.4 9.4 0 0 1 7.8 20.8"/>
    </g>
    <path fill="#db2777" d="M28.4 8.2L26.9 16.6L19.8 12.6Z"/><path fill="#9d174d" d="M3.6 23.8L5.1 15.4L12.2 19.4Z"/>`,
  bomb: `<g transform="translate(1 -1)"><circle fill="#6b7280" cx="14" cy="19" r="10"/>
    <circle fill="#1f2937" cx="15" cy="20" r="9"/>
    <ellipse fill="#9ca3af" cx="10.2" cy="15" rx="2.6" ry="1.8" transform="rotate(-40 10.2 15)"/>
    <rect fill="#6b7280" x="18.5" y="8.5" width="6" height="4.6" rx="1" transform="rotate(45 21.5 10.8)"/>
    <path fill="none" stroke="#a16207" stroke-width="1.8" stroke-linecap="round" d="M23 8.5C24 6.5 25.5 6 26.5 6.3"/>
    <path fill="#f97316" d="${star(27, 5.5, 4, 4, 1.4, 0)}"/>
    <circle fill="#fde047" cx="27" cy="5.5" r="1.3"/></g>`,
  laser: `<g transform="translate(16 15) scale(1.08) translate(-16 -16)"><path fill="#991b1b" d="M9.5 17H15L13.2 26.5A1.4 1.4 0 0 1 11.8 27.6H8.6A1.2 1.2 0 0 1 7.4 26.2Z"/>
    <path fill="#b91c1c" d="M7.5 11L10.5 6.2A1.5 1.5 0 0 1 11.8 5.5H15.5L14.5 11Z"/>
    <rect fill="#ef4444" x="3.5" y="10" width="19.5" height="8.6" rx="4.3"/>
    <rect fill="#f87171" x="6" y="11.6" width="11" height="2" rx="1"/>
    <rect fill="#fca5a5" x="22" y="11.8" width="5.5" height="5" rx="1"/>
    <rect fill="#991b1b" x="21.4" y="10.6" width="2" height="7.4" rx="0.8"/>
    <rect fill="#991b1b" x="24.6" y="10.9" width="1.8" height="6.8" rx="0.8"/>
    <circle fill="#fde047" cx="28.6" cy="14.3" r="1.9"/>
    <path fill="#991b1b" d="M15 18.6H17.2L16.6 21.8H15.2Z"/></g>`,
  zgblast: `<g fill="none" stroke-width="2.3" stroke-linecap="round" transform="translate(16 17.5) scale(1.22) translate(-18.5 -16)">
      <path stroke="#6d28d9" d="M18.5 16A2.5 2.5 0 0 1 13.5 16A5 5 0 0 1 23.5 16A7.5 7.5 0 0 1 8.5 16"/>
      <path stroke="#a78bfa" d="M8.5 16A10 10 0 0 1 28.5 16"/>
    </g>`,
  freeze: `<g fill="none" stroke="#0ea5e9" stroke-width="2.4" stroke-linecap="round">
      ${[0, 60, 120, 180, 240, 300].map((a) => `<path transform="rotate(${a} 16 16)" d="M16 16V3.5M16 8L12.6 5M16 8L19.4 5"/>`).join('')}
    </g>
    <path fill="#bae6fd" d="${star(16, 16, 6, 3.4, 3.4, Math.PI / 6)}"/>
    <circle fill="#0369a1" cx="16" cy="16" r="1.3"/>`,
  boost: `<g transform="rotate(45 16 16)">
    <path fill="#f97316" d="M12.5 22L16 31L19.5 22Z"/>
    <path fill="#fde047" d="M14.2 22L16 27L17.8 22Z"/>
    <path fill="#9f1239" d="M11 14.5L6.5 20.5V24.5L11.2 22Z"/><path fill="#9f1239" d="M21 14.5L25.5 20.5V24.5L20.8 22Z"/>
    <path fill="#e11d48" d="M16 2C20.5 5.5 21.5 11 21.5 17V22.5H10.5V17C10.5 11 11.5 5.5 16 2Z"/>
    <path fill="#9f1239" d="M16 2C18.4 3.9 19.8 6.4 20.6 9H11.4C12.2 6.4 13.6 3.9 16 2Z"/>
    <path fill="#9f1239" d="M14.8 15V22.5H17.2V15Z" opacity="0.35"/>
    <circle fill="#fff" cx="16" cy="13.2" r="3.2"/><circle fill="#7dd3fc" cx="16" cy="13.2" r="2.1"/>
  </g>`,
  superjump: `<g fill="none" stroke="#4ade80" stroke-width="1.8" stroke-linecap="round"><path d="M4.5 12.5H8M3.5 16.5H7M5 20.5H8"/></g>
    <g transform="rotate(-20 16 18) translate(1 -1)">
    <path fill="#b45309" d="M11.5 19C7.6 22.4 5 25.6 3 29C7.8 28.4 11.8 26.2 15.2 22.6Z"/>
    <path fill="#b45309" d="M13 23.5L23.5 26.6C24.6 26.9 24.6 28.5 23.4 28.6L13.2 28.6C11.7 28.6 11 27 12 26Z"/>
    <path fill="#d97706" d="M10.8 20.5C10.8 14 14 9.5 19 9.6C22 9.7 22.6 12.6 21.6 15.6C20.6 18.6 21 21.5 19.5 24.2C17.6 27.2 10.8 26.5 10.8 20.5Z"/>
    <path fill="#fcd34d" d="M18.6 13.5C20 14 20.2 16.5 19.3 19.5C18.6 22 17.4 23.4 16.4 23C15.6 20 16.6 15 18.6 13.5Z"/>
    <path fill="none" stroke="#b45309" stroke-linecap="round" stroke-width="2" d="M20.4 15L22.6 16.6"/>
    <path fill="#d97706" d="M18.5 7.2L17.8 2.5L20.6 6.4Z"/><path fill="#d97706" d="M20.3 6.6L21.4 2L22.6 6.8Z"/>
    <path fill="#d97706" d="M17.6 8.4C18 5.8 21.5 5.2 23.4 6.6C25.4 7.4 27.6 8.4 28 9.6C27.6 11 24.6 11.4 22.6 11.4C19.6 12 17.2 10.8 17.6 8.4Z"/>
    <circle fill="#111827" cx="22.6" cy="8" r="0.9"/><circle fill="#111827" cx="27.6" cy="9.4" r="0.8"/></g>`,
};

export const ART_IDS = Object.keys(ART) as ArtId[];

/** A pickup's picture as inline SVG (the group's attributes guard it from the UI's line-icon styles). */
export const artSvg = (id: ArtId): string =>
  `<svg class="art" viewBox="0 0 32 32" aria-hidden="true"><g fill="none" stroke="none">${ART[id]}</g></svg>`;

/** Pixel size of a sprite: big enough to stay sharp zoomed in. */
export const ART_PX = 128;
const sprites = new Map<ArtId, HTMLCanvasElement | null>();

/** A pickup's picture on a canvas, for the track; null until it has loaded (a moment, the first time). */
export function artSprite(id: ArtId): HTMLCanvasElement | null {
  if (sprites.has(id)) return sprites.get(id) as HTMLCanvasElement | null;
  sprites.set(id, null);
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = c.height = ART_PX;
    (c.getContext('2d') as CanvasRenderingContext2D).drawImage(img, 0, 0, ART_PX, ART_PX);
    sprites.set(id, c);
  };
  img.onerror = () => console.warn(`Pickup picture "${id}" didn't load: its badges on the track stay empty`);
  const svg = artSvg(id).replace('<svg ', `<svg xmlns="http://www.w3.org/2000/svg" width="${ART_PX}" height="${ART_PX}" `);
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  return null;
}
