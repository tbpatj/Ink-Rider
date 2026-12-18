# Games

Small one-file HTML games for the portfolio site's multiplayer rooms
(`/api/rooms`, `/rooms`, `/games/<name>`). Each game is served as a single
`index.html`. Most are that file as-is, with no build step; `ink-rider/` is a
TypeScript project that `pnpm build` turns into one `dist/index.html` (see its
README).

| Game | What it is |
| --- | --- |
| `ink-rider/` | Draw a track together and ride it live on a bike or truck. A port of the old ws-game-server line game. |
| `sketch-sled/` | Draw a track, press Play, and every player's sled rides it in sync. The first test game for rooms. |

## Publishing

Upload a game's folder to the site's storage as `files/games/<name>/` (so the
page is `files/games/<name>/index.html`). For `ink-rider`, upload only its
built `dist/index.html`. The folder name is the game's id: the
rooms server only accepts games whose folder exists there.

## Trying one locally

The portfolio's dev server serves `files/games/` from the portfolio checkout.
Copy a game into it (symlinks are refused by the file server on purpose):

```bash
cp -R sketch-sled ../portfolio/luebke/files/games/
```

For Ink Rider, copy the build instead (or use its own `pnpm dev`, which has a
mock rooms server):

```bash
(cd ink-rider && pnpm build) && mkdir -p ../portfolio/luebke/files/games/ink-rider && cp ink-rider/dist/index.html ../portfolio/luebke/files/games/ink-rider/
```

Then open `http://localhost:<web port>/games/ink-rider`. Use a regular browser:
the Claude app's built-in browser blocks network requests from sandboxed
pages, so games there can't reach the rooms server.

## How games talk to the rooms server

See the header comment at the top of each `index.html`, and
`docs/WEBRTC_PLAN.md` in the portfolio repo for the room protocol.
