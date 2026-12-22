# Plan: Laps in race mode

## Goal

The race picker gets a **Laps** row, the same segmented control as versus's
Rounds row: 1, 2, 3 or 5 laps, default 1. A lap is every checkpoint, then the
finish line. Whoever completes the last lap first wins. Small loop maps
(finish just behind the start) are where laps shine: riders pass each other
more.

(Revised after two reviews: one for gameplay/multiplayer correctness, one for
structure/UI. What changed is noted inline.)

## What is there now

- `mode/race.ts` keeps `race.passed` (our checkpoint ids) and `race.cps`
  (checkpoints passed, per player) and ranks unfinished riders by it.
  `canFinish()` (a rule) asks for every checkpoint and nags otherwise.
- `game/ride.ts` `checkFlags` passes each checkpoint once per run
  (`game.reached`) and finishes the ride *every physics step* the rider is in
  reach of the finish and `rules.canFinish()` agrees (so the nag is on a 3 s timer).
- Checkpoints are drawn filled from `game.reached` (`render/trackLayer.ts`),
  which a restart clears while the race still counts them: two records.
- `ui/menuUi.ts`: the option row markup is copied three times, `seg()` is
  hard-wired to versus, `segRace()` to `limitS`; `act()` lists keys by hand.
- `sanitizeOpts` / `sanitizeRaceOpts` validate each numeric choice on its own line.

## Refactors first

1. **Declarative option rows.** `optRow(prefix, choices, current, [k, label, note, fmt], cls)`
   renders label + segmented control; versus's `SETTINGS` and Rounds row and
   a new `RACE_ROWS` (laps, limitS) use it. `segRace`/`mins` go. `act()` takes
   `opt:k:v` / `ropt:k:v` for any key of `VS_CHOICES` / `RACE_CHOICES`.
   (Review: lift the whole row, not just the buttons; one renderer, two tables.)
2. **Choice sanitizing by table.** `util/opts.ts`: `oneOf(v, choices, fallback)`
   and `pickChoices(x, CHOICES, DEFAULTS)` that walks the table's keys.
   `sanitizeOpts` and `sanitizeRaceOpts` use it; a new numeric option needs no
   sanitizer edit. `RACE_CHOICES = { limitS, laps } as const satisfies …`.
3. **The mode owns the checkpoint record.** New rule `passed: (() => ReadonlySet<string>) | null`.
   When set, `checkFlags` and `trackLayer` read it instead of `game.reached`.
   Race sets it to `race.passed`. One record: restarts, respawns and laps
   can't disagree. (Review #3.)
4. **The finish line is a crossing, for a mode that asks.** Replace
   `canFinish: () => boolean` with `onFinishLine: (() => 'stop' | 'go-on') | null`.
   No hook: today's behaviour, unchanged (level-triggered, free draw and
   versus untouched). With a hook, `ride.ts` calls it only when the rider
   *enters* reach while armed (`game.finishArmed`); `'go-on'` disarms;
   it re-arms once the rider is more than 1.5× reach away (hysteresis, so a
   bouncing wheel can't spam). A spawn disarms, so a spawn on or near the line
   never counts or nags. `'stop'` = finish as today (calls `onFinish`).
   `ride.ts` knows nothing of laps. (Review #2, and the hook split.)

## Laps

### State (`mode/race.ts`)

- `RaceOpts.laps` (default 1; messages without it read 1).
- `race.cps` → **`race.progress`**: gates passed in the whole race per player;
  a lap is `cpCount + 1` gates (its checkpoints and the line). The wire key
  stays `cp`. With 1 lap this is the old number. Our own lap is derived from
  our progress, never stored apart (review #5); `race.lapAt` is when our lap
  started, for the lap toast.
- **Checkpoint count on the wire** (review #4): `race.cpN` (-1 unknown) is set
  from our map when it's on the track, and the `race` message carries it as
  `cc`; a client without the map adopts the host's. Clamps and checks use it,
  never the local `flags` alone.
- Helpers: `gatesPerLap()`, `totalGates()`, `splitProgress(p) → {lap, cp}`
  (lap clamped to `laps`).
- `onFinishLine()`: checkpoints left this lap → nag, `'go-on'`. Last lap →
  `'stop'`. Else: progress +1, `race.passed.clear()`, `game.saved = null`
  (a crash now goes back to the start, just past the line), send `rcp`,
  toast `Lap 2 of 3 · 1:02.3` (`Final lap` on the last), `'go-on'`.
- Receiving: `rcp` clamped to `totalGates() - 1`, and dropped while no count
  is known. `finish` sets progress to `totalGates()`; with laps it carries
  `l` (the laps the sender rode) and is refused only without it (review #7:
  an old build finishing after one lap). It isn't checked against the gates
  we hold for the sender, so a missed `rcp` never loses a real finish (code
  review: a refusal there was silent to the rider).
- The count: once the map is on our track, `cpN` is our own flags' count
  (our laps are counted against the flags we ride past); before that, or
  without the map, the host's `cc` or a player's `rload` `cc`. With no count
  known, progress text shows nothing rather than guessing.
- After a crossing too soon (`'not-yet'`), passing a checkpoint re-arms the
  line, so a last checkpoint close to it still lets it count at once. Not
  after a lap: a checkpoint on the line would count the next lap in a step.
- A spawn arms the line unless it puts the rider on it (within reach, not
  the 1.5× re-arm radius): a respawn at a checkpoint by the line still lets
  the next crossing count.
- Banner: "back to your last checkpoint or the start".

### Accepted limits

- Point-to-point maps: no warp. Laps count the same way; you ride back to the
  line through the checkpoints (any order). (Reviews: cut the warp, it needs
  a safe after-the-loop respawn and has no UI.)
- Backing over the line counts as a crossing (only matters after a restart
  that kept the checkpoints). Accepted. A map with no checkpoints is one lap,
  whatever was picked (`raceLaps()`): else rocking over the line wins.

### UI

- Race picker: Laps row, then Time limit (both `rounds` class), intro says
  "every checkpoint, then the finish, each lap", and a summary line
  `3 laps · 10 min limit` like versus.
- `raceTitle()` = map name + `· 3 laps` when laps > 1: load card, HUD info, results kicker.
- One `progressText(id, short)` in `raceUi.ts` for the HUD
  (`Lap 2/3 · 1/4 ✓ · 2nd`, no "1/0" without checkpoints), watch bar
  (`lap 2/3 · 1/4`) and DNF line (`lap 2/3 · 1/4 checkpoints`).

### Wire / sync

`laps` rides in options already sent (`menu.r`, `race.o`); `cc` is new on
`race`. Hover ids (`ropt:laps:3`) need nothing.

## Testing

`pnpm typecheck`, then two browser tabs on the dev server: 2 laps on a race
map, check lap toast, HUD, checkpoints re-arming (drawn empty again), crash
after the line respawns at the start, standings mid-race, results; then a
1-lap race and a quick free-draw finish to confirm nothing changed there.
