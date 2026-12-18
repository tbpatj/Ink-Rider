// The room panel, top left: public or private with the code and a copy
// button, your name, and the other players under a toggle. Also the status
// panel, top right.
import { GAME, ORIGIN } from '../config';
import { $ } from '../dom';
import { isOpen, net } from '../net/socket';
import { room } from '../state';
import { copyText } from '../util/clipboard';
import { colorOf } from '../util/color';
import { setIcon } from './icons';
import { setStatus } from './lobby';
import { toast } from './toast';

let playersOpen = false;

function playerItem(id: string): HTMLLIElement {
  const p = id === room.me ? { name: room.myName, away: false } : room.peers.get(id)!;
  const li = document.createElement('li');
  if (p.away) li.className = 'away';
  const dot = document.createElement('span');
  dot.className = 'dot';
  dot.style.background = colorOf(id);
  const note = document.createElement('small');
  note.textContent = `${id === room.me ? ' (you)' : ''}${id === room.host ? ' ★' : ''}${p.away ? ' away' : ''}`;
  li.append(dot, p.name || 'Rider', note);
  return li;
}

export function renderHud(): void {
  if (!room.code) return;
  $('code').textContent = room.code;
  $('vis').textContent = room.isPublic ? 'Public' : 'Private';
  $('me').replaceChildren(playerItem(room.me as string));
  const others = [...room.peers.keys()], btn = $('playersBtn');
  btn.hidden = !others.length;
  btn.textContent = `${others.length + 1} players`;
  btn.setAttribute('aria-expanded', String(playersOpen));
  $('players').hidden = !others.length || !playersOpen;
  $('players').replaceChildren(...others.map(playerItem));
  if (isOpen()) setStatus(`<b>${others.length + 1}</b> in room · ping <b>${Math.round(net.rtt)}</b> ms`);
}

const shareLink = (): string => `${ORIGIN}/games/${GAME}?room=${room.code}`;

export function initCopyCode(): void {
  const btn = $('copyCode');
  btn.onclick = async () => {
    const ok = await copyText(shareLink());
    toast(ok ? 'Link copied' : `Copying is blocked here. The link is ${shareLink()}`);
    if (ok) { setIcon(btn, 'check'); setTimeout(() => setIcon(btn, 'copy'), 1200); }
  };
}

export function initPlayersToggle(): void {
  $('playersBtn').onclick = () => { playersOpen = !playersOpen; renderHud(); };
}
