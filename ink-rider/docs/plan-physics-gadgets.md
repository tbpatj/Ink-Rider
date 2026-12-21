# Plan: physics gadgets (zero-G bubble, wind tunnel, bumper, conveyor, teleporter, seesaw, launch pad, cannon)

Follows docs/plan-select-tool-object-props.md and
docs/plan-orientation-gate-ferris-missile.md. Eight new object kinds, each
with its settings in the select panel (one `PropDef` list in
`track/objProps.ts`), its knob / end handle / size field where it has one,
and an icon. Before adding them, four refactors lift what today is written
once per kind into shared, data-driven pieces, so the new kinds are mostly
table rows.

## 0. Where things stand

Every object kind lives in five typed tables: `OBJ_INFO` (track/objects.ts),
`PROPS` (track/objProps.ts), `MOVERS` (game/hazards.ts), `DRAW`
(render/objects.ts), and an icon (ui/icons.ts). That layering stays (track
never imports game or render). What does not scale:

1. **Solid parts are enumerated twice.** `MOVERS` and `hitsObject` (what
   balls and missiles hit) each switch over the kinds and work out the same
   slabs, bars, balls and discs separately. Eight more kinds would mean eight
   more cases in both.
2. **A mover moves only by translation.** `Mover.vx, vy` is one velocity for
   the whole part; a disc has its own spin path. A seesaw plank turning about
   its pivot, or a conveyor whose surface moves while it stands still, can't
   be said.
3. **Only lines and solid movers act on the ride.** There is no notion of a
   region that changes forces (gravity, wind) for points inside it.
4. **"What our ride touched" is hard-coded** to pickups and mines in
   `game/pickups.ts:checkTouches`. Teleporters and cannons also act on touch.
5. **Placing is one press-drag-release.** A teleporter's two ends can be far
   apart (across a map, off screen); on a phone one finger can't pan and drag.

## 1. Refactors (before any new kind)

### 1a. One solid-parts table: `PARTS` (game/hazards.ts)

```ts
interface PartOpts { kill?: boolean; bouncy?: boolean; kick?: number; belt?: number; tag?: number }
type Emit = { seg(ax, ay, bx, by, th, o?), ball(x, y, r, o?), disc(x, y, r, ang, spinPerStep, notches, notchR) };
interface PartsDef {
  /** Emit the kind's solid parts at τ = t, always in the same order. */
  parts: (o: Obj, t: number, e: Emit, b: Ride | null) => void;
  /** Balls and missiles stop on these parts (closed form in τ only: nothing that depends on a claim or a ride). */
  shots: boolean;
  /** Extra per-step work for the ride (missiles homing, balls' pop tags). */
  step?: (o: Obj, t0: number, t1: number, b: Ride) => void;
}
const PARTS: Record<HazardKind, PartsDef>;
```

- **Movers**: `prepareStep` emits each near object's parts at t1 into the
  mover list, then at t0 into a scratch list, and per part sets the motion
  from the difference (1b). Same order both times, so part i matches part i.
- **hitsObject**: emits parts at t into a scratch list and tests distance per
  shape (seg: `segNear`, ball: circle, disc: `discDist` exported from
  physics/body.ts). The `switch` goes. The reach circle per hittable stays.
- Behaviour unchanged for existing kinds: same thicknesses (platform/gondola
  `PLAT_TH`, gate bar 4, pendulum `PEND_R`, spike strip 5 kill), same set of
  kinds that stop shots (plat, swing, gate, pend, ferris, slot).
- Scratch arrays are reused (no per-step allocation), as `movers.list` is now.

### 1b. Movers move rigidly: per-end motion + surface speed (physics/body.ts)

`Mover` gains, replacing the single `vx, vy`:

- `vx1, vy1, vx2, vy2`: how far each end (a seg's a and b; a ball's or disc's
  centre uses end 1) moved this step. The contact's moving-surface velocity on
  a seg is the blend at the contact's parameter u: `(1-u)·v1 + u·v2`. That is
  exact for a rigid segment turning and sliding at once (a seesaw, a tilting
  slab), and equals today's for pure translation.
- `belt`: px per step along the seg from a to b, the surface moving without
  the part moving (conveyor). Added to the contact velocity, never to the
  push-out or the crush test (a belt standing still can't crush you).
- `kick`: px/s. A contact with it leaves the point moving off the surface at
  least this fast (bumper; launch pad uses its own motion, not kick).
- `tag` stays; `movers.onPop` becomes `movers.onTouch(tag)`: a per-step list
  of handlers indexed by tag (a ball popping, a launch pad triggering, a
  bumper flashing). Tags are only ever set for our own ride's step.
- Crush test: moving if `v1 || v2` non-zero (not `belt`).
- Disc keeps `ang`, `spin` (its surface velocity is ω × r, as now).

### 1c. Force fields (physics/body.ts + game/hazards.ts)

A second list beside the movers, filled the same way:

```ts
interface Field {
  shape: CIRCLE | BOX;
  /** Circle: centre and radius. Box: centre, unit axis (ux, uy), half length along it, half width across. */
  cx, cy, ux, uy, hl, hw;
  /** Share of gravity inside (1 none of this field's doing; 0 zero-G; -1 reversed). */
  g: number;
  /** Air moving along the axis at this speed, px/s, and how fast points are dragged to it (per second). */
  wind: number; drag: number;
  /** How far in from the edge the field fades in, px: no hard step at the boundary. */
  feather: number;
}
export const fields = { list: [] as Field[], n: 0 };
```

`step()` per point: weight w ∈ [0,1] (inside, feathered at the edge); gravity
applied as `g' = g·(1 − w·(1 − f.g))` (fields multiply where they overlap);
wind changes the velocity along the axis by `(wind·DT − v·u)·perStep(drag)·w`.
Applied in the integrate loop, before constraints, so everything after (lines,
movers) sees it. Kinds add fields from `PARTS[kind].fields?(o, t, f)`; fields
never stop shots and are static in τ (could move later). `ride.gScale` (zero-G
pickup) still multiplies on top.

### 1d. Touch handlers (new game/touches.ts)

`checkTouches` becomes a table: `TOUCH: Partial<Record<ObjKind, (b, o) => void>>`
plus the pickup categories, each with its reach (`touchR(o)`); the loop, the
150 px cull and "one bang a step" stay. Mine and pickups move into the table
unchanged; teleporter and cannon join it. Per-ride gadget state (teleport
cooldowns, cannon held/ignore, bumper flash times) lives in a new
`game/gadgets.ts` with `clearGadgets()` called where `clearFx()` is (spawn).

### 1e. Two-tap placing (editor/editor.ts, input/canvasInput.ts)

`ObjInfo.place?: 'drag' | 'twoTap'` (default drag). For `twoTap` the first
press-release puts down a pending a (`editor.objFirst`), drawn as a ghost; the
camera can pan/zoom meanwhile (a drag that starts away from a pans on touch;
pinch works); the second press-release is b and goes through `placeObj(a, b)`
as today (clampDrag, objBlocked on both ends, onPlace once, so versus counts
it as one item). Esc, switching tool or kind, or a phase change clears it. A
single long drag still works (press at a, release at b) on desktop.

### 1f. Small generic fixes found on the way

- `ghostPose` (net/remote.ts): don't glide between two poses more than 300 px
  apart (teleports, respawns): snap to the newer one.
- `objBlocked` already checks `reach` and b; teleporter exit counts.

## 2. New kinds

All are `cat: 'object'`, get a versus `weight` (roll table), a content-filter
entry (automatic from OBJ_KINDS), an icon, a `how` hint, `reach`, `dist2`,
and select-panel settings. Geometry (closed forms in τ) goes into a new
`track/gadgets.ts` (kept out of objects.ts, already 430 lines); drawing into
`render/gadgets.ts`; ride-side behaviour into `game/gadgets.ts`.

| kind | placing (a, b) | handles | settings (PROPS) |
|------|----------------|---------|------------------|
| `zerog` Zero-G bubble | tap centre, drag rim (radius 60–400) | end, size "Radius" | `g` Gravity −1…1 (def 0) |
| `wind` Wind tunnel | drag along the wind, a→b (length 80–900) | end (direction + length), size "Length" | `w` width 40–400 (120), `v` wind speed 100–1500 px/s (600), `drag` strength 0.2–4 (1, log) |
| `bumper` Bumper | tap | knob `rot` (bar only) | `shape` round/bar, `r` radius 10–60 (22), `w` bar length 40–300 (120), `power` 200–1600 px/s (700) |
| `belt` Conveyor | drag the belt a→b (60–600) | end, size "Length" | `v` speed 20–800 px/s (220), `rev` reverse (off) |
| `tele` Teleporter | two taps (1e): entry a, exit b (any distance up to 8000) | end (exit), move | `cd` cooldown 0.5–20 s (2), `two` two-way (off), `keep` keep speed (on) |
| `seesaw` Seesaw | tap the pivot | knob `tilt` | `w` length 80–400 (220), `amp` 5–45° (22), `period` 1–12 s (3), `flip` 0.1–2 s (0.3), `anim` animated (on) |
| `pad` Launch pad | tap | knob `rot` | `w` width 40–200 (90), `delay` 0–3 s (0.5), `v` launch speed 300–1600 px/s (900), `stroke` 20–120 px (50) |
| `cannon` Cannon | tap where it sits, drag to aim (like the launchers) | end (aim) | `v` power 300–1800 px/s (1000), `sweep` animated aim (off), `amp` 5–90° (35, when sweep), `period` 1–10 s (3, when sweep), `auto` auto-fire after 0–10 s (0 = never) |

### zerog — Zero-G bubble
Field (circle, centre a, radius |b−a|, feather 20 px) with `g`. Drawn as a
translucent violet disc with a soft rim and a few motes drifting slowly (from
τ, deterministic). Not solid.

### wind — Wind tunnel
Field (box from a to b, width `w`, axis a→b, feather 16 px) with wind speed
`v` and drag `drag`. Drawn as a faint band with streaks that move along the
axis with τ (each streak's offset = (τ·v + hash(i)) mod length), clipped to
the box: the "little shader". Not solid.

### bumper — Bumper
Part: round → ball at a, radius `r`; bar → seg of length `w` centred on a,
turned by `rot`, th 8. `kick = power`. Stops shots. Touch handler (tag) sets a
local flash time; drawn as a red/orange ring (or capsule) that swells and
brightens for 0.15 s after we hit it.

### belt — Conveyor
Part: seg a→b, th 7, `belt = ±v·DT` (sign from `rev`). Contact velocity
includes it, so GRIP / GRIP_PULL carry a rider the way it runs (as a moving
platform does today). Stops shots. Drawn as a dark rounded belt with rollers
at its ends and chevrons sliding along it with τ.

### tele — Teleporter
Two portals (entry a, exit b), radius 26. Touch handler: our ride's centre
within the entry (or the exit, if `two`) and not cooling down → move every
point by (b − a) (or a − b), keeping velocity (x, ox, px move together, then
`settle`); with `keep` off, velocity zeroed. Cooldown `cd` is ours alone
(game/gadgets.ts, ride time), and starts on both portals so we don't bounce
straight back. A small blast-like flash at both ends (local). Drawn: two
swirling rings (blue entry, orange exit; both blue-orange if two-way), a dotted
line between them only while selected or placing; dimmed while our cooldown runs.
Not solid, doesn't stop shots. `maxDrag` 8000, `place: 'twoTap'`.

### seesaw — Seesaw
A plank of length `w` pivoting at a. Angle at τ: `tilt + amp·s(τ)`, where s
flips between −1 and +1 every period/2 with an eased flip of `flip` seconds
(smoothstep), so the plank snaps over and throws what's on the high side.
`anim` off: still at `tilt − amp` (rest). Part: one seg (th 7) from the angle;
motion from the per-end difference (1b) gives the launch for free. A small
grey fulcrum triangle drawn under a (not solid). Stops shots (closed form).

### pad — Launch pad
A slab (width `w`, th 7) at a, facing along `rot` (0 = up). Shared state via
a claim `l:<obj>@` like a trap line: our ride touching its slab while it's
armed claims it at the step's shared time; everyone then sees the same
timeline from `at`: `delay` (it trembles), up `stroke` px at speed `v`, hold
0.3 s, back down over 0.6 s, armed again. `back(l:)` = that cycle's length.
The mover's own motion launches the rider (contact velocity), nothing faked.
Its position comes from claims, not τ alone, so `shots: false`. The step's
shared time is the same one trap lines use (`traps.now`, set in
game/ride.ts), renamed to a neutral `stepClock.now`.

### cannon — Cannon
Drawn like the launchers (base at a, barrel along aim) but larger. Aim:
`launchDir(o)` turned by `amp·sin(2πτ/period)` when `sweep` is on.
Touch handler: our ride touching the barrel's mouth/body and not ignoring this
cannon → held (game/gadgets.ts): every step the ride isn't stepped by the
physics; its points are placed rigidly with their centre at the barrel's
breech, turned so the vehicle faces along the aim (keeps the ride's shape),
velocities zero; ride time still advances. Fire: jump (Space, the touch jump
button) or a click/tap on the canvas while held (canvasInput routes it before
items and drawing), or `auto` seconds after getting in. Firing puts the ride at
the muzzle and gives it `v` along the aim (`addVelocity`), and ignores that
cannon for 0.6 s. A crash or respawn while held lets go. Not solid (the base
is a ball mover like the launchers'), barrel doesn't stop shots.

## 3. Files

- `track/objects.ts`: HazardKind += 8, `HAZARDS` entries, `ObjInfo.place`.
- `track/objProps.ts`: PROPS for the eight.
- `track/gadgets.ts` (new): closed forms — seesaw angle, pad offset from its
  claim time, cannon aim, field geometry helpers, teleporter ends.
- `physics/body.ts`: Mover rework (1b), fields (1c), export `discDist`.
- `game/hazards.ts`: PARTS table (1a), fields, hitsObject via parts.
- `game/touches.ts` (new) + `game/pickups.ts` slimmed (1d).
- `game/gadgets.ts` (new): teleport, cannon hold/fire, bumper flash, pad claim.
- `game/claims.ts`: `l:` keys (slot, back, dist2).
- `game/ride.ts`: cannon hold in `simulate`, jump → fire, clearGadgets on spawn.
- `editor/editor.ts`, `input/canvasInput.ts`: two-tap placing; cannon fire on tap.
- `render/objects.ts` (DRAW rows), `render/gadgets.ts` (new drawings),
  ghost for two-tap placing.
- `ui/icons.ts`: eight icons. `net/remote.ts`: no glide across big jumps.
- `docs/map-format.md`, `README.md`: the new kinds and settings.

## 4. Order of work

1. Refactors 1a + 1b together (typecheck, ride a map with every old kind:
   platforms carry, ferris, slot wheel, balls pop, missiles burst on objects).
2. 1c fields + zerog + wind.
3. bumper, belt, seesaw (parts only).
4. 1d touches + tele + 1e two-tap placing + 1f ghost snap.
5. pad (claims) and cannon (hold/fire).
6. Docs, icons, versus weights; review.

## 5. Risks

- Mover rework touches every contact: verify existing objects feel the same
  (platform carry, gate crush, slot wheel notches).
- Fields change gravity per point: hover pads still use `ride.gScale` for
  their load; a hover vehicle in a bubble floats a little higher. Acceptable.
- Cannon hold bypasses `step`: hazards still run (prepareStep) so a missile
  can still hit you in a cannon (hurt → crash → let go).
- Launch pad shared via claims: in versus drawing (local epoch) it only fires
  for you, like trap lines.

## 6. Revisions after review

Two reviews (structure; physics and multiplayer) changed the plan as follows.
Where this section and the ones above disagree, this one holds.

### Structure
- **Parts' motion.** Parts are matched per object (count checked; a
  mismatch gives zero motion), never across the whole list. A part can carry
  an explicit velocity (tennis balls: their path's next step), and kinds that
  never move (spike, bumper, belt, launcher bases, cannon base) skip the t0
  pass. `parts()` has no side effects: tags (ball pops, pad triggers, bumper
  hits) are registered in the t1 pass only. Options are positional, nothing
  is allocated per call, and the emitter can return true to stop early
  (hitsObject's first hit). Near-box culling happens per object, after
  matching.
- **One "how far it reaches" radius.** `OBJ_INFO[k].ext(o)` (radius round a)
  replaces `DRAW.r` and the hand-made radius in `hittables()`, and culls whole
  objects in `prepareStep` before their parts are worked out.
- **Leaf modules against cycles.** `track/geom.ts` holds the primitives
  (`slabEnds`, `launchDir`, `muzzle`, `ring`, `len`, pingPong, …; re-exported from
  objects.ts so existing imports keep working); `track/gadgets.ts` imports only
  geom and objProps. `game/clock.ts` holds the step and scene clocks
  (`sceneTau`, `drawTau`, the ride's offset, the shared step clock), so
  game/gadgets.ts doesn't need hazards or ride. render/gadgets.ts imports only
  dom, camera and track, like render/gate.ts.
- **Contact** gains `kick` (from the mover) and `belt` (touched a belt), and the
  dead-centre back-out and crush test use the blended per-end motion.
- **Fields** are built once per objVersion/contentVersion (they are static in
  τ) and culled per step. Tennis-ball paths ignore fields (said in the docs).
- **Touch table**: in game/touches.ts; each kind gives its touch points (a
  two-way teleporter has two), and the loop stops after a teleport.
- **Two-tap placing** stays (it's the phone and versus answer), and the second
  tap bypasses `objFrom`'s tap shape. Auto-panning near the screen edge while
  dragging a handle is left for later.
- **Drawing hooks**: `Drawing.rest?` (held still while selected: pendulum,
  swing, seesaw) and `Drawing.sel?` (missile lock ring, teleporter's dotted
  link, a field's outline) replace the kind checks in render/objects.ts and
  render/selection.ts.
- **Knob per object**: `ObjInfo.knob` may be a function of the object (a round
  bumper has none).
- **Teleporter dist2** is the nearer portal, and its `reach` is both portals,
  not the line between them.
- **Fell off the world**: the bounds used include every object's two points,
  so a teleporter exit or a cannon far from the lines isn't "lost".

### Physics and multiplayer
- **Tunnelling limits.** Every mover's surface stays under ~1400 px/s
  (6 px a step, under the smallest point's radius + thickness): the seesaw's
  flip time is lengthened if its tip would go faster; the pad's speed tops out
  at 1200 px/s.
- **Bumper** kicks the whole ride once (`addVelocity` along the contact normal,
  the way `hurt` throws), from a touch handler, deduped with a 0.2 s cooldown
  per bumper; the mover is `soft`: a head that touches it doesn't crash.
- **Conveyor**: belt contacts use a stronger pull (scaled to the belt's speed,
  so a fast belt grips within ~0.3 s). Hover vehicles don't ride on movers
  (true today for platforms too).
- **Step clock**: one shared clock for the step (`stepClock.now`, ms) that
  runs on by DT per step and only re-anchors to `sharedNow()` after more than
  20 ms of drift; trap lines and pads both use it. While riding, pads are
  drawn at that clock blended by alpha, like `drawTau`.
- **Pad and triggered seesaw keys** carry their cycle length:
  `l:<obj>@<ms>`, so every client agrees how long one lasts. A later claim
  that lands earlier moves the timeline (accepted, as with traps).
- **Seesaw "animation off"** becomes `mode`: `auto` (flips on its own) or
  `touch` (rests at one side until someone rides onto it, then flips, holds,
  and flips back: shared through the same `l:` claims as the pad). It throws
  what's on the side that rises.
- **Teleporter**: sends our pose straight after (so claims near the exit are
  believed), snaps the camera, lifts the ride clear of lines at the exit,
  clears the onion trail. Safe spots are kept (a crash just after puts you
  back before the entry).
- **Force fields and gravity readers**: each step the ride gets an effective
  gravity share (mass-weighted over its points), used by hover load, hill
  power and an airborne jump instead of `gScale` alone.
- **Cannon hold** (instead of `step`): positions from the vehicle's rest
  shape (`createRide`'s layout turned to the aim, facing chosen from which
  side the aim points, so it is never upside down), x = ox = px, foot and
  contact cleared, ride time advances, no safe spots, no buffered jump
  (`jumpAt` cleared on entry). Fire puts it at the muzzle with px = x, sends
  the pose, ignores that cannon for 0.6 s. A crash while held lets go that step.

## 7. Second round: looks, catapult pad, multiplayer

**Catapult.** A mode of the launch pad rather than a new kind (`mode: flip`):
a paddle `w` long hinged at a, resting at `tilt`, whose free end swings up
through `swing`. It reuses the pad's whole cycle by measuring both modes in
`out` px of the working edge (`padStroke`: the spring's stroke, or the tip's
arc `swing·w`), so the trigger claim, the delay, `padV`'s speed cap and the
timing stay one code path. The paddle is one moving segment: the per-end
motion matching gives the hinge no speed and the tip full speed, so where a
rider sits on it decides how hard it throws.

**Multiplayer.** What is shared, and how little goes over the network:

| gadget | how everyone agrees | sent |
|---|---|---|
| bubble, wind, belt | fixed fields and surfaces | nothing (the object) |
| seesaw (auto), cannon sweep | closed forms of the shared τ | nothing |
| pad, seesaw (touch) | one claim `l:<id>@<cycle ms>` when set off | one claim per throw |
| bumper | the kick is to our own ride; its flash for others' hits comes from their poses | nothing |
| cannon | being in it is our ride's state; our pose carries the cannon's id (`n`) while we're in it, and others draw our head in its mouth instead of our vehicle | the cannon id in the pose, only while in it |
| teleporter | our pose jumps (ghosts snap, net/remote.ts); its puffs | one `blast` per end |
| cannon shot | our pose; its puff | one `blast` |

Others' effects are derived in render/gadgets.ts from `others` (their pose
centres, filled by render/scene.ts each frame).
