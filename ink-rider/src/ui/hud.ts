// Everything multiplayer, top left: a button with how many players are in
// the room, in small text beside its icon. It opens the room panel: public or private, the code
// and a copy button, the players (host, away, their vehicles), the ping, and
// for the host the way back to the main menu. The status panel, top right,
// only shows while not connected.
import { GAME, ORIGIN } from '../config';
import { $ } from '../dom';
import { game } from '../game/ride';
import { go, isMenuScreen, menu } from '../mode/menu';
import { isHost } from '../mode/versus';
import { isOpen, net } from '../net/socket';
import type { VehicleId } from '../physics/vehicles';
import { room } from '../state';
import { copyText } from '../util/clipboard';
import { colorOf } from '../util/color';
import { iconSvg, setIcon } from './icons';
import { toast } from './toast';

let open = false;

/** A player's vehicle: ours, or the one in their last pose. */
export const vehicleOf = (id: string): VehicleId | null => {
  if (id === room.me) return game.vehicle;
  const snaps = room.peers.get(id)?.ghost?.snaps;
  return snaps?.length ? snaps[snaps.length - 1].v : null;
};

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
  const v = vehicleOf(id);
  if (v) li.insertAdjacentHTML('beforeend', iconSvg(v));
  return li;
}

/** The host's way out of the current game, if there is one. */
function menuButton(): void {
  const b = $('mpMenu'), s = menu.screen;
  b.hidden = !isHost() || isMenuScreen(s);
  if (b.dataset.armed !== '1') b.textContent = s === 'versus' ? 'End match' : 'Main menu';
}

/** Bring the count (and the panel, if open) up to date. Cheap enough for every message. */
export function renderHud(): void {
  if (!room.code) return;
  $('mpCount').textContent = String(room.peers.size + 1);
  $('status').hidden = isOpen();
  if (!open) return;
  $('code').textContent = room.code;
  $('vis').textContent = room.isPublic ? 'Public' : 'Private';
  $('players').replaceChildren(playerItem(room.me as string), ...[...room.peers.keys()].map(playerItem));
  $('ping').innerHTML = isOpen() ? `ping <b>${Math.round(net.rtt)}</b> ms` : 'Not connected';
  menuButton();
}

function setOpen(v: boolean): void {
  open = v;
  $('mpPanel').hidden = !v;
  $('mpBtn').setAttribute('aria-expanded', String(v));
  renderHud();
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
  $('mpBtn').onclick = () => setOpen(!open);
  // Clicking anywhere else closes it.
  document.addEventListener('pointerdown', (e) => { if (open && !(e.target as Element).closest('#hud')) setOpen(false); });
  // Leaving a game takes a second click: it is everyone's.
  const b = $('mpMenu');
  b.onclick = () => {
    if (!isHost()) return;
    if (b.dataset.armed !== '1') {
      b.dataset.armed = '1';
      b.textContent = menu.screen === 'versus' ? 'End the match for everyone?' : 'Take everyone to the menu?';
      setTimeout(() => { b.dataset.armed = ''; menuButton(); }, 3000);
      return;
    }
    b.dataset.armed = '';
    setOpen(false);
    go('main-menu:1');
  };
  // The ping changes without a message to redraw on.
  setInterval(() => { if (open) renderHud(); }, 1000);
}
