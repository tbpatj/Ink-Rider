# Plan: items, hazards, honey and trap lines, and the replace tool

## What we're building

1. **Two line types**, in Free draw and as versus items:
   - **Honey:** slows riders down.
   - **Trap:** crumbles away under a rider shortly after they touch it. It comes back each round and when that rider respawns.
2. **Replace tool**, in Free draw and versus. Tap near a line to turn it into the current line type; drag to keep converting lines near the pointer, each once per drag. In versus this spends ink equal to the line's length, and nothing if the line is already that type. Map lines can be replaced in versus too (they still can't be erased), and the new type reaches late joiners with the match state.
3. **Versus items.** During the drawing phase, if your ink is untouched, an item button appears at the bottom. Tapping it rolls one item for this round:
   - **A line type** (boost, sticky, gravity, bouncy, honey, trap). Everything you draw or replace this round is that type, and your toolbar shows it.
   - **An object.** The drawing tools and ink bar are replaced by an object bar ("Pendulum · tap where the ball hangs"). You place it on the track, and placing it counts as Ready. The objects:
     - **Pendulum:** a ball on a rod that swings by itself and knocks riders.
     - **Spikes:** a strip that crashes you on touch.
     - **Moving platform:** a short platform going back and forth between two points; you can ride it.
     - **Gate:** a bar that rises and drops on an interval.
     - **Tennis-ball launcher:** fires balls on an interval; they vanish on hitting the track or leaving the world.
4. **Objects stay with the track** from round to round, like lines.

## How objects stay in sync (research summary)

Platforms driven by a shared clock, not by streamed positions, are the standard answer for this. One placement message per object is the only traffic. (Sources: forum threads on deterministic, time-driven moving platforms in Unreal and Unity; the full findings are in the research section below.)

- **Placement:** one message per object, `obj {o:[[id, by, kind, x, y, ...params]]}`, sent once. Late joiners get every object in the `need` reply. Removal reuses `erase {ids}`. `clear`, `wipe` and map building remove them too.
- **Time-driven motion:** every moving object is a pure function of a shared clock τ:
  - pendulum angle = A·sin(2πτ/T)
  - platform position = ping-pong between A and B
  - gate height = an eased open/shut on a period
  - launcher fires its k-th ball at τ = k·interval

  Nothing about their motion is ever sent.
- **τ, the shared clock:**
  - During the race it is seconds since "go", which every client already has (the host sends "go in N ms").
  - Our own physics uses the ride's own clock (`ride.t`, which in a race counts from "go" and advances exactly one step at a time), so collisions are deterministic per step.
  - Drawing uses the same clock, so what you see is what you hit.
  - Spectators and the drawing phase use the wall clock since "go" (or since the round began).
- **Tennis balls:** each ball is simulated in fixed 1/240 s steps from its launch, against the static track (the track doesn't change during a race). Every client gets the same flight without messages.
- **Rider interactions are local.** Each client only simulates its own rider against the objects. A ball that hits *you* vanishes for you; others still see it fly on. Others' riders stay ghosts from their poses, as today. All riders face identical hazards, which is the point.
- **Clock skew** of a few tens of ms between clients only shifts what *others* see. Each rider's own run is exactly consistent with their own physics.

## Physics hooks (keep physics pure: no game imports)

`physics/world.ts` exports a `world` object that `ride.ts` fills before each step:
- `movers: Mover[]`: this step's moving solids. Segments carry their per-step displacement; balls carry their per-step velocity. Each can be flagged `kill` (spikes) or `pop` (a tennis ball, which vanishes after a hit).
- `gone(seg) → boolean`: trap lines this ride has crumbled.
- `touched(seg)`: a trap was touched (starts its crumble timer).
- `onPop(id)`: a tennis ball hit us.

Changes in `body.ts`:
- `collide(p)` skips gone traps, reports trap touches, flags honey contact, then collides with `world.movers`.
- A contact against a mover records the mover's per-step velocity `(mx, my)`. The contact response works on velocity *relative* to the mover, then adds it back: `ox = x − (n·vn + t·vt + m)`. A rider on a platform is carried, and a swinging ball knocks you with its own speed. Static contacts have m = 0, so nothing changes for them.
- Balls are bouncy, so a hit pops you off.
- Spikes: touching a `kill` mover calls `onHeadHit` (crash), even if it isn't the head.
- Honey: rolling or rubbing along it loses `HONEY` of the tangential speed per step.

## Line types

- **Honey** (`h`): dark gold with drip marks. **Trap** (`t`): stone-grey, dashed.
- Both are added to `LINE_TYPES`, `TYPE_ORDER` (the Free draw picker and the T key), `DRAW_ORDER` and the wire. Old clients treat an unknown type as plain track: `parseSeg` already falls back to `n`.

## Replace tool

- **`editor.replaceAt(x, y, done)`:** for each line within reach that isn't in `done` (the drag's set) and isn't the target type:
  - In versus, skip map lines, and skip lines longer than the ink left.
  - Otherwise spend ink for the line's length, put back the same segment (same id and author) with the new type, and queue it in `editor.pending`. The next flush sends it as an ordinary `add`, which replaces a line with the same id everywhere. No new message type.
- **Tap:** only the nearest line. **Drag:** every line within reach as you go.
- **The type** is `rules.forceType ?? (rules.lineTypes ? editor.lineType : 'n')`. In versus without a line item, replacing turns lines back to plain track, which undoes someone's honey (counterplay).
- **Toolbar:** a replace button (key 6) next to erase.

## Versus item flow

- **`vs.item`** is null, a line type, or an object kind, plus whether it has been placed.
- **The item button** shows during the drawing phase for round players, while ink is untouched and nothing has been rolled this round. The roll is local and random, from a weighted table.
- **Line item:** `rules.forceType = type`; the toolbar shows a chip of that colour in place of the type button.
- **Object item:** `rules.draw = false` and `rules.place = kind`. The canvas input switches to placing:
  - tap: pendulum pivot, gate foot, launcher
  - drag: spike strip, platform path, launcher aim
  - Placement is refused within 150 px of the start flag, and drags are capped in length. A ghost preview follows the pointer.
  - Placing sends `obj`, marks the item placed, and sends `ready`.

## Stages

1. **Honey and trap lines, and the physics hooks** (`world.ts`, `collide` changes, trap state per ride, reset on spawn). Free draw can test both at once.
2. **Replace tool** (editor, toolbar, keyboard, canvas input), with the ink cost and the versus rules.
3. **Objects:**
   - `track/objects.ts`: kinds, wire format, `shapesAt(τ)`
   - `track/balls.ts`: the deterministic tennis-ball simulation
   - `render/objects.ts`
   - the `obj` message, `need`/`clear`/`wipe` handling, and filling `world.movers` per step
4. **Item button and placement UI** (versus UI, rules `forceType`/`place`, placement input and preview).
5. **Test with two tabs and rebuild.**

## Research findings

My own searches and a research subagent agree.

- **Hazards are track data, driven by a shared clock.** One small parameter record per object. Each is a closed-form function of race time, so nothing is integrated and nothing can drift. Lockstep and host streaming are unnecessary here.
- **Interactions are local.** Each client is authoritative for its own rider; the pose stream already shows the result to everyone else. Ultimate Chicken Horse computes blocks and projectiles locally the same way, and accepts that a ghost may look like it dodged something.
- **Evaluate at the physics step time**, not render time. Hazards are then always right after a stall; only our own rider loses steps.
- **Don't rely on bit-identical floats across browsers.** Closed forms plus local-only interactions mean tiny differences never accumulate.
- **Tennis balls:** use a seeded PRNG if any randomness is needed, never `Math.random`. Precompute each ball's lifetime, i.e. the parabola against the static track, once per race. A ball exists only while its age is between 0 and that lifetime.
- **Trap lines:** crumbling per rider is the simplest fair option, so no message is needed.
- **Verlet with kinematic movers:**
  - Moving both the position and the previous position teleports a point. Moving only the position gives it velocity.
  - On a platform, take the velocity relative to the mover's per-step displacement, apply friction and bounce to that, then add the displacement back: `prev = pos − (d + v_rel')`.
  - The ball is a kinematic circle of infinite mass, with its velocity from the closed form's derivative.
  - Crushing (a gate closing on a rider against the track) should crash the rider rather than letting the constraints explode.
- **Sources:**
  - [UCH: blocks and projectiles calculated locally](https://cleverendeavourgames.freshdesk.com/support/solutions/articles/32000029006-why-do-some-online-players-seem-invincible-)
  - [Gaffer: floating point determinism](https://gafferongames.com/post/floating_point_determinism)
  - [Gaffer: deterministic lockstep](https://gafferongames.com/post/deterministic_lockstep/)
  - [Müller et al., Position Based Dynamics](https://alecjacobson.com/seminar/mueller-et-al-2007.pdf)
  - [Unreal forum: time-driven platforms](https://forums.unrealengine.com/t/how-to-sync-moving-platforms-in-multiplayer/2523064)
  - [Unity: moving platforms](https://docs.unity3d.com/Packages/com.unity.charactercontroller@1.2/manual/moving-platforms.html)

## Revisions after review

A limited-context subagent reviewed the plan against the code. Adopted:

**Must fix (P1):**
- **The item survives rule resets.** `setRules` resets to `FREE`, and the flyover re-applies rules captured before a roll. So the item lives only in `vs.item`, and `drawingRules()` builds `forceType` and `place` from it every time (enter phase, end of flyover, after the roll). Both fields are added to `FREE`.
- **Replace sends `retype {ids, t}`.** It changes only segments that still exist, so it can never bring back a line someone erased meanwhile (as a re-sent `add` would). It's smaller, and old clients ignore it.
- **Clearing the track clears objects too.** One `clearTrack()` clears lines and objects everywhere `clearSegs` was called (map build, lobby, map dialog, clear all, `wipe`, first load). `erase` removes object ids too, and `clear` removes the author's objects. Objects ride along in `need` and in the host's welcome state.
- **Trap state lives on the `Ride`:** `crumble: Map<Seg, number>` (time first touched). Each spawn gets a fresh map, and physics needs no hooks. `stick()` and `hover()` skip crumbled traps; `createRide`'s overlap check doesn't need to.
- **Spikes:** `Contact.kill` crashes the rider whatever point touched them. Vehicles that can't crash (the truck) are sent back to their checkpoint instead: `rules`, or free-draw behaviour, decides via an `onKill` hook in ride.ts.
- **Bouncy contacts** subtract the mover's velocity too.
- **Clocks:**
  - Physics evaluates hazards at `ride.t`.
  - Drawing uses `ride.t + alpha·DT` while our ride is stepping, and otherwise a scene clock: wall time since "go" in a race, or wall time in free draw and drawing phases.
  - Free draw: hazards keep moving while paused (wall clock), and the physics uses the same wall-clock base, so `ride.t` is not used there.
  - Concretely, `hazardClock()` in game code gives τ. The ride steps τ forward by DT per step from the value at spawn. In a race τ0 = `ride.t` (time since go); in free draw τ0 = wall time at spawn.
- **Tennis-ball paths** are cached per launcher against a track version counter bumped by add/remove/clear, and recomputed when it changes.

**Should (P2):**
- **One sampled path per launcher.** Ball k is at `path[(τ − t_k)/DT]`. Each ride keeps a set of the balls that popped on it.
- **Movers:**
  - capped speeds (platform ≤ 2.5 px per step)
  - 4 px thickness on moving segments
  - the push-out side chosen from the previous relative position
  - the deepest mover's velocity per contact, not a sum
  - a preallocated mover array updated in place, with a bounding-box prefilter per step
- **Crushing:** after the last pass, a point still deep in a mover crashes the rider.
- **Honey:**
  - Tangential drag on any contact, wheels included. Hover vehicles get it when the line under the pad is honey.
  - `HONEY = 0.006` per step (about 76% of speed lost per second while on it). Tuned by feel.
- **`parseObj` validation:** a list of allowed kinds, parameter limits, a cap of 40 objects in total and 8 per author, and `need` chunked like the line state. Objects are left out of map export for now.
- **Placement:**
  - Refused near the start, checkpoints and finish.
  - Objects can be erased freely in free draw. In versus, erasing one (anyone's) takes a full, untouched ink bar and uses all of it.
  - Free draw gets an Objects tool for testing, which is also how players place them there.

**Nice (P3):**
- **The item:** a pulsing item button, a reveal toast, and a chip next to the ink bar showing what you got.
- **Touch placing:** a ghost preview while the finger is down; placing happens on release; a second finger cancels.
- **Replace:**
  - Highlights the lines under the pointer that would change.
  - Shows a "not enough ink" toast when a line is too long for the ink left.
  - Uses `forceType` for its preview colour, as drawing does.
- **One roll per round,** remembered even through a reconnect.
- **Staging:** still spikes first, then the moving objects, then the launcher.

## Final stages

1. Honey and trap lines (physics, drawing, picker).
2. Replace tool and the `retype` message.
3. Objects:
   - 3a: the object store, `obj` sync and clearing, the physics mover hooks, spikes, and the free-draw object tool
   - 3b: platform, gate and pendulum
   - 3c: launcher
4. Versus item roll, the line-item chip, and object placement as Ready.
5. Test with two tabs; rebuild.

## As built (changes from testing)

- **Honey:** a per-step drag alone let the motor push through it, so honey also hard-drags above 160 px/s. It's applied after the motor.
- **Grip on movers:** a free-rolling bike on a sideways-moving platform stays put (realistic, but it plays badly). Contacts with a moving thing lose 8% of their relative speed along it per step, so platforms carry riders and the motor still drives.
- **Knocks:** the pendulum ball and tennis balls are not bouncy. With the bouncy pop they threw riders thousands of px; their own speed is enough to knock a rider over.
- **Flag clearance:** placement checks the whole reach of an object: the pendulum's full swing and the gate's raised bar.
- **Messages:** objects travel as `obj` (your own); the host relays a joiner's state as `objs {by, o}`.
