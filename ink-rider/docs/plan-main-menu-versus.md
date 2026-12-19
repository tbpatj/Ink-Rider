# Plan: main menu, Free draw, Load a map, and Versus

## Goals

1. After joining a room everyone lands on a **main menu**. Only the host can
   click; everyone else sees the same screen, which buttons the host is
   hovering, and follows each click. Screens are named strings sent over the
   socket (`main-menu:1`, `versus:maps`, `load-map`, ...).
2. **Free draw**: today's game, unchanged, on a blank canvas.
3. **Load a map**: the existing map card, run by the host from the menu; when it
   loads, everyone is in Free draw on that map.
4. **Versus** (placeholder name): pick a map (one built-in for now: a start
   platform, a gap, a finish platform with the finish flag) and settings, then
   10 rounds (configurable) of: draw phase with an ink budget and a timer, then
   a race. Points by finishing place. Falling out of bounds = out for the round;
   crashing = respawn. Finished/out players spectate a player of their choice.
5. While the host is in the menus, each player picks a vehicle in a small box,
   top right, with a preview of their rider on it.

Non-goal: changing the physics, the renderer's look, or the existing protocol
messages (they keep working, so a Free draw room behaves exactly as today).

## Keeping today's loop intact: a rules layer

Today, `editor.ts`, `game/ride.ts`, `input/*`, and `ui/*` assume one mode. Rather
than sprinkling `if (versus)` checks, add **`src/mode/rules.ts`**: one object
of permissions that the existing code reads at the few points where it acts.

```ts
export const rules = {
  draw: true,        // draw + line tools (editor.newSeg, canvas input)
  erase: true,
  flags: true,       // flag tool, erasing flags
  trackMenu: true,   // more-menu: map card, clear lines
  ride: true,        // play/pause/restart/checkpoint
  pause: true,       // Space pauses (off while racing)
  switchVehicle: true,
  ink: null as InkBudget | null, // limits draw/erase by length when set
  fall: null as FallRule | null, // custom out-of-bounds (kill line) when set
};
export function setRules(r: Partial<Rules>): void  // resets to free defaults, then applies r
```

Free draw = the defaults, i.e. exactly today's behaviour. The menu and the
versus phases call `setRules(...)` with their own set. Where existing code
checks:

| Place | Check |
|---|---|
| `input/canvasInput.ts` onPointerDown | `rules.draw` / `rules.erase` / `rules.flags` before starting a stroke, erase, or flag |
| `editor.newSeg` | if `rules.ink`, clip the segment to the ink left, spend it; stop the stroke at 0 |
| `editor.eraseAt` | skip map lines (`by === 'map'`) when `rules.ink`; skip segments longer than the ink left; spend; skip flags when `!rules.flags` |
| `input/keyboard.ts` | Space/Enter/R/V/digits only when the matching rule allows |
| `ui/rideUi.ts` | hide play/restart/vehicle when not allowed; banner text from the mode |
| `ui/toolbar.ts` | hide flag button, more-menu items by rule |
| `game/ride.ts` simulate | out-of-bounds via `rules.fall` when set (versus kill line), else today's FAR rule |

Mode-specific reactions to ride events go through a tiny hook object in
`ride.ts` (no new imports from ride into mode code, avoiding cycles):

```ts
export const rideHooks = { finished: null as ((t: number) => void) | null, lost: null as (() => void) | null };
```

`checkFlags` and the fall check call them after their existing work. Free draw
leaves them null.

## Screens and the menu protocol

`src/mode/menu.ts` holds `menu.screen` (a string) and the host's versus options.

Screens:
- `main-menu:1` — Versus (top, big), Free draw, Load a map.
- `versus:maps` — map list (one built-in: "Platforms"), settings (rounds 3/5/10/15,
  ink 400/700/1000/1500 px, draw time 20/30/45/60 s, race limit 1/2/3/4/5 min),
  Back / Start.
- `load-map` — host sees the map card (paste / open file / Load for everyone);
  others see "HOST is choosing a map file". Loading → `freedraw`.
- `freedraw` — today's game. Choosing it from the menu wipes the track (blank canvas).
- `versus` — the match (its own phases below).

New room messages (host → everyone, ignored from anyone else):

```
menu   {m, o?, h?}   m: screen name; o: versus options (whole set); h: id of the button
                     the host's pointer is over (or null), sent throttled, ~10/s max
```

New player messages:

```
pick   {v}           my chosen vehicle (sent on change, on join, and to a newcomer)
```

A newcomer's existing `need` is also answered with the current `menu` (and `vs`
when a match is on), so a late joiner lands on the right screen. When the host
leaves, the next host already has the same `menu` state and carries on.

The host can return everyone to the main menu from the "more" menu in Free draw,
and from the final standings in Versus.

## Vehicle picker (top right)

`ui/picker.ts`: a panel with a small `<canvas>` showing the player's rider on the
chosen vehicle in their colour, the name, and ◀ ▶ buttons. Shown on every menu
screen (not in-game). Changing it sets `game.vehicle`, respawns the parked ride,
and sends `pick`. The players list in the menu shows each player's vehicle icon.

Drawing the preview: `render/vehicles.drawVehicle` draws on the shared `ctx` and
reads `cam.zoom`. Add `withCanvas(ctx2, zoom, fn)` in `dom.ts`/`render` that swaps
the module's live `ctx` binding (`export let ctx` + setter) and `cam.zoom` for the
duration of `fn`. The pose comes from `createRide(v, {x,y,gx:0,gy:G}, true, 0)`.

## Versus

`src/mode/versus.ts` (state + host logic) and `src/ui/versusUi.ts` (HUD,
ink bar, ready button, spectate picker, scoreboard).

### State (every client keeps a copy)

```ts
vs = {
  on, round, rounds, opts,
  phase: 'draw' | 'countdown' | 'race' | 'results' | 'final',
  deadline,            // performance.now() ms when the phase times out
  scores: Map<id, number>,
  players: Set<id>,    // in this round (late joiners wait for the next)
  done: Map<id, {place, t} | 'out'>,   // this round's results, from finish/out msgs
  ready: Set<id>,      // drew all ink or pressed Ready (draw phase)
  follow: id | null,   // who we spectate
}
```

### Messages

```
vs     {ph, r, n, left, sc, pl, o}   host → all: phase, round, rounds, ms left in the
                                     phase, scores {id: pts}, players in the round, options.
                                     Sent on every phase change and to newcomers.
ready  {}                            player → all: out of ink or pressed Ready
finish {t, v}                        (existing) in versus also a race result
out    {}                            player → all: fell out of bounds
```

Durations (`left`), not timestamps, so clocks need not agree.

### Phases (host drives the transitions; everyone mirrors)

1. **draw** (each round): the host wipes player lines and reloads the map's lines and
   flags (map lines have `by: 'map'`, so nobody can erase them in versus). Everyone's
   ink is refilled. Rules: draw + erase with `ink`, no flags, no riding, no track menu.
   Rides are parked at the start, paused. Ends when the timer runs out or every
   round player is `ready` (sent automatically when ink hits 0, or by the Ready button).
2. **countdown** 3 s: drawing off, "3 2 1".
3. **race**: everyone spawns at the start unpaused at the same moment. Rules: no
   draw, no pause, no vehicle switch; after a crash, Space/Enter/tap respawns at the
   last checkpoint (or start). The ride clock is the race clock (it keeps counting
   through respawns: respawn keeps `t`). Out of bounds = below the map's `killY`
   (or far outside its extent) → send `out`, become spectator. Crossing the finish →
   `finish` with race time, spectator. Ends when every round player is done/out, or
   the race limit (default 4 min) passes.
4. **results** ~6 s: points for the round; scoreboard overlay. Then next round's draw, or
5. **final** after the last round: standings; host gets "Play again" and "Main menu".

Points: finishers ranked by race time: 1st 10, 2nd 9, 3rd 8 … minimum 5; out or not
finished 0. (Slightly more for each place up, finishing always worth something.)

Host-only timer: an interval on the host checks the deadline and the end conditions
and sends the next `vs`. If the host changes mid-match, the new host has the same
state and its interval takes over.

### Ink

Length is the plain Euclidean length (`Math.hypot`). (Squared lengths can't be
summed: two 10 px pieces would cost 200 but one 20 px piece 400, so freehand
would cost less than a straight line. A square root per segment is negligible —
freehand adds one every ~14 px.) Drawing a segment spends its length, clipped to
what is left; erasing a segment spends its length and is refused if it is longer
than what is left. Bar along the bottom with the amount left. Preview of a straight
line is clipped to the ink left.

### Spectating

When done/out: a panel with the players still riding (and "free camera"); click one
(or ←/→) to follow. `loop.ts` uses the followed peer's ghost pose as the camera
target when our own ride is not active in versus. Own vehicle hidden while spectating.

### The built-in map

`src/maps/platforms.ts`: a start platform (flat 240 px with a lip at the left),
a gap of ~500 px, a finish platform to the right, a bit lower, finish flag on it.
`killY` = lowest point + 300. Maps are `{ id, name, segs, flags, killY }`, so more
can be added later.

## File changes

New: `src/mode/rules.ts`, `src/mode/menu.ts`, `src/mode/versus.ts`, `src/maps/index.ts`,
`src/ui/menuUi.ts`, `src/ui/picker.ts`, `src/ui/versusUi.ts`, `src/styles/menu.css`.

Changed: `index.html` (menu overlay, picker, versus HUD/ink/spectate/scoreboard,
protocol comment), `main.ts` (init order), `loop.ts` (spectate camera), `net/room.ts`
(new messages; `welcome` → menu; `need` also answers menu/vs; `pick`), `game/ride.ts`
(hooks, fall rule, respawn keeps time in race), `editor/editor.ts` (rules + ink),
`input/canvasInput.ts`, `input/keyboard.ts`, `ui/rideUi.ts`, `ui/toolbar.ts`
(main menu item), `ui/lobby.ts` (IN_ROOM list), `ui/mapDialog.ts` (load-map flow),
`render/scene.ts` (hide own vehicle when spectating; preview clipped), `dom.ts`
(swappable ctx), `state.ts` (`Peer.vehicle`), README.

## Order of work

1. rules.ts + wiring into editor/input/ride/ui with free defaults → game unchanged (typecheck, try it).
2. Menu screens + `menu` protocol + picker + freedraw/load-map flows.
3. Maps module + versus state machine + messages.
4. Ink, versus HUD, spectating, scoreboard.
5. Two-tab test on the mock server: menu sync, free draw, load map, a versus round.

## Revisions after review

A reviewer subagent (given only the request, this plan and the code) raised these points. All were adopted unless noted.

1. **Map rebuilt locally each round.** No wipe/load from the host. On a `vs` with `ph:'draw'` and a new round, every client runs `clearSegs()`, adds the map's lines (ids `map:N`, `by:'map'`) and applies its flags. The map id is in the options. A late joiner gets the `vs` with `j:1` and skips the rebuild, because the host's `state` brings the lines.
2. **`need` reply order:** `menu`, then `vs`, then `state` and `flags`.
3. **`welcome` only moves us to a screen when it is a new room for us** (not on a resume). The host goes to `main-menu:1`. Others see a "joining…" screen until the host's `menu` arrives.
4. **Away or departed players don't block the round.** "Everyone ready/done" counts only round players who are present and not away. `leave` removes them.
5. **Strokes end when the rules change.** A listener in canvasInput drops `editor.stroke` and `eraseHeld`. `onPointerMove` checks `rules.draw` too.
6. **A pinch-cancelled stroke refunds its ink.** Less than 1 px left counts as empty, so the automatic `ready` fires.
7. **The race clock is the wall clock from the race's "go".** `spawn` sets `ride.t` from it during a race. `finish`/`out`/`ready` carry `r` (the round), so stale messages are ignored.
8. **The gates live inside `togglePlay`/`restart`/`toCheckpoint`/`cycleVehicle`** (reached by keys, banner and touch alike). Banner text comes from a mode hook.
9. **Spectator camera** aims at the followed ghost's wheels and levels the view. Riders who are done are hidden.

Also: choosing Free draw uses the existing `clearAll()` + `resetFlags()`. The `wipe` toast only shows in Free draw. The host gets "End match" in the versus bar. The menu overlay takes the keyboard (only V works there). `hideLobby` defers to the screen layout. In versus, only **your own** lines can be erased (never map lines). One-player matches are allowed.

Simplifications adopted:
- No `pick` message: `spawn()` already sends a pose, and its `v` is the vehicle.
- The picker preview only swaps `ctx` (`export let ctx` + `setCtx`).
- The countdown is folded into `race`, as a 3 s delay before "go".
- `rideHooks` became optional callbacks on `rules`.

Kept, against the review: the host-hover field `h`, because the user asked that everyone sees what the host is choosing. It is throttled.

## Follow-up changes (after first play)

- **Room panel:** one multiplayer button, top left, with a badge counting the players. It opens the room panel: public/private, the code and a copy button, the players and their vehicles, and the ping. For the host it also has Main menu, or End match during versus (two clicks). The status panel only shows while not connected. The menu cards no longer list players.
- **Slimmer versus:** only pan, draw, line, erase and snap. There are no line types (every line is plain track, via `rules.lineTypes`), no flags, no settings and no ride-stats/controls box. The vehicle picker shows in the menus and between rounds; V works while drawing.
- **Lines persist:** the map is built once in round 1, and lines stay from round to round. The Platforms map is much longer (finish ~4400 px out, two islands on the way). The kill line sits 450 px below the lowest line, or at the map's own line if that is lower. The drawing phase frames the start plus everything drawn so far.
- **Race buttons:** End round (host only, during the race) scores the race at once. Give up (riders) counts as out, so a stuck rider doesn't hold the round up.
- **Versus settings behind a cog:** the map-pick card shows the maps, Rounds, a one-line summary of the other settings, Back and Start. Ink, drawing time and race limit live behind a Settings button (with a cog) in the card's top right. It opens a panel with segmented choices, a line on each, and the scoring rules. Opening it is a sub-menu screen, `versus:settings`, so everyone sees the host open it.
- **Points to win:** a new setting (20/30/50/75/100, default 50). The match ends when anyone reaches it after a round, or after the last round, whichever comes first.
- **Scoreboard:** a progress bar per player towards the points to win, in the player's colour. Points from before show solid; this round's slide in lighter. Each row shows the player's place and time, or "fell off" / "didn't finish". The winner's bar is outlined on the final screen.
- **Round flyover:** each new round opens on the finish and pans back over the course to the drawing view (about 3 s, zooming out mid-way). Drawing unlocks when it lands, and the draw timer gets the time back. Panning or zooming by hand skips it. Late joiners skip it.

## Vote to skip (reusable)

**Goal:** on any screen that waits on a timer (first, the versus results), each player can vote to skip by tapping the screen or pressing Enter. When everyone present has voted, the wait ends at once.

**Module:** `src/net/skipVote.ts`. It knows nothing about versus.
- `skip {v: key}`: player → everyone. The key names the wait it is for, e.g. `vs:3:results`. A new round means a new key, so a stale vote can't skip the wrong wait.
- Every client records the votes, so everyone sees the count. Only whoever owns the wait (the host, for versus) acts on them.
- API:
  - `voteSkip(key)` records our vote and sends it.
  - `skipVoters(key)` returns who has voted.
  - `allVoted(key, ids)` says whether everyone in `ids` has voted.
  - `offerSkip(key | null)` says which wait the player can vote on right now. The keyboard (Enter) and the tap handler use it, so neither needs to know about versus.
- Votes for other keys are dropped when a new key is offered, so the map stays small. Away players and those who left are not counted, because callers pass the ids they want (present players only).

**Versus:**
- On the results phase, `offerSkip('vs:<round>:results')`.
- The scoreboard shows "Tap or press Enter to skip · 1/3", with a dot per voter.
- The host's tick goes to the next round when the deadline passes or when everyone present has voted.
- The final screen keeps waiting for the host, so it has no vote.
