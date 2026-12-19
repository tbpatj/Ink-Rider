// The lobby card: your name, then create a room, join by code, or join the
// room from the link.
import { params } from '../config';
import { $ } from '../dom';
import { connect, dropSocket, net } from '../net/socket';
import { room } from '../state';
import { resetFlags } from '../track/flags';
import { clearSegs } from '../track/track';
import { menu } from '../mode/menu';
import { stopRace } from '../mode/race';
import { stopVersus } from '../mode/versus';
import { layout } from './layout';

/** Panels that only show in a room. */
const IN_ROOM = ['hud', 'tools', 'ride', 'rideInfo', 'banner', 'touch', 'typeMenu', 'moreMenu', 'flagMenu', 'objMenu', 'placeBar', 'settingsMenu', 'clearBox',
  'mpPanel', 'menu', 'scores', 'picker', 'vsHud', 'ink', 'countdown', 'spectate', 'mapBox',
  'raceHud', 'raceCard', 'raceCount', 'raceWatch'];

/** Back to the lobby, with an error if there is one. Closes the socket. */
export function showLobby(err?: string): void {
  $('err').textContent = err || '';
  $('lobby').hidden = false;
  for (const id of IN_ROOM) $(id).hidden = true;
  document.body.classList.remove('riding-touch', 'versus', 'race');
  stopVersus();
  stopRace();
  menu.screen = 'join';
  setStatus('Not connected');
  room.code = null; net.wantCode = ''; net.resume = null; net.retries = 0;
  dropSocket();
}

export function hideLobby(): void {
  $('lobby').hidden = true;
  layout();
}

/** The connection panel, top right. Takes HTML. */
export function setStatus(text: string): void {
  $('status').innerHTML = text;
  $('status').hidden = false;
}

/** Connect to a room by code, or create one with ''. */
function begin(code: string): void {
  room.myName = $<HTMLInputElement>('name').value.trim().slice(0, 32) || 'Rider';
  room.isPublic = $<HTMLInputElement>('public').checked;
  clearSegs();
  resetFlags();
  net.wantCode = code || '';
  room.code = null;
  net.retries = 0;
  dropSocket();
  $('err').textContent = '';
  connect();
}

export function initLobby(): void {
  const linkCode = (params.get('room') || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (linkCode) {
    $('joinRow').hidden = false;
    $('createBox').hidden = true;
    $('joinLink').textContent = `Join room ${linkCode}`;
    $('joinLink').onclick = () => begin(linkCode);
  }
  $('create').onclick = () => begin('');
  $('join').onclick = () => {
    const c = $<HTMLInputElement>('joinCode').value.trim().toUpperCase();
    if (c) begin(c); else $('err').textContent = 'Enter a room code.';
  };
  $('name').addEventListener('keydown', (e) => { if (e.key === 'Enter') (linkCode ? $('joinLink') : $('create')).click(); });
  $('joinCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('join').click(); });
  if (window.parent === window) $('name').focus(); // browsers refuse autofocus inside an iframe
}
