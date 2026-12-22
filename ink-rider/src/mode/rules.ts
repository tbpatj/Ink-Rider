// What the player may do right now. Free draw is the defaults: today's game,
// everything allowed. The menu screens and the versus phases each set their
// own rules; the editor, the canvas input, the keyboard and the ride read them
// at the points where they act. Nothing here imports game code, so anything
// can import it.
import type { Ride } from '../physics/body';
import type { LineTypeId } from '../track/lineTypes';
import type { Obj, ObjKind } from '../track/objects';

/** A length of line that drawing and erasing both spend. */
export interface InkBudget {
  max: number;
  left: number;
}

export type RideRule =
  /** Ride as today: play, pause, restart, switch vehicle. */
  | 'free'
  /** Racing: no pause, no vehicle switch; after a crash, respawn. */
  | 'race'
  /** No riding (menus, drawing phase): the vehicle stays parked. */
  | 'off';

export type BannerKind = 'crashed' | 'lost' | 'finished';

export interface Rules {
  /** Draw, line and erase tools on the canvas. */
  draw: boolean;
  /** Placing and erasing flags; the map and clear-lines menu. */
  flags: boolean;
  /** Choosing a line type; without it every line is plain track. */
  lineTypes: boolean;
  /** Every line drawn or replaced is this type (a versus line item), whatever was chosen. */
  forceType: LineTypeId | null;
  /** Putting down objects: free draw's object tool. */
  objects: boolean;
  /** The select tool: picking objects and lines to move, re-set, retype or delete them (free draw). Others' edits count only then too. */
  select: boolean;
  /**
   * No new lines and no objects within this distance of the start and the
   * finish (versus drawing); null for no such zone. Erase and replace still work there.
   */
  keepClear: number | null;
  /** The map's scenery lines are off limits: no replacing them, nothing snaps to them (versus). */
  fixedMapScenery: boolean;
  /** The one object to put down now (a versus item), instead of drawing. */
  place: ObjKind | null;
  /** An object was put down (the versus item is used up). */
  onPlace: ((o: Obj) => void) | null;
  ride: RideRule;
  /** Limit drawing and erasing by length; null for no limit. */
  ink: InkBudget | null;
  /** Out of bounds below this y (versus maps); null for the usual "far off the track". */
  killY: number | null;
  /** performance.now() when the race went; respawns take their ride time from it. */
  raceStart: number | null;
  /**
   * Outside a race, performance.now() at which the objects' clock τ is 0
   * (versus drawing: the round's start, the same for everyone, so the objects
   * move as they will from "go"); null for the wall clock.
   */
  clock: number | null;
  /** Instead of the usual finish toast and message. */
  onFinish: ((ride: Ride) => void) | null;
  /** Fell out of bounds (versus: out of the round; race: back to the last checkpoint). */
  onLost: (() => void) | null;
  /**
   * Rode onto the finish line: 'stop' finishes the ride (onFinish), 'go-on'
   * rides on (another lap), 'not-yet' rides on too (not every checkpoint yet).
   * With a hook the line counts once per crossing: it re-arms when the rider
   * has left it (or, after 'not-yet', passes a checkpoint), and a spawn on the
   * line starts it disarmed. Null: every step in reach finishes (free draw, versus).
   */
  onFinishLine: (() => 'stop' | 'go-on' | 'not-yet') | null;
  /** Passed a checkpoint (its id), each time. */
  onCheckpoint: ((id: string) => void) | null;
  /**
   * The checkpoints passed, when the mode keeps them (race: per lap, kept
   * through respawns); null for the ride's own (game.reached). Read to skip
   * passed ones and to draw them filled.
   */
  passed: (() => ReadonlySet<string>) | null;
  /** The ink ran out. */
  onInkOut: (() => void) | null;
  /** The crash/lost/finish banner text, instead of the usual. */
  banner: ((kind: BannerKind) => string) | null;
  /** Coins: hidden (a race), shown but worth nothing (free draw: to place them), or worth points (versus). */
  coins: 'hide' | 'show' | 'collect';
  /** We picked up a coin (its object id): null if it doesn't count, else how to take it back. */
  onCoin: ((id: string) => (() => void) | null) | null;
  /**
   * Seconds until a pickup taken (or a mine gone off) is back, null for
   * never: the mode's say over the map's (flags.opts.respawn). Undefined: the map's.
   */
  respawn: number | null | undefined;
  /**
   * Racing: after a crash, seconds until you are put back by yourself at the
   * last spot where every wheel stood on plain track (versus); null to
   * respawn by hand at the checkpoint or the start.
   */
  crashBack: number | null;
}

const FREE: Rules = {
  draw: true, flags: true, lineTypes: true, forceType: null, objects: true, select: true, keepClear: null, fixedMapScenery: false, place: null, onPlace: null, ride: 'free', ink: null, killY: null, raceStart: null, clock: null,
  onFinish: null, onLost: null, onFinishLine: null, onCheckpoint: null, passed: null, onInkOut: null, banner: null, coins: 'show', onCoin: null, respawn: undefined, crashBack: null,
};

export const rules: Rules = { ...FREE };

const listeners: (() => void)[] = [];

/** Back to the free-draw defaults, then apply `r`. */
export function setRules(r: Partial<Rules>): void {
  Object.assign(rules, FREE, r);
  for (const fn of listeners) fn();
}

/** Called after every setRules, e.g. to end a stroke the new rules forbid. */
export function onRulesChange(fn: () => void): void {
  listeners.push(fn);
}

/** Less than this much ink left counts as none. */
export const INK_EPS = 1;
