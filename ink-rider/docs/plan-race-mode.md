# Plan: Race mode

## Goal

A fourth entry on the main menu, **Race**. The host picks one of three
hand-made maps (or loads a custom one), everyone rides it at once from the
start flag, passing every checkpoint to the finish. No drawing: ride only.
When you finish you can watch the others, flicking between them. When everyone
is done (or the host ends it, or the time limit passes), a clean results card
shows places and times.

This is the base; more will come (laps, ghosts, leaderboards, more maps). So
the race maps live in a catalogue that is easy to add to, and the race mode is
its own module rather than a versus option.

Non-goals: changing free draw or versus behaviour; changing the physics; new
server features.

## The maps

| id | name | file | lines | notes |
|---|---|---|---|---|
| `four-seasons` | Four Seasons | four-seasons.json | 21k | a lap round the year, 10 checkpoints, finish just behind the start |
| `around-the-island` | Around the Island | around-the-island.json | 17k | 10 checkpoints, loops back to the start |
| `temple-of-the-ink-serpent` | Temple of the Ink Serpent | temple-of-the-ink-serpent.json | 31k | long, 10+ checkpoints |

They are big (1.5–2.8 MB each), so they are **not bundled** into the single
file build: each client fetches the map it needs, once, and caches the parsed
result in memory. The lines never go over the room socket.

### Where they are fetched from

The game runs in a sandboxed iframe with an opaque origin, so every fetch is
cross-origin. `/files/games/*` answers with `Access-Control-Allow-Origin: *`;
`/files/resources/*` does not (checked: no ACAO header). So:

1. `maps/<file>` relative to the page (i.e. `/files/games/ink-rider/maps/<file>`
   on the site): works once the files are uploaded next to the game.
2. `https://tj.luebke.app/files/resources/ink-rider/maps/<file>`: the URL the
   user gave; works if that path ever sends CORS headers, or when the page is
   opened from that origin.

The loader tries them in order and reports a clear error if both fail. In
`pnpm dev`, a small dev-only Vite middleware (next to the mock rooms server)
answers `/maps/<file>` by proxying the resources URL, so the dev build works
without uploading anything. README: tell the user to upload the three JSON
files to `files/games/ink-rider/maps/`.

### Thumbnails

One small picture per map (about 480×270 PNG, a few tens of KB), drawn from
the map's own lines (track types in their colours, scenery faint) by a
dev-only Node script, `dev/raceThumbs.mjs` (no dependencies: rasterise lines
into a buffer, encode PNG with `node:zlib`), saved into `src/maps/thumbs/`.
Imported by Vite, so `vite-plugin-singlefile` inlines them as data URLs. The
overview PNGs from the map-making sessions are 2400–3600 px with odd aspect
ratios (a 3000×3000 one is mostly empty), so they are only the reference for
what looks right.

### Catalogue: `src/maps/race.ts`

```ts
export interface RaceMap { id: string; name: string; blurb: string; file: string; thumb: string }
export const RACE_MAPS: RaceMap[] = [...three...];
export const CUSTOM = 'custom';
export async function fetchRaceMap(id: string): Promise<ImportedMap>  // cached per id
export function applyRaceMap(m: ImportedMap): void  // clearSegs + clearObjs, add lines, applyFlags
```

Parsing reuses `importMap(text, MAP_OWNER)` (`track/mapFormat.ts`). Lines are
drawn by `MAP_OWNER`, so nobody's "clear my lines" touches them.

## Screens

New screens in `mode/menu.ts`:

- `race:maps` — the map card: three map tiles with thumbnails, a "Custom map"
  tile, the time-limit choice, Back / Start. Same host-drives, everyone-sees
  model (`data-mid` hover sync) as `versus:maps`.
- `race` — the race itself.

The "Custom map" tile opens the existing map card (`ui/mapDialog.ts`); its
"Load for everyone" already sends the lines and flags to everyone. When the
screen is `race:maps`, loading sets the race option `map: 'custom'` (and stays
on `race:maps`) instead of going to free draw. Starting with `custom` uses the
track everyone already has.

`isMenuScreen` stays "not freedraw, not versus", extended to "not race".

## Race module: `src/mode/race.ts`

Mirrors versus' structure (every client keeps the state; the host drives the
phases and publishes; a new host carries on) but much smaller.

```ts
race = {
  on, phase: 'load' | 'race' | 'results',
  opts: { map: string, limitS: number },
  id: number,                 // match number, so stale messages are ignored
  go, deadline,               // performance.now() of "go" and of the time limit
  players: Set<id>,           // in this race (late joiners watch)
  loaded: Set<id>,            // reported their map loaded (load phase)
  done: Map<id, {t, cps} | null>  // finished in t s; null = gave up / timed out
  cps: Map<id, number>,       // checkpoints passed, for the results of non-finishers
  passed: Set<cpId>,          // our own checkpoints this race (never cleared by respawns)
  follow: id | null,          // who we watch
}
```

### Messages

```
race  {ph, n, left, go, pl, o, j}  host → all: phase, match number, ms to the deadline/go,
                                   players, options; j:1 to a late joiner
rload {n}                          player → all: my map is loaded and on the track
rcp   {n, c}                       player → all: I've passed c checkpoints (for standings)
finish {t, v, n}                   (existing message) in a race: my race time
out   {n}                          (existing message) in a race: I gave up
```

`finish` already exists and carries `r` for versus; race uses `n` and
`onRacePlayerMsg` takes it first when a race is on (versus is off then).

### Phases

1. **load**: everyone applies the map (fetch, or the track they already have
   for `custom`), parks at the start, and sends `rload`. Rules: no draw, no
   flags, ride `off`. The host moves on when every present player has loaded,
   or after 20 s (a player whose fetch failed watches). A loading card shows
   who is ready.
2. **race**: 3 s countdown then go (versus' countdown element and `GO_DELAY`).
   Rules `ride: 'race'`, `raceStart: go`, no drawing. Crash → Space/tap/Enter
   respawns at the last checkpoint (as versus). **Falling off the world also
   respawns** at the last checkpoint instead of putting you out (new rule
   `fallOut: false`; versus keeps `true`). **The finish only counts once every
   checkpoint has been passed** (new rule `canFinish`), because these maps put
   the finish right behind the start. Race HUD: time, checkpoints n/N, place,
   Give up; host has End race.
3. **results**: when every present player is done, the time limit passes, or
   the host ends it. Results card: place, name/colour dot, vehicle, time (or
   "DNF · 7/10 checkpoints"), the winner highlighted. Host buttons: Race again,
   Change map (→ `race:maps`), Main menu.

### Spectating

When you are done (finished or gave up) or not in the race, a bottom bar:
`◀  Watching Alice (2nd · cp 6/10)  ▶` plus ←/→ keys, and a "Free camera"
toggle. The camera follows the chosen ghost (the same ghost-centre code versus
uses, factored into a shared helper). Finished riders are hidden from the track
so they don't sit on the finish line (as versus does with `vsHidden`).

`loop.ts` asks for a spectate target from versus, then from race.

## Shared code changes (small, defaults keep old behaviour)

| Place | Change |
|---|---|
| `mode/rules.ts` | new `fallOut: boolean` (default true), `canFinish: (() => boolean) \| null`, `onCheckpoint: ((id) => void) \| null` |
| `game/ride.ts` | `mayRespawn`/`togglePlay` allow respawn after a fall when `!rules.fallOut`; `checkFlags` asks `rules.canFinish` and calls `rules.onCheckpoint` |
| `mode/menu.ts` | `race:maps` and `race` screens; `applyScreen` stops a race when leaving it; `chooseRaceStart` |
| `ui/menuUi.ts` | main menu Race button; the race map card |
| `ui/mapDialog.ts` | loading from `race:maps` sets the custom race map instead of going to free draw; closing goes back to `race:maps` |
| `ui/layout.ts` | race: no tools, no ride bar, race HUD; picker shows on race:maps and results |
| `net/room.ts` | route `race`, `rload`, `rcp`; `finish`/`out` go to race first; `need` sends `race` and skips the (huge) track for built-in race maps |
| `render/scene.ts` | hide riders done racing (`raceHidden`) |
| `loop.ts` | race spectate target, `tickRace` |
| `input/keyboard.ts` | ←/→ switch the watched rider while spectating in a race |
| `index.html` | race HUD, spectate bar, results/loading card; protocol comment |
| `vite.config.ts`, `dev/` | dev-only `/maps/` proxy |
| README | Race in the intro; upload note for the maps; layout |

New: `src/mode/race.ts`, `src/maps/race.ts`, `src/maps/thumbs/*`,
`src/ui/raceUi.ts`, CSS in `styles/menu.css` (or `race.css`).

## Order of work

1. Rules additions + ride.ts hooks (defaults unchanged); typecheck.
2. Map catalogue, loader, dev proxy, thumbnails.
3. Screens + race state machine + messages.
4. HUD, spectating, results UI.
5. Two-tab test on the mock server: a race to the finish on one map, spectating,
   results; custom map; then check free draw, load map and a versus round still
   work.

## Revisions after review

A reviewer subagent (given only the request, this plan and the code) raised
these; adopted unless noted.

1. **Race options travel separately:** `menu {m, o, r, h}` carries them as `r`
   with their own sanitiser, so `menu.opts` (versus) is untouched.
2. **Screens:** `race:maps` and `race` are in `SCREENS`; `isMenuScreen` now
   reads a `GAME_SCREENS` list; `applyScreen` has an explicit `race` branch.
3. **Race has its own elements** (`raceHud`, `raceCount`, `raceWatch`,
   `raceCard`), because versus hides its countdown/spectate/scores every frame.
4. **The map card stays open on `race:maps`** (layout.ts).
5. **Message routing:** race takes `finish`/`out` only when `n` matches the race on;
   anything else falls through to versus or the usual toast.
6. **Stale checkpoints:** `game.saved` is cleared when a race starts and when its
   map lands. A test also caught "Race again" sending the last race's results
   with the new race; fixed.
7. **Players who couldn't load** are dropped from the race when it starts.
8. **Custom maps** send their line count (`cn`); a client says it has loaded
   once it holds that many lines.
9. **Never sending a built-in map:** instead of a `trackSrc`, leaving a race on a
   built-in map clears it from everyone's track (nothing else uses it), and
   `need` skips the track while one is on. Late joiners fetch it themselves.
10. **Async loads** are dropped if the race changed meanwhile.
11. **Results in the `race` message** (`dn`, `cp`), so a late joiner or a new host
    shows the same card. Finish times are clamped to the time since "go".
12. **Non-racers are hidden** as well as finished riders.
13. **Falling off** respawns at once, through `onLost` (no `fallOut` rule).
14. **←/→** are caught before the lean keys, only while watching a race.
15. **Prefetch:** the map starts downloading when the host picks it.

Kept against the review: the PNG thumbnails (small, already drawn by the dev
script) rather than line lists; the maps hosted next to the game rather than
in `public/` (7 MB in git, and only `index.html` is uploaded today);
`onCheckpoint` (two lines, and it replaces free draw's checkpoint toast).
Deferred: per-map time limits and laps.
