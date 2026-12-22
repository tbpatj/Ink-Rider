// What the rooms server and the other players tell us.
//
// Room messages, inside the server's {t:'msg', d:{k, ...}}:
//   add    {s:[[id,x1,y1,x2,y2,by,type], ...]}  new segments (freehand is batched);
//                                           type is a LINE_TYPES key, left out for 'n'
//   erase  {ids:[...]}                      segments removed
//   clear  {}                               the sender's own segments removed
//   need   {}                               to the host: please send the track
//   state  {s:[...]}                        the track, in chunks
//   load   {s:[...], first}                 a loaded map; first chunk resets
//   cur    {x, y}                           cursor, about 20 a second
//   pose   {v, d, c, z, q:[x,y,...]}        your vehicle, about 20 a second
//   flags  {s:[x,y], c:[[id,x,y],...], f}   every flag: start, checkpoints, finish or null
//   wipe   {}                               from the host: every line removed
//   finish {t, v, r?, n?}                   the sender crossed the finish in t seconds (r: versus round, n: race)
//   menu   {m, o, r, h}                     from the host: the screen, versus and race options, hovered button
//   vs     {ph, r, left, go, sc, rp, pl, o, j}  from the host: the versus match (mode/versus.ts)
//   ready  {r}                              versus: out of ink, or pressed Ready
//   out    {r}                              versus: fell out of bounds this round
//   skip   {v}                              vote to skip the wait named v (net/skipVote.ts)
//   race   {ph, n, left, go, pl, o, cn, dn, cp, j}  from the host: the race (mode/race.ts)
//   rload  {n}                              race: my map is loaded
//   rcp    {n, c}                           race: I've passed c checkpoints
//   took   {e, l:[key, at, ...]}            pickups, mines, trap lines, balls used up (net/claims.ts)
//   obj / objs / oedit                     objects put down, passed on, moved or re-set (track/objects.ts, net/objEdits.ts)
//   blk    {e, l:[id,x,y,a,vx,vy,w,...], t:[ms,...]} / {e, h:[ids]}  loose blocks the sender moved, or put back (game/blocks.ts)
//   fire / hit / bomb / bboom               shots and bombs (game/items.ts)
//   blast  {x, y, r, p?}                    an explosion to show (a missile on me); p: only a puff
import { editor } from '../editor/editor';
import { arrive, becameHost, menu, onMenuMsg, sendMenu } from '../mode/menu';
import { applyRace, onRaceLeave, onRacePlayerMsg, raceOwnsTrack, sendRaceTo } from '../mode/race';
import { applyVs, onVsLeave, onVsPlayerMsg, sendVsTo, versusOwnsTrack, vs } from '../mode/versus';
import { MAP_OWNER } from '../config';
import { onBlastMsg } from '../game/blasts';
import { onBlocksMsg, resendBlocks, sendBlocksTo } from '../game/blocks';
import { onWeaponMsg } from '../game/items';
import { game, spawn } from '../game/ride';
import { VEHICLES, isVehicleId } from '../physics/vehicles';
import { applyFlags, flags, flagsMsg } from '../track/flags';
import { room, nameOf } from '../state';
import { isLineType } from '../track/lineTypes';
import { MAX_MAP_OBJS, mergeObj, objs, parseObj, removeObj, removeObjsBy, type Obj } from '../track/objects';
import { applyParked, onObjEditMsg, resendObjEdits } from './objEdits';

/** A copy of an object from the wire: merged by revision, then any edit that was waiting for it. */
function landObj(o: Obj, capEach: boolean): boolean {
  const added = mergeObj(o, capEach);
  applyParked(o.id);
  return added;
}

/** Objects each player's map load may still add (set when its first chunk arrives). */
const mapLoads = new Map<string, number>();
import { addSeg, clearSegs, removeSeg, retypeSeg, segs } from '../track/track';
import { parseSeg } from '../track/wire';
import { renderHud } from '../ui/hud';
import { hideLobby } from '../ui/lobby';
import { toast } from '../ui/toast';
import { announceRoom } from './embed';
import { clearClaims, onTookMsg, resendClaims, sendClaimsTo, shiftOwnClaims } from './claims';
import { onCursor, onPose } from './remote';
import { onSkipMsg } from './skipVote';
import { gameMsg, net, startPinging } from './socket';
import { sendPose, sendState, sync } from './sync';

interface PeerInfo {
  id: string;
  name: string;
  away?: boolean;
}

/** Server messages (docs/WEBRTC_PLAN.md in the portfolio repo). */
export type ServerMessage =
  | { t: 'welcome'; you: string; host: string; room: string; public: boolean; resume: string; peers: PeerInfo[] }
  | { t: 'join'; peer: PeerInfo }
  | { t: 'leave'; id: string; host: string }
  | { t: 'away' | 'back' | 'host'; id: string }
  | { t: 'msg'; from: string; d?: Record<string, unknown> }
  | { t: 'pong'; n: number; now: number }
  | { t: 'throttled'; dropped?: number };

/** In versus on a built-in or file map, everyone puts the map down themselves: send only what was drawn. */
const drawnOnly = (): ((s: { by: string }) => boolean) | undefined => (versusOwnsTrack() ? (s) => s.by !== MAP_OWNER : undefined);

export function onMessage(m: ServerMessage): void {
  switch (m.t) {
    case 'welcome': {
      const sameRoom = room.code === m.room && room.me === m.you;
      room.me = m.you; room.host = m.host; room.code = m.room; room.isPublic = m.public; net.resume = m.resume;
      net.wantCode = m.room;
      net.retries = 0;
      room.peers.clear();
      for (const p of m.peers) room.peers.set(p.id, { name: p.name, away: !!p.away });
      hideLobby();
      announceRoom();
      startPinging();
      if (!game.ride) spawn(game.vehicle, true);
      // A new room for us: the host opens the menu, others wait to hear where the room is.
      // A resumed seat keeps its screen.
      if (!sameRoom) { clearClaims(); arrive(); } // nothing taken before we came counts here
      if (room.host !== room.me) gameMsg({ k: 'need' }, room.host);
      else if (!sameRoom && m.peers.length) { sendMenu(); if ((segs.size || objs.size) && !raceOwnsTrack()) sendState(undefined, drawnOnly()); gameMsg(flagsMsg()); }
      sendPose();
      toast(m.peers.length ? `Joined room ${m.room}` : `Room ${m.room} is ready. Share the code!`);
      break;
    }
    case 'join': {
      const id = m.peer.id;
      room.peers.set(id, { name: m.peer.name, away: false });
      toast(`${m.peer.name || 'Someone'} joined`);
      setTimeout(() => sendPose(id), 200); // so they see where we are
      break;
    }
    case 'leave':
      toast(`${nameOf(m.id)} left`);
      room.peers.delete(m.id);
      onVsLeave(m.id);
      onRaceLeave(m.id);
      room.host = m.host;
      if (room.host === room.me) becameHost();
      break;
    case 'away': { const p = room.peers.get(m.id); if (p) p.away = true; break; }
    case 'back': { const p = room.peers.get(m.id); if (p) p.away = false; break; }
    case 'host':
      room.host = m.id;
      if (m.id === room.me) { toast('You are the host now'); becameHost(); }
      break;
    case 'msg':
      onGameMessage(m.from, m.d || {});
      break;
    case 'pong': {
      const now = Date.now();
      net.rtt = now - m.n;
      // The offset from the quickest round trip so far: the least room for error.
      if (net.rtt <= net.bestRtt) {
        const offset = m.now - (m.n + now) / 2;
        if (net.bestRtt === Infinity) shiftOwnClaims(offset - net.clockOffset);
        net.bestRtt = net.rtt;
        net.clockOffset = offset;
      }
      break;
    }
    case 'throttled':
      sync.sendMs = Math.min(400, sync.sendMs * 2);
      if (m.dropped) { resendClaims(); resendObjEdits(); resendBlocks(); } // a claim, an edit or a block's resting place may have been one of them
      break;
  }
  renderHud();
}

/** Add every sane segment in a list from the wire. */
function addWireSegs(list: unknown, from: string): void {
  for (const a of (list as unknown[]) || []) {
    const s = parseSeg(a, from);
    if (s) addSeg(s);
  }
}

function onGameMessage(from: string, d: Record<string, unknown>): void {
  switch (d.k) {
    case 'add':
      addWireSegs(d.s, from);
      break;
    case 'erase':
      for (const id of (d.ids as string[]) || []) { removeSeg(id); removeObj(id); }
      break;
    case 'clear':
      for (const [id, s] of segs) if (s.by === from) removeSeg(id);
      removeObjsBy(from);
      break;
    case 'objs':
      // The host passing on the track's objects (to a joiner): each as its author's.
      if (from === room.host && typeof d.by === 'string' && Array.isArray(d.o)) for (const a of d.o.slice(0, 50)) { const o = parseObj(a, d.by); if (o) landObj(o, false); }
      break;
    case 'obj':
      // Objects someone put down: each checked, and only their own.
      if (Array.isArray(d.o)) for (const a of d.o.slice(0, 50)) { const o = parseObj(a, from); if (o) landObj(o, true); }
      break;
    case 'oedit':
      onObjEditMsg(from, d);
      break;
    case 'retype': {
      // Lines someone replaced: same shape and id, a new type. Only lines we have.
      const t = d.t;
      if (!isLineType(t) || !Array.isArray(d.ids)) break;
      // In versus a map line's new type is remembered, for a late joiner (and one still loading the map).
      for (const id of d.ids) if (typeof id === 'string') retypeSeg(id, t, vs.on);
      break;
    }
    case 'need':
      // The screen and match first: a `vs` for a new round rebuilds the track, so it must not land after it.
      // A built-in race map is fetched by each player, never sent (it is megabytes of lines).
      if (room.host === room.me) { sendMenu(from); sendVsTo(from); sendRaceTo(from); if (!raceOwnsTrack()) sendState(from, drawnOnly()); gameMsg(flagsMsg(), from); sendClaimsTo(from); sendBlocksTo(from); }
      break;
    case 'flags':
      applyFlags(d);
      break;
    case 'wipe':
      if (from !== room.host) break;
      clearSegs();
      flags.opts = {};
      editor.pending = [];
      if (menu.screen === 'freedraw') toast(`${nameOf(from)} cleared every line`);
      break;
    case 'skip':
      onSkipMsg(from, d);
      break;
    case 'menu':
      onMenuMsg(from, d);
      break;
    case 'vs':
      if (from === room.host) applyVs(d);
      break;
    case 'race':
      if (from === room.host) applyRace(d);
      break;
    case 'rload':
    case 'rcp':
      onRacePlayerMsg(from, d);
      break;
    case 'ready':
    case 'out':
      if (!onRacePlayerMsg(from, d)) onVsPlayerMsg(from, d);
      break;
    case 'finish':
      if (onRacePlayerMsg(from, d) || onVsPlayerMsg(from, d)) break;
      if (typeof d.t === 'number' && Number.isFinite(d.t)) {
        const on = isVehicleId(d.v) ? ` on the ${VEHICLES[d.v].name.toLowerCase()}` : '';
        toast(`${nameOf(from)} finished in ${d.t.toFixed(1)} s${on}`);
      }
      break;
    case 'state':
      addWireSegs(d.s, from);
      break;
    case 'load':
      if (d.first) { clearSegs(); toast(`${nameOf(from)} loaded a map`); mapLoads.set(from, MAX_MAP_OBJS); }
      addWireSegs(d.s, from);
      // A whole map's objects: its loader's, without the per-player cap, but
      // only as part of a load that started (first) and no more than a map holds.
      if (Array.isArray(d.o)) {
        let left = mapLoads.get(from) ?? 0;
        for (const a of d.o.slice(0, Math.min(50, left))) { const o = parseObj(a, from); if (o && landObj(o, false)) left--; }
        mapLoads.set(from, left);
      }
      break;
    case 'took':
      onTookMsg(from, d);
      break;
    case 'blk':
      onBlocksMsg(from, d);
      break;
    case 'blast':
      onBlastMsg(d);
      break;
    case 'fire':
    case 'hit':
    case 'bomb':
    case 'bboom':
      onWeaponMsg(from, d);
      break;
    case 'cur':
      onCursor(from, d);
      break;
    case 'pose':
      onPose(from, d);
      break;
  }
}
