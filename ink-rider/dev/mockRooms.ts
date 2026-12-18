// A stand-in for the portfolio site's rooms server, for `pnpm dev` and
// `pnpm preview` only (it is never part of the build). It speaks the same
// protocol (docs/WEBRTC_PLAN.md in the portfolio repo) at /api/rooms/<game>[/<code>]:
// hello/welcome, join, leave, away/back with a resume token, host hand-over,
// msg relay and ping/pong. No limits beyond room size: open two tabs to play
// against yourself.
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { randomBytes } from 'node:crypto';
import type { Plugin } from 'vite';
import { WebSocketServer, type WebSocket } from 'ws';

const MAX_PLAYERS = 5;
const GRACE_MS = 30_000;
const HELLO_MS = 10_000;
const CODE_CHARS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

interface Player {
  id: string;
  name: string;
  resume: string;
  ws: WebSocket | null;
  joined: number;
  graceTimer?: ReturnType<typeof setTimeout>;
}

interface Room {
  code: string;
  game: string;
  isPublic: boolean;
  host: string | null;
  players: Map<string, Player>;
}

const rooms = new Map<string, Room>();

const token = (n: number): string => randomBytes(n).toString('base64url');
const newCode = (): string => {
  let code: string;
  do code = Array.from(randomBytes(5), (b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
  while (rooms.has(code));
  return code;
};

function sendTo(p: Player, m: object): void {
  if (p.ws?.readyState === 1) p.ws.send(JSON.stringify(m));
}
function broadcast(room: Room, m: object, except?: string): void {
  for (const p of room.players.values()) if (p.id !== except) sendTo(p, m);
}

/** Keep the host connected: hand it to the oldest connected player if it is away. */
function checkHost(room: Room): void {
  const host = room.host ? room.players.get(room.host) : undefined;
  if (host?.ws) return;
  const next = [...room.players.values()].filter((p) => p.ws).sort((a, b) => a.joined - b.joined)[0];
  if (next && next.id !== room.host) {
    room.host = next.id;
    broadcast(room, { t: 'host', id: next.id });
  }
}

function removePlayer(room: Room, p: Player): void {
  clearTimeout(p.graceTimer);
  room.players.delete(p.id);
  if (!room.players.size) { rooms.delete(room.code); return; }
  if (room.host === p.id) room.host = null;
  checkHost(room);
  broadcast(room, { t: 'leave', id: p.id, host: room.host });
}

function welcome(room: Room, p: Player): void {
  sendTo(p, {
    t: 'welcome', you: p.id, game: room.game, room: room.code, public: room.isPublic, host: room.host,
    peers: [...room.players.values()].filter((o) => o !== p).map((o) => ({ id: o.id, name: o.name, away: !o.ws })),
    seed: Math.floor(Math.random() * 2 ** 31), ice: [], resume: p.resume, max: MAX_PLAYERS,
  });
}

function onConnection(ws: WebSocket, req: IncomingMessage): void {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const [, , , game = '', wanted] = url.pathname.split('/');
  let room = wanted ? rooms.get(wanted.toUpperCase()) : undefined;
  if (!room) {
    // A code nobody holds opens a fresh room under it, like after a restart.
    const code = wanted ? wanted.toUpperCase() : newCode();
    room = { code, game, isPublic: url.searchParams.get('public') === '1', host: null, players: new Map() };
  }
  const theRoom = room;
  let me: Player | null = null;
  const helloTimer = setTimeout(() => ws.close(4009, 'no_hello'), HELLO_MS);

  ws.on('message', (raw) => {
    let m: { t?: string; name?: string; resume?: string; d?: unknown; to?: string; n?: number };
    try { m = JSON.parse(String(raw)); } catch { ws.close(4000, 'bad_message'); return; }
    if (!me) {
      if (m.t !== 'hello') { ws.close(4000, 'bad_message'); return; }
      clearTimeout(helloTimer);
      const back = m.resume ? [...theRoom.players.values()].find((p) => p.resume === m.resume) : undefined;
      if (back) {
        clearTimeout(back.graceTimer);
        back.ws?.close(4007, 'replaced');
        back.ws = ws;
        me = back;
        welcome(theRoom, me);
        broadcast(theRoom, { t: 'back', id: me.id }, me.id);
        checkHost(theRoom);
        return;
      }
      if (theRoom.players.size >= MAX_PLAYERS) { ws.close(4001, 'full'); return; }
      me = { id: token(6), name: String(m.name ?? '').slice(0, 32), resume: token(18), ws, joined: Date.now() };
      rooms.set(theRoom.code, theRoom);
      theRoom.players.set(me.id, me);
      theRoom.host ??= me.id;
      welcome(theRoom, me);
      broadcast(theRoom, { t: 'join', peer: { id: me.id, name: me.name } }, me.id);
      return;
    }
    switch (m.t) {
      case 'msg': {
        const out = { t: 'msg', from: me.id, d: m.d };
        if (m.to) { const to = theRoom.players.get(m.to); if (to) sendTo(to, out); }
        else broadcast(theRoom, out, me.id);
        break;
      }
      case 'ping':
        sendTo(me, { t: 'pong', n: m.n, now: Date.now() });
        break;
      case 'leave':
        removePlayer(theRoom, me);
        ws.close(1000, 'left');
        break;
    }
  });

  ws.on('close', () => {
    clearTimeout(helloTimer);
    const p = me;
    if (!p || p.ws !== ws || !theRoom.players.has(p.id)) return;
    p.ws = null;
    broadcast(theRoom, { t: 'away', id: p.id });
    checkHost(theRoom);
    p.graceTimer = setTimeout(() => removePlayer(theRoom, p), GRACE_MS);
  });
}

/** Serve the mock rooms server on the dev and preview servers. */
export function mockRooms(): Plugin {
  const wss = new WebSocketServer({ noServer: true });
  wss.on('connection', onConnection);
  const attach = (httpServer: { on(event: 'upgrade', fn: (req: IncomingMessage, socket: Duplex, head: Buffer) => void): unknown } | null): void => {
    httpServer?.on('upgrade', (req, socket, head) => {
      if (!req.url?.startsWith('/api/rooms/')) return; // leave Vite's own sockets alone
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
    });
  };
  return {
    name: 'ink-rider-mock-rooms',
    configureServer(server) { attach(server.httpServer); },
    configurePreviewServer(server) { attach(server.httpServer); },
  };
}
