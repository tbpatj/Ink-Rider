// The WebSocket to the rooms server (/api/rooms/<game>[/<code>]): connect,
// reconnect with backoff, and send. Message handling is in room.ts.
import { GAME } from '../config';
import { room } from '../state';
import { showLobby, setStatus } from '../ui/lobby';
import { toast } from '../ui/toast';
import { onMessage, type ServerMessage } from './room';

/** A message for the other players, inside the server's {t:'msg', d}. */
export interface GameMessage {
  k: string;
  [field: string]: unknown;
}

export const net = {
  ws: null as WebSocket | null,
  /** The token from `welcome`, to get our seat back after a dropped socket. */
  resume: null as string | null,
  retries: 0,
  /** The code we are joining (or rejoining); '' to create a room. */
  wantCode: '',
  /** Server clock − ours, ms, from the quickest ping (net/claims.ts sharedNow). */
  clockOffset: 0,
  rtt: 0,
  bestRtt: Infinity,
  pingTimer: undefined as ReturnType<typeof setInterval> | undefined,
};

const CLOSE_TEXT: Record<number, string> = {
  4000: 'The server could not read a message.',
  4001: 'That room is full.',
  4002: 'This game is not set up for rooms on the server.',
  4003: 'That room code is not valid.',
  4004: 'Too many rooms are open, on the server or from your network. Leave one or try again later.',
  4005: 'Disconnected for sending too much, too fast.',
  4007: 'This seat was opened in another tab.',
  4008: 'The room closed after a while with no activity.',
  4009: 'Took too long to join.',
};

export function connect(): void {
  const code = room.code || net.wantCode;
  const q = code ? '' : `?public=${room.isPublic ? 1 : 0}`;
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  setStatus('Connecting…');
  const ws = (net.ws = new WebSocket(`${proto}//${location.host}/api/rooms/${encodeURIComponent(GAME)}${code ? '/' + code : ''}${q}`));
  ws.onopen = () => send({ t: 'hello', name: room.myName, resume: net.resume });
  ws.onmessage = (e) => {
    try {
      onMessage(JSON.parse(e.data) as ServerMessage);
    } catch (err) {
      console.error(err);
    }
  };
  ws.onclose = onClose;
}

export const isOpen = (): boolean => net.ws?.readyState === WebSocket.OPEN;

export function send(m: object): void {
  if (net.ws && net.ws.readyState === WebSocket.OPEN) net.ws.send(JSON.stringify(m));
}

/** Send to everyone else in the room, or to one player. */
export const gameMsg = (d: GameMessage, to?: string | null): void => send(to ? { t: 'msg', to, d } : { t: 'msg', d });

export function ping(): void {
  send({ t: 'ping', n: Date.now() });
}

/** Ping now and a couple more times (for a quick RTT), then every 10 s. */
export function startPinging(): void {
  clearInterval(net.pingTimer);
  ping(); setTimeout(ping, 300); setTimeout(ping, 700);
  net.pingTimer = setInterval(ping, 10000); // also keeps the room from going idle
}

function onClose(e: CloseEvent): void {
  clearInterval(net.pingTimer);
  if (CLOSE_TEXT[e.code]) { showLobby(CLOSE_TEXT[e.code]); return; }
  if (e.code === 1012) {
    // Server restart: rooms live in memory, so ours is gone. Rejoin the same
    // code as a new player; whoever becomes host re-shares the track.
    net.resume = null;
    toast('Server restarted, rejoining…');
  }
  if (!room.code && !net.wantCode && net.retries >= 2) { showLobby('Could not reach the server.'); return; }
  const delay = Math.min(10000, 500 * 2 ** net.retries++) + Math.random() * 300;
  setStatus(`Reconnecting in ${Math.round(delay / 1000)}s…`);
  setTimeout(connect, delay);
}

/** Close without reconnecting. */
export function dropSocket(): void {
  if (!net.ws) return;
  net.ws.onclose = null;
  net.ws.close();
  net.ws = null;
}
