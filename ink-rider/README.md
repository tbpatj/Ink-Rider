# Ink Rider

After joining a room everyone lands on a main menu the host drives (the
others watch the host choose): **Versus** (draw with a little ink, then race,
over several rounds), **Race** (everyone rides a big hand-made map, through
every checkpoint to the finish, for 1 to 5 laps; finishers watch the rest,
then the results),
**Free draw** (a blank canvas) or **Load a map**.

Draw a track together and ride it live on a bike, scooter, skateboard,
wheelchair, truck, sled, hoverboard or hover bike, or on foot as a runner, with
everyone else in the room riding at the same time. Flags mark the start, checkpoints and a finish;
pausing shows an onion skin of where you just were. Space (or the touch
button above the lean buttons) hops; P pauses.

The runner builds up speed, runs up curves, walls and round loops, skids when
turned, slides and rolls down slopes (hold down), jumps (hold for higher), jumps
off walls, slides down them, grabs and climbs edges, and pushes blocks. It works with every line
type, object and item. To try it all out, `pnpm dev` and open `/?playground`:
a course with a stretch for everything, slow motion and the numbers to tune;
`/?playground=gallery` shows every animation frame by frame.

Objects go on the track with the object tool: spikes, moving and swinging
platforms, gates, pendulums, ball and homing-missile launchers, a ferris
wheel, a notched slot wheel and mines, and gadgets: zero-gravity bubbles,
wind tunnels, bumpers, conveyor belts, teleporters (two taps: in, then out),
seesaws, launch pads (springs or catapults) and cannons (ride in, then jump
or tap to fire), and loose blocks of foam, wood, stone or iron to push, stack
and climb. Collectables (taco: no crashing for a
while; coin: a bonus point in versus; zero-G; reversed controls) work when
ridden through. Usable items (bomb, laser, zero-G blast, freeze, boost, super
jump) are picked up and used with E, a click or a tap. The host can switch
off usable items, or any line type, object or pickup, for a race or versus
match (Settings → Choose what's in play).

In free draw the select tool (8, or the pointer button; on a phone it's in
the ⋯ menu) picks objects and lines: tap one, Shift-click to add more, or drag
a box round several. A panel (a sheet on a phone) shows what's picked, with
settings for each: a platform's or gondolas' tilt, speeds, sizes, which way a
wheel turns, how long a taco lasts, how strong an item is, whether a pickup
comes back and when. Picked lines can be changed to another type; Delete
removes what's picked. On the map, handles move an object and a knob tilts it.
Settings are saved in the map and sent to everyone in the room.

A map can say how long a taken pickup takes to come back: `"o": {"respawn": 20}`
in its `flags` (seconds; `null` for never; left out, 8 s), and a pickup can
have its own time, or not come back at all. A game mode can
override it: in versus a pickup is there once per round. Versus's item button
can also hand you a usable item outright: you're ready for the round, and it
stays in your hands, round after round, until you use it.

Pickups, mines, trap lines and tennis balls are shared: whoever takes a
pickup first has it, and it's gone for everyone until it comes back; a trap
line someone rode gives way under everyone and is back 4 s later; a ball that
hits one rider is gone. Each take is one small message with the time it
happened (`took`, `src/net/claims.ts`); every client keeps the earliest take,
so they all agree without asking the host, and what comes back is worked out
from that time with nothing sent. Versus test rides while drawing stay on your
own screen.

The source is TypeScript in `src/`. [Vite](https://vite.dev) with
[`vite-plugin-singlefile`](https://github.com/richardtallent/vite-plugin-singlefile)
builds it into one self-contained `dist/index.html` (all JS and CSS inlined),
which is what the portfolio site serves.

## Commands

```bash
pnpm install     # once
pnpm dev         # http://localhost:5173, with a local mock rooms server
pnpm build       # typecheck, then build dist/index.html
pnpm preview     # serve the built file (mock rooms server included)
pnpm typecheck
pnpm test        # the runner: how it moves, how it is animated; the loose blocks
```

`pnpm dev` and `pnpm preview` include `dev/mockRooms.ts`, a stand-in for the
site's `/api/rooms` server, so the game is playable on its own. Open a second
tab with `?room=CODE` to play against yourself. The mock is never part of the
build.

## Publishing

Upload `dist/index.html` as `files/games/ink-rider/index.html` on the site.
To try it in the portfolio's dev server, copy it there:

```bash
pnpm build && mkdir -p ../../portfolio/luebke/files/games/ink-rider && cp dist/index.html ../../portfolio/luebke/files/games/ink-rider/
```

### Race and versus maps

Maps live in the site's game resources, not in the page, so a new one shows up
in the menu without a new build. Upload two files per map from the uploads page:

```
files/resources/ink-rider/maps/races/<name>.json    a race map
files/resources/ink-rider/maps/races/<name>.png     its picture in the menu (480×270)
files/resources/ink-rider/maps/versus/<name>.json   a versus map
files/resources/ink-rider/maps/versus/<name>.png
```

The menu lists the folder (`listResources`) and shows a tile for every
`.json`, loading only its `.png`; the map itself is fetched (`loadResource`,
`src/net/resources.ts`) once the host picks it. The tile's title comes from the
file name (`four-seasons` → "Four Seasons"). Names are letters, digits, `.`,
`_` and `-`, no spaces. A versus map needs a start flag and a finish flag; the
host can't start versus on one without them. Versus also has the built-in
Platforms map (so `platforms` is taken) and, like race, a custom map: the track
the room has, loaded from a map file.

Draw a map's picture with `node dev/mapThumbs.mjs path/to/<name>.json` (writes
`<name>.png` next to it).

What's in a map file (lines and their types, flags, objects and every
object's settings, with ranges and defaults) is in
[docs/map-format.md](docs/map-format.md).

Resources only load inside `/games/ink-rider`, which fetches them for the
sandboxed game. `pnpm dev` and `pnpm preview` stand in for that page
(`dev/resources.ts`): they serve `dev/resources/` (gitignored, laid out like
`files/resources/ink-rider/`) if it exists, or the site's own resources.

## Layout

```
index.html            markup, and the room protocol in the header comment
src/main.ts           starts everything, in a fixed order (see the comment there)
src/loop.ts           the frame loop: gameplay tick (fixed physics steps), camera, render
src/config.ts         game id, default start point, limits
src/settings.ts       the player's preferences (grid, names, onion skin), kept if storage allows
src/state.ts          the room: who we are, the host, the other players
src/track/            segments + spatial grid, line types, flags, objects and pickups (tables), object settings (objProps.ts), content filters, wire format, .wsgame maps
src/physics/          Verlet points and sticks, vehicles, crash ragdoll, rider joints
src/character/        the runner: its controller, tuning (tuning.ts), and its animation (anim/)
src/mode/rules.ts     what the player may do now (free draw = everything); the rest of the code checks it
src/mode/menu.ts      the room's screen ("main-menu:1", "versus:maps", ...), synced from the host
src/mode/versus.ts    versus: rounds, phases, ink, points, spectating; the host drives the timers
src/mode/race.ts      race: loading the map, the race, spectating, results; the host drives the timers
src/maps/             the built-in versus map; library.ts lists and fetches map files from the resources
src/game/ride.ts      the player's ride: spawn, play/pause/restart, jump, checkpoints, onion trail, fixed-step loop
src/game/hazards.ts   objects' motion as physics movers, ball and missile paths
src/game/blocks.ts    loose blocks in play and on everyone's screen (their physics: src/physics/blocks.ts)
src/game/pickups.ts   collectables, held items, mines; effects.ts the effects on our ride; items.ts shots and bombs
src/net/              socket + reconnect, server/room messages, sending, other players; claims.ts shared pickups, mines, traps, balls; objEdits.ts object edits
src/game/claims.ts    what the claims mean: keys, how long each thing stays gone, rounds, whose claim to believe
src/editor/editor.ts  drawing, erasing, snapping, placing flags, clearing
src/editor/select.ts  the select tool: picking, the box, handles, editing and deleting what's picked
src/input/            canvas pointer/touch/pinch/wheel, keyboard and touch buttons
src/render/           camera, drawing a frame (scene.ts), track, vehicles, riders, cursors
src/ui/               lobby, main menu, vehicle picker, versus HUD and scores, race HUD and results, screen layout, room panel, toolbar and its menus, ride controls, map and clear cards, the select panel, icons, toast
src/styles/           CSS, split in its original cascade order
dev/playground/       dev-only course and animation sheet for the runner; dev/test/ its tests (`pnpm test`)
dev/mockRooms.ts      dev-only rooms server
dev/resources.ts      dev-only stand-in for the /games page's resources; dev/mapThumbs.mjs draws map pictures
docs/                 the map file format (map-format.md); design notes (the runner and its animation, loose blocks, the main menu and versus plan, the race plan, multiplayer sync, the select tool)
```

Modules have no side effects on import; `main.ts` calls each `init*()` in
order. Physics, track and geometry code never touches the DOM or network.
