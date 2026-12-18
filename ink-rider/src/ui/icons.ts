// Inline SVG icons, 24x24, drawn with the current text colour.

export const ICONS = {
  pan: '<path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>',
  draw: '<path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M14 7l3 3"/>',
  line: '<path d="M6 18L18 6"/><circle class="f" cx="5.5" cy="18.5" r="2"/><circle class="f" cx="18.5" cy="5.5" r="2"/>',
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
  ltype: '<path d="M5 19L19 5" style="stroke:var(--lt,#111);stroke-width:4.5"/>',
  truck: '<path d="M2.5 16V7h11v9M13.5 10h4l3 3.5V16M2.5 16h2M9.5 16h5M19.5 16h1"/><circle cx="7" cy="16.5" r="2.2"/><circle cx="17" cy="16.5" r="2.2"/>',
} as const;

export type IconName = keyof typeof ICONS;

export const iconSvg = (name: IconName): string => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

export function setIcon(el: HTMLElement, name: IconName): void {
  if (el.dataset.icon === name && el.firstChild) return;
  el.dataset.icon = name;
  el.innerHTML = iconSvg(name);
}

/** Fill every [data-icon] button from the markup and label it with its title. */
export function initIcons(): void {
  for (const b of document.querySelectorAll<HTMLElement>('[data-icon]')) {
    setIcon(b, b.dataset.icon as IconName);
    b.setAttribute('aria-label', b.title);
  }
}
