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
plays out the same way for everyone. No motion is saved. (Except a `block`,
which moves by physics from where it's put down; that isn't saved either.)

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
| `bubble` | Zero-gravity bubble: centre at a, edge through b (radius at least 60 px). Gravity fades back in over its last stretch. | `g` |
| `wind` | Wind tunnel from a to b, blowing towards b. | `v`, `drag`, `w` |
| `bumper` | Bumper at a: round, or a bar centred on a. | `shape`, `power`, `r`, `w`, `tilt` |
| `belt` | Conveyor belt from a to b, carrying riders towards b. | `v`, `rev` |
| `tele` | Teleporter: in at a, out at b. One object, placed with two taps. | `cd`, `two`, `keep` |
| `seesaw` | Seesaw with its pivot at a. | `mode`, `tilt`, `amp`, `period`, `flip`, `w` |
| `pad` | Launch pad standing at a; a catapult's hinge is at a. | `mode`, `rot`, `stroke`, `hinge`, `tilt`, `swing`, `delay`, `v`, `w` |
| `cannon` | Cannon at a, aiming towards b. | `v`, `auto`, `sweep`, `amp`, `period` |
| `block` | Loose block: a box with opposite corners a and b, that falls, slides and can be pushed. | `mat`, `tilt` |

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

### Gadget settings

The gadgets (`bubble` to `block`) reuse some key names with their own
ranges, so they are listed here by kind.

| kind | key | type | range | default | meaning |
|------|-----|------|-------|---------|---------|
| `bubble` | `g` | multiplier | −1 to 1 | 0 | Gravity inside: 0 none, 1 as usual, below 0 it pulls the other way. |
| `wind` | `v` | px/s | 100–1500 | 600 | Wind speed. Riders slower than this along it are pushed, faster ones held back. |
| `wind` | `drag` | multiplier | 0.2–4 | 1 | How quickly it brings riders to its speed. |
| `wind` | `w` | px | 40–400 | 120 | Tunnel width. |
| `bumper` | `shape` | `"round"`, `"bar"` | | `"round"` | |
| `bumper` | `power` | px/s | 200–1600 | 700 | How fast it throws a rider back out. |
| `bumper` | `r` | px | 10–60 | 22 | A round bumper's radius. |
| `bumper` | `w`, `tilt` | px, degrees | 40–300, −90 to 90 | 120, 0 | A bar's length and tilt. |
| `belt` | `v` | px/s | 20–800 | 220 | Belt speed. |
| `belt` | `rev` | `true` / `false` | | `false` | Runs from b to a instead. |
| `tele` | `cd` | seconds | 0.5–20 | 2 | How long before the same rider can go through again. |
| `tele` | `two` | `true` / `false` | | `false` | The exit takes riders back to the entry too. |
| `tele` | `keep` | `true` / `false` | | `true` | `false`: riders come out standing still. |
| `seesaw` | `mode` | `"auto"`, `"touch"` | | `"auto"` | Flips by itself, or rests tipped one way until someone rides onto it. |
| `seesaw` | `tilt` | degrees | −90 to 90 | 0 | The middle it flips about, clockwise from level (90: standing up). |
| `seesaw` | `amp` | degrees | 5–45 | 22 | How far either side it tips. |
| `seesaw` | `period` | seconds | 1–12 | 3 | `auto` only: one whole round, over and back. |
| `seesaw` | `flip` | seconds | 0.1–2 | 0.3 | Flip time. Quicker throws harder; a long plank is slowed so its tip stays under 1400 px/s. |
| `seesaw` | `w` | px | 80–400 | 220 | Plank length. |
| `pad` | `mode` | `"spring"`, `"flip"` | | `"spring"` | Springs straight out, or a catapult: a paddle hinged at a that flips its free end up. |
| `pad` | `rot` | degrees | −180 to 180 | 0 | `spring` only: the way it throws, clockwise from straight up. |
| `pad` | `hinge` | `"left"`, `"right"` | | `"left"` | `flip` only: the end it turns about (its free end is on the other side of a). |
| `pad` | `tilt` | degrees | −60 to 60 | 0 | `flip` only: how the paddle lies at rest, clockwise from level. |
| `pad` | `swing` | degrees | 20–120 | 60 | `flip` only: how far it flips. The tip leaves at right angles to where the paddle stops. |
| `pad` | `delay` | seconds | 0–3 | 0.5 | How long after a rider stops on it before it springs. |
| `pad` | `v` | px/s | 300–1200 | 900 | Launch speed: a catapult's tip's (nearer its hinge goes slower). |
| `pad` | `stroke` | px | 20–120 | 50 | `spring` only: how far it springs out. |
| `pad` | `w` | px | 40–200 | 90 | Pad width. |
| `cannon` | `v` | px/s | 300–1800 | 1000 | How fast it fires the rider. |
| `cannon` | `auto` | seconds | 0–10 | 0 | Fires by itself this long after a rider gets in; 0: only on a jump or tap. |
| `cannon` | `sweep` | `true` / `false` | | `false` | Swings its aim to and fro about a→b. |
| `cannon` | `amp`, `period` | degrees, seconds | 5–90, 1–10 | 35, 3 | `sweep` only: how far either side, and one whole swing. |
| `block` | `mat` | `"foam"`, `"wood"`, `"stone"`, `"iron"` | | `"wood"` | What it's made of: with its size, how heavy it is. |
| `block` | `tilt` | degrees | −90 to 90 | 0 | How it lies as it's put down, clockwise. |

A launch pad and a seesaw in `touch` mode are set off by whoever rides onto
them first, and everyone in the room sees the same throw: the moment is
shared like a taken pickup (one claim). Everything else the gadgets do is
worked out from the shared clock or from riders' poses, which are sent
anyway: a bumper lights up and a cannon shows loaded when another rider is
in it, with nothing more sent. A teleport or a cannon shot sends one small
`blast` so everyone sees its puff.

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
