import { $ } from '../dom';

let timer: ReturnType<typeof setTimeout> | undefined;

/** A short message at the top of the screen. */
export function toast(text: string): void {
  const t = $('toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(timer);
  timer = setTimeout(() => t.classList.remove('show'), 2200);
}
