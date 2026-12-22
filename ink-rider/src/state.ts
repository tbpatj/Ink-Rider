import type { Animator } from './character/anim/animator';
import type { Look } from './character/anim/look';
import type { VehicleId } from './physics/vehicles';
import type { Vec } from './util/math';

/** A remote cursor: the last few positions received, for gliding between them. */
export interface CursorTrack {
  snaps: { t: number; x: number; y: number }[];
  /** When the last one arrived. */
  t: number;
}

export interface GhostSnap {
  t: number;
  v: VehicleId;
  dir: number;
  crashed: boolean;
  paused: boolean;
  /** Point positions, flat: x0, y0, x1, y1, ... */
  p: number[];
  /** Effects on them (game/effects.ts FX bits). */
  fx: number;
  /** The cannon they're sitting in (object id), if any. */
  cannon?: string;
  /** On foot: what their runner is doing. */
  look?: Look;
}

/** Another player's vehicle as last received. */
export interface Ghost {
  snaps: GhostSnap[];
  /** Wheel angles, worked out from how far each wheel rolled. */
  ang: number[];
  prev?: Vec[];
  /** Their runner's animation, when it last moved on (performance.now()) and where it was. */
  anim?: { a: Animator; t: number; x: number; y: number };
}

export interface Peer {
  name: string;
  away: boolean;
  cursor?: CursorTrack;
  ghost?: Ghost;
}

/** The room we are in, as the server tells it. */
export const room = {
  me: null as string | null,
  host: null as string | null,
  code: null as string | null,
  isPublic: true,
  myName: '',
  peers: new Map<string, Peer>(),
  /** Counter for our own segment ids. */
  seq: 0,
};

export const nameOf = (id: string | null): string =>
  (id === room.me ? room.myName : id === null ? undefined : room.peers.get(id)?.name) || 'Rider';
