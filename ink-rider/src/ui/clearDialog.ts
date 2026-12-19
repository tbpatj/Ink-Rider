// "Clear lines": everyone can clear their own; the host can also clear
// everyone's. Sandboxed pages can't use confirm(), so it is a card.
import { $ } from '../dom';
import { clearAll, clearMine } from '../editor/editor';
import { room } from '../state';
import { segs } from '../track/track';

const lines = (n: number): string => `${n} line${n === 1 ? '' : 's'}`;

export function openClearDialog(): void {
  let mine = 0;
  for (const s of segs.values()) if (s.by === room.me) mine++;
  const host = room.host === room.me;
  const yours = mine ? `the ${lines(mine)} you drew` : 'your lines (you have not drawn any)';
  $('clearText').textContent = host
    ? `You're the host, so you can clear just ${yours}, or all ${lines(segs.size)} on the track, for everyone.`
    : `Clear ${yours}, for everyone in the room? Only the host can clear everyone's.`;
  $('clearAll').hidden = !host;
  $<HTMLButtonElement>('clearAll').disabled = !segs.size;
  $<HTMLButtonElement>('clearMine').disabled = !mine;
  $('clearBox').hidden = false;
}

const close = (): void => { $('clearBox').hidden = true; };

export function initClearDialog(): void {
  $('clearMine').onclick = () => { clearMine(); close(); };
  $('clearAll').onclick = () => { clearAll(); close(); };
  $('clearCancel').onclick = close;
  $('clearBox').onclick = (e) => { if (e.target === $('clearBox')) close(); };
}
