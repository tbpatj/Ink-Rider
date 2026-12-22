// Inline SVG icons, 24x24, drawn with the current text colour.
import { artSvg } from '../render/pickupArt';
import type { PickupId } from '../track/pickups';

export const ICONS = {
  pan: '<path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>',
  draw: '<path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M14 7l3 3"/>',
  line: '<path d="M6 18L18 6"/><circle class="f" cx="5.5" cy="18.5" r="2"/><circle class="f" cx="18.5" cy="5.5" r="2"/>',
  pointer: '<path d="M5.5 3.5l13 7.2-5.6 1.6-2.4 5.6z"/><path d="M13 12.4l5 5.5"/>',
  replace: '<path d="M4 8h12.5"/><path d="M13.5 4.5L17 8l-3.5 3.5"/><path d="M20 16H7.5"/><path d="M10.5 12.5L7 16l3.5 3.5"/>',
  hazard: '<path d="M3 20h18"/><path class="f" d="M4 20l2.5-6 2.5 6zM10 20l2-7.5 2 7.5zM15 20l2.5-6 2.5 6z"/><path d="M12 3v4"/><circle cx="12" cy="9" r="2"/>',
  erase: '<path d="M8 20h12"/><path d="M4.5 15.5l9-9a2 2 0 0 1 2.8 0l2.2 2.2a2 2 0 0 1 0 2.8L11 19H8z"/><path d="M9.5 10.5l5 5"/>',
  snap: '<path d="M6 4v8a6 6 0 0 0 12 0V4h-4v8a2 2 0 0 1-4 0V4z"/><path d="M6 8h4M14 8h4"/>',
  axis: '<path d="M12 3v18M3 12h18"/><circle class="f" cx="7" cy="7" r="1.2"/><circle class="f" cx="17" cy="7" r="1.2"/><circle class="f" cx="7" cy="17" r="1.2"/><circle class="f" cx="17" cy="17" r="1.2"/>',
  map: '<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
  play: '<path class="f" d="M8 5v14l11-7z"/>',
  pause: '<rect class="f" x="6.5" y="5" width="4" height="14" rx="1"/><rect class="f" x="13.5" y="5" width="4" height="14" rx="1"/>',
  restart: '<path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4h4"/>',
  bike: '<circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="M6 16l4-7h5l3 7M10 9l3 7M8.5 6h3M15 9l-1-3h2"/>',
  scooter: '<circle cx="5.5" cy="18" r="2.5"/><circle cx="18.5" cy="18" r="2.5"/><path d="M8 15.5h8l2.5-11M15.5 4.5h6"/>',
  skateboard: '<path d="M2.5 12.5c1 2 2 2.5 4 2.5h11c2 0 3-.5 4-2.5"/><circle cx="7.5" cy="18.5" r="1.8"/><circle cx="16.5" cy="18.5" r="1.8"/>',
  wheelchair: '<circle cx="9.5" cy="15" r="6"/><circle cx="19.5" cy="19.5" r="1.5"/><path d="M6 3.5L8 11h7l3 6.5h3.5"/><circle class="f" cx="9" cy="3" r="2"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.5-3.8 3.2-6 6.5-6s6 2.2 6.5 6"/><path d="M15.5 4.8a3.3 3.3 0 0 1 0 6.4M17.5 14.4c2.3.7 3.7 2.8 4 5.6"/>',
  ltype: '<path d="M5 19L19 5" style="stroke:var(--lt,#111);stroke-width:4.5"/>',
  truck: '<path d="M2.5 16V7h11v9M13.5 10h4l3 3.5V16M2.5 16h2M9.5 16h5M19.5 16h1"/><circle cx="7" cy="16.5" r="2.2"/><circle cx="17" cy="16.5" r="2.2"/>',
  sled: '<path d="M3 15h14.5a3.5 3.5 0 0 0 0-7"/><path d="M6 15v-3M14 15v-3M4 12h13"/><circle class="f" cx="9" cy="5" r="2"/><path d="M9 7.5l1 4.5h4"/>',
  hoverboard: '<path d="M3 11.5h18"/><path d="M6 11.5l1.5 2.5h9l1.5-2.5"/><path d="M8 17.5h2M14 17.5h2M7 20.5h4M13 20.5h4" style="stroke-width:1.5"/>',
  hoverbike: '<path d="M3 13l3-3h10l5 2-2 3H6z"/><path d="M15 10l1-4h3"/><path d="M5 18.5h4M15 18.5h4" style="stroke-width:1.5"/>',
  runner: '<circle class="f" cx="14.5" cy="4" r="2.2"/><path d="M13 7.5l-2.5 6 4 3-1 5M10.5 13.5l-2 3.5-4.5.5M13 8l-4 .5-2 3M13 8.5l3 3 3.5-.5"/>',
  flag: '<path d="M6 21V4"/><path class="f" d="M6 4h12l-3 4 3 4H6z"/>',
  checkpoint: '<path d="M6 21V4"/><path d="M6 4h12l-3 4 3 4H6z"/>',
  finish: '<path d="M6 21V4"/><path d="M6 4h13v9H6z"/><path class="f" d="M6 4h4.3v3H6zM14.6 4H19v3h-4.4zM10.3 7h4.3v3h-4.3zM6 10h4.3v3H6zM14.6 10H19v3h-4.4z"/>',
  surrender: '<path d="M6 21V4"/><path d="M6 4.5c2.5-1.5 4.5-1 6 0s3.5 1.5 6 0v8c-2.5 1.5-4.5 1-6 0s-3.5-1.5-6 0"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  minimize: '<path d="M6 12h12"/>',
  dots: '<circle class="f" cx="5.5" cy="12" r="1.8"/><circle class="f" cx="12" cy="12" r="1.8"/><circle class="f" cx="18.5" cy="12" r="1.8"/>',
  cog: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/><circle cx="12" cy="12" r="6.5"/>',
  onion: '<circle cx="15" cy="12" r="5" /><circle cx="10" cy="12" r="5" style="opacity:.55"/><circle cx="5.5" cy="12" r="4.5" style="opacity:.3"/>',
  // Objects on the track.
  plat: '<path d="M4 13h16"/><path d="M4 16.5h16" style="opacity:.35"/><path d="M8 8l-3 3 3 3M16 8l3 3-3 3" style="stroke-width:1.5"/>',
  gate: '<path d="M6 21V5M18 21V5"/><path d="M6 9h12M6 14h12"/><circle class="f" cx="6" cy="4" r="1.5"/><circle class="f" cx="18" cy="4" r="1.5"/>',
  pend: '<path d="M8 3h8"/><path d="M12 3l4 11"/><circle class="f" cx="16.5" cy="16.5" r="3.5"/><path d="M12 3l-3 10" style="opacity:.35"/>',
  launch: '<path d="M3 20h10"/><path d="M5 20l2-6h4l2 6"/><path d="M9 14l7-7"/><circle class="f" cx="19" cy="5" r="2"/>',
  swing: '<path d="M6 3h12"/><path d="M8 3l-2 13M16 3l2 13"/><path d="M4 16h16" style="stroke-width:3"/>',
  missile: '<path d="M3 20h8"/><path d="M5 20l2-5h3l2 5"/><path d="M14 10l5-5"/><path class="f" d="M13 11l-1.5 3 3-1.5z"/><path class="f" d="M17 4l3 0 0 3z"/>',
  ferris: '<circle cx="12" cy="11" r="7"/><path d="M12 4v14M5 11h14M7 6l10 10M17 6L7 16" style="opacity:.5"/><path d="M8 21l4-10 4 10"/>',
  slot: '<path d="M12 3a9 9 0 1 0 .01 0" style="opacity:.25"/><path class="f" d="M12 3a9 9 0 0 1 9 9h-4a5 5 0 0 0-5-5zM12 21a9 9 0 0 1-9-9h4a5 5 0 0 0 5 5z"/><circle cx="12" cy="12" r="1.5"/>',
  bubble: '<circle cx="12" cy="12" r="8.5" style="opacity:.6"/><circle class="f" cx="9" cy="10" r="1.3"/><circle class="f" cx="14.5" cy="8.5" r="1"/><circle class="f" cx="13" cy="14.5" r="1.5"/><path d="M6.5 9a6 6 0 0 1 3-3" style="opacity:.6"/>',
  wind: '<path d="M3 8h11a3 3 0 1 0-3-3"/><path d="M3 12h16a3 3 0 1 1-3 3"/><path d="M3 16h7"/>',
  bumper: '<circle cx="12" cy="12" r="7"/><circle class="f" cx="12" cy="12" r="2.5"/><path d="M12 1.5v2M12 20.5v2M1.5 12h2M20.5 12h2" style="opacity:.6"/>',
  belt: '<rect x="2.5" y="9" width="19" height="7" rx="3.5"/><path d="M8 11l2 1.5-2 1.5M12.5 11l2 1.5-2 1.5" style="stroke-width:1.5"/>',
  tele: '<ellipse cx="6" cy="12" rx="3" ry="6"/><ellipse cx="18" cy="12" rx="3" ry="6" style="opacity:.6"/><path d="M9 12h6M13 10l2 2-2 2" style="stroke-width:1.5"/>',
  seesaw: '<path d="M3 16L21 9" style="stroke-width:2.5"/><path class="f" d="M12 13l-3.5 7h7z"/>',
  pad: '<path d="M5 9h14" style="stroke-width:3"/><path d="M12 10l-3 2 6 2-6 2 3 2" style="stroke-width:1.5"/><path d="M6 20h12"/><path d="M12 6V2M9.5 4.5L12 2l2.5 2.5" style="opacity:.6"/>',
  cannon: '<path d="M6 15l11-7.5 2 3L8 18z"/><circle cx="8" cy="18" r="3"/><path d="M19.5 6.5l1.5-1M21 9.5h1.5" style="opacity:.6"/>',
  block: '<rect x="9" y="9.5" width="11" height="11" rx="1"/><path d="M9 9.5l11 11M20 9.5l-11 11" style="opacity:.5"/><path d="M1.5 15h5M4.5 12.5L7 15l-2.5 2.5"/>',
  mine: '<circle class="f" cx="12" cy="14" r="5.5"/><path d="M12 4.5v4M4.5 14H6.5M17.5 14h2M6.7 8.7l1.4 1.4M17.3 8.7l-1.4 1.4"/><path d="M3 21h18"/>',
} as const;

export type IconName = keyof typeof ICONS;

export const iconSvg = (name: IconName): string => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

export function setIcon(el: HTMLElement, name: IconName): void {
  if (el.dataset.icon === name && el.firstChild) return;
  el.dataset.icon = name;
  el.innerHTML = iconSvg(name);
}

const isIcon = (v: string): v is IconName => Object.hasOwn(ICONS, v);

/** An object's picture for menus: its flat picture (pickups) or its icon. */
export function objIconHtml(info: { icon: string; art?: PickupId }): string {
  if (info.art) return artSvg(info.art);
  return iconSvg(isIcon(info.icon) ? info.icon : 'hazard');
}

/** Fill every [data-icon] button from the markup and label it with its title. */
export function initIcons(): void {
  for (const b of document.querySelectorAll<HTMLElement>('[data-icon]')) {
    setIcon(b, b.dataset.icon as IconName);
    b.setAttribute('aria-label', b.title);
  }
}
