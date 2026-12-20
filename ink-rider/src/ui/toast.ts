import { $ } from '../dom';
import { artSvg } from '../render/pickupArt';
import type { PickupId } from '../track/pickups';

let timer: ReturnType<typeof setTimeout> | undefined;

/** A short message at the top of the screen, with a pickup's picture before it when given one. */
export function toast(text: string, art?: PickupId): void {
  const t = $('toast');
  t.textContent = text;
  if (art) t.insertAdjacentHTML('afterbegin', artSvg(art));
  t.classList.add('show');
  clearTimeout(timer);
  timer = setTimeout(() => t.classList.remove('show'), 2200);
}
