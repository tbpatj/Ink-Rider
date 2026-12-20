# Plan: jump, collectables, usable items, new objects, content filters

## What we're building

1. **Jump.** A small hop off whatever you are standing on. Desktop: Space. Touch: a button above and between ◀ ▶, making a triangle like the gas/brake/turn cluster.
2. **Collectables** (picked up by riding through them, act at once on you):
   - **Taco:** invincible to crashes for a few seconds (head hits, spikes, lasers, bombs still knock you, but you don't come off).
   - **Coin:** bonus points, versus only (hidden and inert elsewhere).
   - **Zero-G:** no gravity for a few seconds. The camera keeps the orientation it had.
   - **Reverse:** controls reversed for a few seconds (a bad one).
3. **Usable items** (picked up from item pickups on the track, held one at a time, used by tapping the canvas / clicking, or E on the keyboard aimed forward):
   - **Bomb:** dropped where you are, a rolling physics ball with a ~5 s fuse that flashes faster as it nears. At the fuse: everyone near is launched away. Running into it: it blows at once and the rider who hit it crashes and is launched.
   - **Laser:** a fast bolt toward where you tapped; crashes whoever it hits; stops at lines.
   - **Zero-G blast:** a bolt that gives whoever it hits Zero-G. One shot.
   - **Freeze:** a bolt; whoever it hits freezes: speed bleeds away fast, even in the air, and no controls for a moment.
   - **Boost:** a burst of speed the way you face.
   - **Super jump:** a big jump (works in the air too).
4. **New objects:**
   - **Swing platform:** a rideable platform hanging from a pivot on two ropes, swinging, staying level.
   - **Missile launcher:** fires a pair of missiles every few seconds. They fly straight and burst after a set range, unless they pass close to a rider: then they lock on and home while that rider stays in range.
   - **Ferris wheel:** a slowly turning wheel whose level gondolas you can ride.
   - **Slot wheel:** a solid spinning disc with round notches cut into its rim, so the notches open and close gaps as it turns.
   - **Mine:** blows up whoever touches it (crash + launch). Once it has gone off it's gone for good (the rest of the race, every later versus round).
5. **Content filters** (host options, race and versus): one "Usable items" on/off switch, plus a "⋯" that opens a grid of every line type, object, collectable and item to tick off. Anything switched off is taken out of the map when it loads (lines of a disabled type become plain track), never rolled in versus, and never placeable.

## Where we are (what the code already gives us)

- `track/objects.ts`: objects are track data, `[id, by, kind, x1, y1, x2, y2]`, motion a closed form of a shared clock τ. One `obj` message per placement, `erase` removes, `objs` from the host for joiners.
- `game/hazards.ts`: before every physics step, puts each nearby object into `movers` (thick segments and balls with per-step velocity). Physics (`physics/body.ts`) collides with them, reports `kill`, and pops tagged balls.
- `render/objects.ts`: draws each kind; ghost while placing.
- `editor.ts`: object distance (erase), flag clearance (placing), `placeObj`.
- Rider interactions are local: each client simulates only its own rider against everything; others are ghosts from poses.
- WASD already drive (W gas, S brake, A/D lean). Space is play/pause (free draw) and respawn (race).

The kind-specific code is spread over four `switch (o.kind)` statements (hazards, render, editor ×2). Adding 5 object kinds + 10 pickup kinds to that shape would be ~60 more cases. So the first stage is a refactor.

## Stage 1: refactor foundations (behaviour unchanged)

### 1a. Object kinds as data, one definition per layer

Keep the layering rule (track/physics never touch the DOM), so one kind is described in three typed tables, each `Record<ObjKind, ...>` so TypeScript refuses a kind that a layer forgot:

- `track/objects.ts` `OBJ_INFO[kind]`: `name`, `how`, `cat: 'object' | 'collectable' | 'item'`, drag limits, `tap`, `icon`, and geometry used by the editor: `reach(o): Vec[]` (where its parts can go, for flag clearance; today's ad-hoc pendulum/gate/platform code) and `dist2(o, x, y)` (for erase). Moving parts stay as closed-form helpers in the same file (`platAt`, `pendAt`, new `swingAt`, `wheelAngle`, …).
- `game/hazards.ts` `MOVERS[kind](o, t0, t1, out)`: pushes this step's movers. Replaces the switch in `prepareStep`.
- `render/objects.ts` `DRAW[kind]`: `{ draw(o, t, ride), ghost?(o), r }` (r = how far it reaches, for culling). Replaces `drawObj` and the culling radii.

`editor.objDist2` and `objBlocked` become generic over `OBJ_INFO`.

### 1b. Pickups are objects

Collectables and item pickups are ordinary objects of category `collectable` / `item` (a tap, one point). Their entries in `OBJ_INFO` are generated from two small registries, so adding a collectable or item is one line:

- `game/effects.ts` `COLLECTABLES: Record<CollectId, { name, tip, icon, apply(ctx) }>` (taco, coin, zerog, reverse).
- `game/items.ts` `ITEMS: Record<ItemId, { name, tip, icon, aim: boolean, use(ctx, aim) }>` (bomb, laser, zgblast, freeze, boost, superjump).
- Kinds on the wire: `c-taco`, `i-bomb`, … (prefix keeps the id space flat and readable).

That gets sync, erase, clear, `need`/`objs`, placement, the free-draw object tool and versus rolls for free.

### 1c. Caps and chunking

`MAX_OBJS` 40 → 300 and `MAX_OBJS_EACH` 10 → 60 (coins and pickups make maps need more), `MAP_OWNER` exempt from the per-author cap. `sendState` sends objects in chunks under the 16 KB limit (it is one message today). `parseObj` cap per message stays 50.

### 1d. Objects in map files

`mapFormat.ts`: export `objs: [[id, kind, x1, y1, x2, y2], ...]`, import them as `by: MAP_OWNER` (or the loader, for the map card). `putMapOnTrack` adds them. The map card's "Load for everyone" sends them as `obj` chunks after the lines. Old maps have none; old clients ignore the field.

### 1e. Physics knobs on the ride (physics stays pure)

New fields on `Ride`, set by game code before each step, read by `step`:

- `gScale` (1; 0 in zero-G): multiplies gravity in the integrate step only, so `gx/gy` (and the camera's turn) keep their last value.
- `damp` (0; ~0.02 frozen): extra share of velocity lost per step, all points, air included.
- `grounded` (out): a ground point (wheel/skid) had a contact this step, or a hover pad was held.
- `impulse(b, vx, vy)` and `impulseFrom(b, x, y, k, r)`: add velocity to every point (Verlet: shift `ox/oy`). Explosions, boost, jumps use these.
- `jump(b, speed)`: impulse along the average normal of this step's ground contacts (so you hop off a slope or a loop the way it faces); with no contact, against gravity.

### 1f. Effects on the ride

`game/effects.ts`: `FX: Record<FxId, { name, dur, color, icon }>` for `invincible`, `zerog`, `reverse`, `frozen`. Active effects live on `game.fx: Map<FxId, until>` in ride time (`ride.t`, so they pause with the ride), cleared on spawn. `applyFx(ride)` runs before each step: sets `gScale`/`damp`; ride.ts swaps the controls when reversed (left↔right, gas↔brake) and blocks them while frozen; `onHeadHit`/kill is ignored while invincible.

Others see it: the pose gets `f` (bitmask of effects), drawn as an outline round the rider, ghosts too (their colours mixed). Four bits up, `f` also marks the effects in their last 1.2 s, whose colour blinks out of the outline. Old clients ignore it.

### 1g. Content filters (host options)

- `VsOpts` and `RaceOpts` get `items: boolean` (default on) and `off: string[]` (content ids: `l:b` for a line type, else an object kind). Sanitized: known ids only, unique, capped.
- `mode/content.ts`: `enabled(id, opts)`, `filterTrack(opts)`: removes disabled objects/pickups (all `item` pickups when `items` is off) and retypes disabled line types to plain track, here only (every client runs it on the same map, like the map itself). Runs after a versus/race map is put down, and whenever a late joiner's objects arrive in versus/race.
- Versus `ITEM_TABLE` is built from the registries (weights in `OBJ_INFO`/`LINE_TYPES`), filtered by `enabled`.
- UI (`ui/contentDialog.ts`): a card with four sections (Line types, Objects, Collectables, Items), each a grid of icon tiles that toggle. Opened from a row in the versus Settings panel and a row on the race map screen ("Items: On · ⋯ Choose…"). Host-only clicks; everyone sees the same, as with the other options (it goes in `menu.o` / `menu.r`).

## Stage 2: jump

- `game.keys.jump` is an edge, not a hold: pressing queues a jump for up to 120 ms (a press just before landing still hops). `simulate` calls `jump(ride, HOP)` in the first step with `grounded`, then clears it. Not while crashed, frozen, or on the sled.
- **Keys:** Space jumps while riding. Space still starts the ride when parked or over (crashed/finished), and still respawns in a race. Pause moves to **P** (help text, titles and the banner wording updated).
- **Touch:** `#touch .lr` becomes a grid: ▲-ish jump button centred above ◀ ▶ (same triangle style as the right-hand cluster).

## Stage 3: collectables, held item, using it

- `game/pickups.ts`, each physics step: any rider point within reach of a pickup takes it. Taken pickups are per ride, local (like popped balls): `taken: Map<id, rideTime>`; they come back for you after 8 s. Coins: once per round, only in versus, and the client sends `coin {r}`; the host adds a point per coin to the round's points in `scoreRound`. Item pickups only when your hands are free.
- `game.held: ItemId | null`. HUD chip (bottom, by the touch controls / ride bar) with its icon and "tap to use"; effect chips with countdown rings.
- **Using:** canvas `pointerdown` while riding (not paused, not over, `rules.ride !== 'off'`) with an item held → use it aimed at the world point, and do nothing else with that press (no draw). E uses it aimed the way you face. The touch buttons are outside the canvas, so they don't use items.

## Stage 4: weapons (game/weapons.ts)

Everything is local-authoritative, as with hazards: each client simulates shots and bombs in fixed steps, and checks them against its own rider only.

- **Bolts** (laser, zero-G blast, freeze): `fire {id, w, x, y, dx, dy}`. Straight, 1800 px/s, at most 1 s, stopped at the first solid line (ray cast once at fire time against the static track via `near`, re-checked if `segVersion` moved). Each step, a swept segment-vs-point test against our ride's points (skipping the shooter's own ride for the first 0.15 s). On a hit: apply the effect (crash+knock / zero-G / frozen), send `hit {id}` so everyone stops drawing it.
- **Bombs:** `bomb {id, x, y, vx, vy}`. A small Verlet ball (r 9) against the lines with bounce and rolling friction, simulated from its own age in fixed DT (so every client agrees on a static track). Fuse 5 s; flashes faster as it nears. At the fuse each client checks its own ride: within 160 px, launched away (stronger nearer). Touching it (after a 0.4 s arming delay for the dropper): `boom {id}`: it blows at once for everyone; the toucher crashes (unless invincible) and is launched.
- Messages are transient: no state for late joiners. Bounded: at most 8 live shots/bombs per player.

## Stage 5: new objects

All closed-form in τ (except missiles after lock-on), via the per-kind tables from 1a.

- **Swing platform** (`swing`): pivot a, rope to b (length 80–260). Platform centre = pivot + L(sin θ, cos θ), θ = A·sin(2πτ/T), platform stays level (width 130). One segment mover per step with its displacement (riders are carried by the existing GRIP rule).
- **Ferris wheel** (`ferris`): centre a, radius from the drag (120–260), 6 gondolas, ω = 0.35 rad/s. Each gondola: a short level platform hanging under its spoke end. Spokes and rim drawn only (not solid).
- **Slot wheel** (`slotdisc`): centre a, radius from the drag (80–200), 4 round notches (radius 0.35 R) cut from the rim, ω = 0.6 rad/s. Collision outline: the disc's boundary as ~48 short segment movers (arcs of the rim between notches, and the notch arcs), each with its own per-step velocity. A point deep inside the disc is pushed out of the nearest outline segment (crush rule as today).
- **Missile launcher** (`missile`): at a, aiming at b. Every 4 s a pair 0.25 s apart, 380 px/s, range 900 px (or to the first line on the straight path). Straight in closed form until one passes within 170 px of *our* rider; from then on it's integrated per step for our ride (turn rate 3 rad/s) while we stay within 320 px. Hits a line: bursts; hits us: crash + knock. Per-ride state like popped balls. Others see the straight path (local interactions, as before).
- **Mine** (`mine`): a small static disc. Touching it: crash + launch, and it's removed for everyone with `boom {id}` (an object id) → `removeObj`. Since objects persist across versus rounds and a race's track is the race, "gone for good" falls out.

Ammo for new icons: SVGs in `ui/icons.ts` for every new kind; the object menu groups by category with each kind's own icon.

## Messages (new)

```
fire  {id, w, x, y, dx, dy}   a bolt (w: laser | zgblast | freeze)
hit   {id}                    a bolt hit its target: stop drawing it
bomb  {id, x, y, vx, vy}      a bomb dropped
boom  {id}                    a bomb or mine went off now (a mine is removed)
coin  {r}                     versus: picked up a coin this round
pose  {..., f}                plus active effects, a bitmask
menu  o.items, o.off, r.items, r.off   content filters
```

## Stages to build, in order

1. 1a–1c refactor (typecheck, ride every existing object in free draw: no change).
2. 1d objects in maps; 1e physics knobs; 1f effects.
3. Jump (2).
4. Pickups, collectables, held item, use input (3).
5. Weapons (4).
6. Content filters (1g) — after 3–5 so the grid lists real things.
7. New objects (5).
8. Docs, protocol comment in index.html, README; two-tab test; build.

## Open questions decided here

- Pickups respawn per rider after 8 s (coins: once per round). Everyone can grab them; it's fair and needs no messages.
- Projectiles start when received (no clock sync): ~50–100 ms shift only for the shooter's view.
- Items work in free draw too (it's the sandbox where maps are made).

## Revisions after review

Two subagents reviewed this plan against the code: one for architecture and netcode, one for physics, feel and input. Adopted:

**Structure**
- **Layering:** pickup data (ids, names, tips, icon keys, roll weights, aim) lives in pure `track/pickups.ts`; `OBJ_INFO` is built from it there. Game code holds only behaviour (`Record<CollectId, apply>`, `Record<ItemId, use>`). Icons are string keys, resolved in `ui/`.
- **Content filters are non-destructive.** `track/content.ts` holds the active disabled set (set from the match's options when versus/race starts, cleared when it stops). Physics treats a disabled line type as plain track, the renderer draws it so, and hazards/pickups/rendering skip disabled kinds. Nothing on the track changes, so there's nothing to re-run when objects arrive late and nothing to undo on a custom map. Placing and rolling check it too.
- The content data model and sanitizers (`items`, `off` in both option sanitizers) come early, with the UI later.

**Netcode**
- **Mines:** `boom {id}` only removes an existing `mine`. Every client keeps `gone` (mine ids that went off) and sends it in the `vs`/`race` wire as `g`; `putMapOnTrack` skips them, so late joiners and fetched maps don't bring mines back. Reset on a new match/race. Bombs use their own message, `bboom`.
- **Coins:** `coin {r, id}`; every client keeps `vs.coins: Map<player, Set<objId>>` (so a new host has it), accepting only: this round, a round player, race phase after go, a real coin object, not already counted. `scoreRound` adds them. Cleared at each draw phase.
- `stopVersus` also removes map objects; a custom versus map turns objects into map objects too.
- **Loading a map for everyone:** objects travel in the `load` chunks (after the lines, since the first chunk clears), stored as the sender's, without the per-player cap.
- **Caps:** map objects (`MAP_OWNER`) up to 400; players' objects 60 each; total 600. `importMap` rejects maps past the cap. `sendState` sends objects ≤ 50 per message, after the lines, and in versus only drawn ones.
- `poseChanged` compares `f`; `onPose` parses it.
- **Receivers** validate shots: a known weapon, finite and normalised direction, ≤ 8 live per sender, and in versus/race only from a rider who's racing.
- **Bombs** ignore movers (the lines alone keep every client's bomb in step).
- New rules fields go into `FREE`. `game.held`, effects and taken pickups are cleared on spawn and on every screen/match/round change.

**Physics and feel**
- **Slot wheel:** a new `disc` mover with an analytic signed distance (`max(|p−c| − R, −min(|p−nᵢ| − rₙ))`), so the push always points out even from deep inside, and each contact's velocity is `ω × (q − c)`. The notches are 50 px, R from 150 to 240. **Crush rule (all movers):** only when the point also touched a static line that pass.
- **Hover:** the cushion's load scales with `gScale` (no drifting off in zero-G), and held pads feed the jump normal.
- **Jump:** 300 px/s (~45 px hop); super jump 800 px/s. Applied between steps by shifting `ox/oy` on every point (no spin). Buffer 120 ms before landing, coyote time 80 ms after leaving the ground. Allowed on the sled too (touch shows just the jump button for it).
- **Space:** jumps only while the ride is running and not over; otherwise it's `togglePlay` as before. It won't respawn within 500 ms of a crash, so mashing jump doesn't skip the crash. P pauses. Every text that names Space is updated.
- **Launches:** one velocity for the whole body from its centre of mass, clamped to MAX_V, applied after `crash()` (so the ragdoll flies too). Bomb 700–1300 px/s by distance; mine and a touched bomb 1100.
- **Taco and crushes:** crushes still crash (otherwise the point is forced through the line).
- **Reverse:** builds a separate per-step `Controls`; `game.keys` is never swapped.
- **Freeze:** damping is applied to the velocity before gravity in the integrate step.
- **Zero-G:** gravity lines do nothing while it lasts, so the camera holds.
- **Bombs** drop behind the rear wheel with 0.3× the rider's speed. **Bolts** never hit their shooter and add the shooter's speed.
- **Missiles:** each player effectively has their own (local homing); a burst on you sends `mboom {id, k, x, y}` so others see the explosion.
- **Using items:** when drawing isn't allowed (versus/race riding), use on pointerdown with the left button. In free draw, use on a *tap* (pointerup, < 8 px, < 250 ms, one finger, draw/line/pan tool) so strokes still draw. An item tap never stops the camera following. E aims along the vehicle's facing (wheel to wheel × dir).
- **Swing platform / gondolas:** thickness 7; ropes and spokes not solid; the ferris wheel's lowest gondola clears the ground under its centre.
- **Help text:** P pause, Space jump, E item.

Not adopted: restricting `erase` to the author (versus deliberately lets anyone erase an object for a full ink bar).

## As built

- Everything above is in, with these differences:
  - The ferris wheel's lowest gondola is not kept clear of the ground: place
    it with room under it (the placement tap offset lifts it 160 px).
  - Filters never touch the map: what's off rides as plain track or sits
    inert, and comes back when the filter does.
  - The filter grid is its own screen (`versus:content`, `race:content`),
    reached from versus Settings or the race map screen, so everyone sees the
    host choose, like the other menus.
  - The object menu is split into Objects, Collectables and Usable items and
    hides what the match switched off.
  - On a sled (no steering) the touch controls show just the jump button.
  - A mine that goes off is hidden, not removed: for the rest of a race or
    versus match (`goneObjs`, carried as `g`), or for respawnMs() in free
    draw. So a custom versus map, or a free-draw track, has its mines back
    afterwards.
  - Claims about others are checked against the sender's last pose: `boom`
    (a mine near them), `hit` (a bolt's path near them) and `bboom` (a bomb
    near them). A `load`'s objects count against a budget of a map's worth
    from its `first` chunk.
  - Pickup respawn is a track setting (`flags.o.respawn`, seconds or null)
    that a mode can override (`rules.respawn`); versus sets null, so each
    pickup is there once a round. Mines in free draw follow it too.
  - Versus's item button grants one of three things (`VsGrant`): lines, an
    object to place, or a usable item straight into your hands (you're
    ready). Held items carry over rounds; hands empty on a new screen, match
    or race.
  - Ferris and slot wheels turn clockwise when dragged out to the right (or
    tapped), anticlockwise when dragged left. Slot notches are 72 px or a
    third of the radius.
  - A crash from a blast throws the rider harder than the vehicle, so they part.
