// Tap a tool on a touch screen and its name shows under it for a moment:
// there is no hover to show the title. Only for the icon buttons in the
// toolbar and the ride bar (the menus spell their rows out already). A new
// tap replaces the tip at once.
import { $ } from '../dom';

/** How long a tip stays up, in ms (then it fades). */
const SHOW_MS = 1100;

let timer: ReturnType<typeof setTimeout> | undefined;
/** The name read when the finger went down, before the tap changed the button (play turns into pause). */
let pending: { el: HTMLElement; text: string } | null = null;

/**
 * A short name from the button: its data-tip, or its title without the key
 * in brackets and the explanation after the first full stop.
 * "Flags: Checkpoint (5). Erase removes…" -> "Flags: Checkpoint".
 */
export function tipText(el: HTMLElement): string {
  if (el.dataset.tip) return el.dataset.tip;
  const t = el.title || el.getAttribute('aria-label') || '';
  return t.split(/\.\s/)[0].replace(/\s*\([^)]*\)/g, '').replace(/\.$/, '').trim();
}

export function hideTip(): void {
  clearTimeout(timer);
  const tip = $('tapTip');
  tip.classList.remove('show');
  tip.hidden = true;
}

/** Show `text` under `el` (over it if there is no room below). */
export function showTip(el: HTMLElement, text: string): void {
  hideTip();
  if (!text) return;
  const tip = $('tapTip');
  tip.textContent = text;
  tip.hidden = false;
  const b = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight, gap = 8;
  const left = Math.min(Math.max(8, b.left + b.width / 2 - w / 2), innerWidth - w - 8);
  const top = b.bottom + gap + h <= innerHeight - 8 ? b.bottom + gap : b.top - gap - h;
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
  tip.style.setProperty('--ax', `${b.left + b.width / 2 - left}px`);
  tip.classList.toggle('above', top < b.top);
  void tip.offsetWidth; // start the fade-in from hidden
  tip.classList.add('show');
  timer = setTimeout(() => { tip.classList.remove('show'); timer = setTimeout(() => { tip.hidden = true; }, 200); }, SHOW_MS);
}

/** An icon button in the toolbar or the ride bar. */
const toolButton = (t: EventTarget | null): HTMLElement | null =>
  (t as Element | null)?.closest?.<HTMLElement>('#tools button[data-icon], #ride button[data-icon]') ?? null;

export function initTapTips(): void {
  // The bars move when the screen changes (riding on a phone puts the ride bar at the top): the tip would be left behind.
  new MutationObserver(hideTip).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  document.addEventListener('pointerdown', (e) => {
    const el = toolButton(e.target);
    pending = el && e.pointerType !== 'mouse' ? { el, text: tipText(el) } : null;
    hideTip(); // the old tip goes as soon as the next tap starts, wherever it lands
  }, true);
  document.addEventListener('click', (e) => {
    const el = toolButton(e.target);
    if (el && pending?.el === el) showTip(el, pending.text);
    pending = null;
  });
}
