# The map file (`.json`)

A map is one JSON object. Free draw's **Save map** writes it, **Load a map**
reads it, and race and versus maps are the same files uploaded to the game's
resources (see the README). The code is `src/track/mapFormat.ts`.

```json
{
  "chunks": {
    "0": {
      "a1": { "id": "a1", "from": { "x": 0, "y": 0 }, "to": { "x": 300, "y": 40 } },
      "a2": { "id": "a2", "from": { "x": 300, "y": 40 }, "to": { "x": 520, "y": 10 }, "type": "b" }
    }
  },
  "flags": {
    "s": [20, -10],
    "c": [["cp1", 900, 60]],
    "f": [2400, 120],
    "o": { "respawn": 20 }
  },
  "objs": [
    ["o1", "plat", 600, -40, 900, -40, { "tilt": 15, "speed": 1.5 }],
    ["o2", "ferris", 1400, -200, 1550, -200, { "tilt": -20, "dir": "ccw" }],
    ["o3", "c-taco", 1800, -30, 1800, -30, { "dur": 20, "respawn": false }],
    ["o4", "spike", 2000, 0, 2080, 0]
  ]
}
```

Coordinates are world pixels. **y grows downwards**, so "up" is negative y.
Everything is checked on loading: a bad line or object is skipped, and any
odd setting is clamped to its range or dropped. A broken file can't crash
anyone, but it may load with less in it than you meant.

## `chunks`: the lines

`chunks` maps chunk names to groups of lines. The game writes everything into
chunk `"0"`; on loading, every chunk is read and the names are ignored. Each
line is:

| field  | meaning |
|--------|---------|
| `id`   | Any string up to 80 characters, unique in the map. If missing, the line's key is used. |
| `from`, `to` | Its two ends, `{x, y}`. |
| `type` | Optional: one of the letters below. Left out, it's plain track. |

| `type` | line |
|--------|------|
| `n` (or none) | Track |
| `s` | Scenery: drawn only, riders pass through |
| `b` | Boost: speeds you up in the direction it was drawn (`from` → `to`) |
| `k` | Sticky: holds your wheels on, even upside down |
| `g` | Gravity: gravity pulls you into it |
| `o` | Bouncy |
| `h` | Honey: slows you down |
| `t` | Trap: crumbles just after you ride onto it |

A map needs at least one line, and can have up to 40 000.

## `flags`: start, checkpoints, finish and track settings

| field | meaning |
|-------|---------|
| `s` | The start, `[x, y]`. Required. |
| `c` | Checkpoints, `[[id, x, y], ...]` (may be empty). |
| `f` | The finish, `[x, y]`, or `null` for none. Versus maps need one. |
| `o` | Optional track settings, described below. |

`o.respawn` sets how many seconds a taken pickup takes to come back, across the
whole map: 1–120, or `null` for never. If you leave it out, the time is 8 s.
A pickup can override it with its own settings, as described under `objs`.

## `objs`: objects and pickups

Each object is an array:

```
[id, kind, x1, y1, x2, y2, settings?]
```

* `id`: any string up to 80 characters, unique in the map.
* `kind`: one of the kinds below.
* `x1, y1` and `x2, y2` are the object's two points, **a** and **b**. Their
  meaning depends on the kind. For things placed with a tap, b is the same as a.
* `settings` is optional. It holds only the settings that differ from the
  default; anything left out takes its default. A map can have up to 400
  objects.

Every object moves as a fixed function of the game clock, so the same map
plays out the same way for everyone. No motion is saved.

### Hazards and moving parts

| kind | a and b | settings |
|------|---------|----------|
| `spike` | A strip of spikes from a to b. | none |
| `plat` | Moving platform: travels between a and b. | `tilt`, `speed` (max 4), `w` |
| `gate` | Gate standing at a. | `rot`, `period`, `h` |
| `pend` | Pendulum: pivot at a, ball resting at b (rope length = distance a→b; b lies along the rope's `rot`). | `rot`, `speed` (max 3), `amp` |
| `launch` | Ball launcher at a, aiming towards b. | `every`, `v` |
| `swing` | Swing platform: ropes from a, platform resting at b (along `rot`, like the pendulum). `rot` turns the whole swing, platform included; its `tilt` is on top of that. | `rot`, `tilt`, `speed` (max 3), `w`, `amp` |
| `missile` | Homing-missile launcher at a, aiming towards b. | `every`, `v`, `lock` |
| `ferris` | Ferris wheel: hub at a, rim through b. Each gondola's floor is pinned at its middle to a spoke's end. | `tilt`, `speed` (max 3), `dir`, `n` |
| `slot` | Slot wheel: hub at a, rim through b. | `speed` (max 2.5), `dir` |
| `mine` | Mine at a. | `power`, `respawn`, `respawnS` |

### Pickups (all placed at a)

| kind | pickup | settings |
|------|--------|----------|
| `c-taco` | Taco: no crashing for a while | `dur` (default 10), `respawn`, `respawnS` |
| `c-coin` | Coin: a bonus point in versus | none |
| `c-zerog` | Zero-G | `dur` (default 4), `respawn`, `respawnS` |
| `c-reverse` | Reversed controls | `dur` (default 5), `respawn`, `respawnS` |
| `i-bomb` | Bomb | `power`, `respawn`, `respawnS` |
| `i-laser` | Laser | `power`, `respawn`, `respawnS` |
| `i-zgblast` | Zero-G blast | `power`, `respawn`, `respawnS` |
| `i-freeze` | Freeze | `power`, `respawn`, `respawnS` |
| `i-boost` | Boost | `power`, `respawn`, `respawnS` |
| `i-superjump` | Super jump | `power`, `respawn`, `respawnS` |

### Settings

| key | type | range | default | meaning |
|-----|------|-------|---------|---------|
| `tilt` | degrees | −90 to 90, whole | 0 | A platform's tilt, clockwise: `plat`'s from level, every `ferris` gondola floor's (turning about its middle) from level, a `swing`'s platform from the swing's `rot`. |
| `rot` | degrees | −180 to 180, whole | 0 | The whole thing turned clockwise about a: a `gate` from upright (on its side it slides across), a `pend`'s or `swing`'s rope from hanging down (at 180 it stands up and swings round the top). |
| `speed` | multiplier | 0.1 to the kind's max | 1 | How fast it moves compared with normal. |
| `w` | px | `plat` 60–400, `swing` 60–300, in 5s | `plat` 160, `swing` 130 | Platform width. |
| `period` | seconds | 1.5–12 | 4 | A gate's whole cycle: shut, rising, open, falling. |
| `h` | px | 40–200 | 90 | A gate's bar height. |
| `amp` | degrees | `pend` 10–85, `swing` 10–80 | `pend` about 60, `swing` about 52 | How far it swings either side. |
| `every` | seconds | `launch` 0.75–10, `missile` 1.5–15 | `launch` 2, `missile` 4 | Time between shots. A missile launcher fires two at a time. |
| `lock` | px | 60–600, in 10s | 170 | How near a rider a missile has to fly to lock on; once locked it keeps turning towards them within 150 px more. |
| `v` | px/s | `launch` 200–1200, `missile` 150–800, in 10s | `launch` 620, `missile` 380 | How fast its balls or missiles fly. A missile bursts at the end of its range or after 3.5 s, whichever comes first. |
| `dir` | `"cw"`, `"ccw"` | | the way it was drawn | Which way a wheel turns. Left out, it follows how it was placed: b left of a turns anticlockwise; anywhere else (right of, above or below a) clockwise. |
| `n` | count | 2–12, whole | 6 | Gondolas, capped at as many as fit round the rim. |
| `dur` | seconds | 1–60 | as listed above | How long a collectable lasts. |
| `power` | multiplier | 0.25–2.5 | 1 | How strong an item or mine is: a blast's push, how long freeze or zero-G lasts, how big a boost or jump. |
| `respawn` | `true` / `false` | | `true` | `false`: once taken, it's gone for good. |
| `respawnS` | seconds | 1–120, whole | the map's | This pickup's own time to come back. Only used while `respawn` is on. |

Numbers are rounded to the field's step (whole degrees, 0.05× for speeds and
power, 0.5 s for durations, and so on) and clamped to the range, so a
`"tilt": 999` loads as 90. Unknown keys and wrong types are dropped. A value
equal to the default is left out when the map is saved.

**When a taken pickup comes back**, checked in this order:

1. The game mode's rule. In versus, a pickup is there once per round.
2. The pickup's own `respawn` and `respawnS`.
3. The map's `flags.o.respawn`.
4. 8 seconds.

A mine that has gone off stays gone for the rest of a race or versus round; in free draw it follows the same order as a pickup.

### Older maps

Maps from before objects have no `objs`, and maps from before settings have
6-number entries with no settings. Both still load and play exactly as they
used to: every default above is the value those versions had built in.

## On the wire

In a room the same objects travel as `[id, by, kind, x1, y1, x2, y2]`. When an
object has settings or has been edited, three more fields follow:
`[..., settings | 0, r, w]`. `r` is a revision number and `w` is the id of
whoever made that edit.

Edits made with the select tool go out as `oedit` messages, carrying the same
arrays. Every client keeps the copy with the higher `(r, w)`, so everyone ends
up with the same object. The protocol comment in `index.html` lists every
message.
