# Ink Rider

After joining a room everyone lands on a main menu the host drives (the
others watch the host choose): **Versus** (draw with a little ink, then race,
over several rounds), **Race** (everyone rides a big hand-made map, through
every checkpoint to the finish; finishers watch the rest, then the results),
**Free draw** (a blank canvas) or **Load a map**.

Draw a track together and ride it live on a bike, scooter, skateboard,
wheelchair, truck, sled, hoverboard or hover bike, with everyone else in the
room riding at the same time. Flags mark the start, checkpoints and a finish;
pausing shows an onion skin of where you just were.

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

### Race maps

The race maps are too big to build into the page (1.5–3 MB each), so every
player fetches the one being raced. Upload them next to the game, as
`files/games/ink-rider/maps/<name>.json`: the game runs in a sandboxed
iframe, and only files under `files/games/` may be fetched from it. (It also
tries `files/resources/ink-rider/maps/`, which works only if that folder ever
allows other origins.) `pnpm dev` and `pnpm preview` answer `/maps/` from the
resources folder (`dev/raceMaps.ts`), so nothing needs uploading to try it.

To add a race map: put its JSON there, add it to `RACE_MAPS` in
`src/maps/race.ts`, and draw its thumbnail with
`node dev/raceThumbs.mjs path/to/map.json` (writes `src/maps/thumbs/`).

## Layout

```
index.html            markup, and the room protocol in the header comment
src/main.ts           starts everything, in a fixed order (see the comment there)
src/loop.ts           the frame loop: gameplay tick (fixed physics steps), camera, render
src/config.ts         game id, default start point, limits
src/settings.ts       the player's preferences (grid, names, onion skin), kept if storage allows
src/state.ts          the room: who we are, the host, the other players
src/track/            segments + spatial grid, line types, flags, wire format, .wsgame maps
src/physics/          Verlet points and sticks, vehicles, crash ragdoll, rider joints
src/mode/rules.ts     what the player may do now (free draw = everything); the rest of the code checks it
src/mode/menu.ts      the room's screen ("main-menu:1", "versus:maps", ...), synced from the host
src/mode/versus.ts    versus: rounds, phases, ink, points, spectating; the host drives the timers
src/mode/race.ts      race: loading the map, the race, spectating, results; the host drives the timers
src/maps/             built-in versus maps; race maps (fetched) and their thumbnails
src/game/ride.ts      the player's ride: spawn, play/pause/restart, checkpoints, onion trail, fixed-step loop
src/net/              socket + reconnect, server/room messages, sending, other players
src/editor/editor.ts  drawing, erasing, snapping, placing flags, clearing
src/input/            canvas pointer/touch/pinch/wheel, keyboard and touch buttons
src/render/           camera, drawing a frame (scene.ts), track, vehicles, riders, cursors
src/ui/               lobby, main menu, vehicle picker, versus HUD and scores, race HUD and results, screen layout, room panel, toolbar and its menus, ride controls, map and clear cards, icons, toast
src/styles/           CSS, split in its original cascade order
dev/mockRooms.ts      dev-only rooms server
dev/raceMaps.ts       dev-only /maps/ for the race maps; dev/raceThumbs.mjs draws their thumbnails
docs/                 design notes (the main menu and versus plan, the race plan)
```

Modules have no side effects on import; `main.ts` calls each `init*()` in
order. Physics, track and geometry code never touches the DOM or network.
