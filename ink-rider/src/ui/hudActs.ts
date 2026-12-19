// The versus and race bars' text, and their Give up and End round / race
// buttons. On a phone (see the CSS) the bar stays on one line: the extra
// words drop, and the buttons shrink to the give-up icon for a rider and a
// ⋯ that opens both for the host. On a wide screen they are plain buttons.
import { $ } from '../dom';

const parts = (hudId: string): { hud: HTMLElement; acts: HTMLElement; more: HTMLElement; list: HTMLElement[] } => {
  const hud = $(hudId);
  const acts = hud.querySelector<HTMLElement>('.acts')!;
  return { hud, acts, more: acts.querySelector<HTMLElement>('.actsMore')!, list: [...acts.querySelectorAll<HTMLElement>('.actsList button')] };
};

function setOpen(acts: HTMLElement, more: HTMLElement, open: boolean): void {
  acts.classList.toggle('open', open);
  more.setAttribute('aria-expanded', String(open));
}

/** After the buttons' `hidden` is set: the ⋯ shows for the host when there is something in it. */
export function syncActs(hudId: string, host: boolean): void {
  const { hud, acts, more, list } = parts(hudId);
  const any = list.some((b) => !b.hidden);
  hud.classList.toggle('host', host);
  more.hidden = !(host && any);
  if (!any && acts.classList.contains('open')) setOpen(acts, more, false);
}

export function initActs(hudId: string): void {
  const { acts, more, list } = parts(hudId);
  more.onclick = () => setOpen(acts, more, !acts.classList.contains('open'));
  for (const b of list) b.addEventListener('click', () => setOpen(acts, more, false));
  // A press anywhere else closes the drop-down.
  document.addEventListener('pointerdown', (e) => {
    if (acts.classList.contains('open') && !acts.contains(e.target as Node)) setOpen(acts, more, false);
  }, true);
}

/**
 * The bar's text: `main`, with `before` and `after` that a phone leaves out
 * to keep the bar on one line. Only touches the page when the text changes.
 */
export function setInfo(el: HTMLElement, main: string, before = '', after = ''): void {
  const key = `${before}|${main}|${after}`;
  if (el.dataset.k === key) return;
  el.dataset.k = key;
  const extra = (t: string): HTMLElement => Object.assign(document.createElement('span'), { className: 'extra', textContent: t });
  el.replaceChildren(...(before ? [extra(before)] : []), main, ...(after ? [extra(after)] : []));
}
