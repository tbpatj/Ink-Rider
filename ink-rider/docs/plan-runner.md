# Plan: the runner (a character you play on foot)

A stick figure who runs, jumps, slides and climbs over the same lines the
vehicles ride. The feel we want is Fancy Pants Adventures: quick to respond,
but with speed that builds, carries down slopes and takes you up and round
curves, walls and ceilings when the line is continuous.

## 0. What the references gave us

| From | Take | Leave |
|---|---|---|
| [SebLague 2DPlatformer](https://github.com/SebLague/2DPlatformer-Tutorial) (ground truth for the jump and walls) | Jump set by height and time to apex (4 heights, 0.4 s); three wall jumps (climb .375/.80, off .425/.35, leap .90/.85 of the jump speed); wall stick time 0.25 s; the same distance covered along a slope as on the flat | The box and world-up rays (no loops, no turned gravity); SmoothDamp to one speed, which eats momentum |
| [Ultimate-2D-Controller](https://github.com/Matthew-J-Spencer/Ultimate-2D-Controller) | Coyote time, jump buffer, extra gravity on an early release, a fall speed cap | MoveTowards the top speed (same problem); its free version has no slopes, walls or ledges |
| [SonicWorldsNext](https://github.com/Techokami/SonicWorldsNext) and the Sonic physics guide | One scalar ground speed along the surface; slope force on it; rolling weaker uphill, stronger downhill; slipping off steep ground when slow; input only accelerates below top speed | Four 90° sensor modes, layers, tile angles: ours is a continuous normal on two-sided lines |
| Celeste | Speed above the cap bleeds slowly; wall speed kept for a moment; forced direction after a wall jump; softer apex | Pixel nudging |
| N (closest-point circle against segments) | The solver: a circle, the closest point, push out, substeps of half a radius | No ground adhesion |
| Fancy Pants (interviews, players' notes; no code or numbers are public) | Ground faster than air; walls and ceilings only by running up a curve; down ducks, slides or rolls by speed; variable jump; animation and physics tuned together | |

Lines here are two-sided and solid with no layers, for the vehicles as well.
So a closed loop drawn across its own entrance blocks the way in; loops are
spirals, curls and half pipes. We keep that rule (no passing through lines).

## 1. The shape of it

The runner is one more `VehicleId` (`runner`), so picking, spawning,
checkpoints, races, versus, sync, pickups, cannons and teleporters treat it
like any ride. Its movement is its own code and never goes through the
wheels-and-sticks solver while it is on its feet.

```
src/character/
  tuning.ts      every number, px and seconds
  world.ts       what is solid near the body (lines and movers alike), circle and ray queries
  controller.ts  the state machine: one 1/240 s step
  ledge.ts       finding a ledge
  (animation: part 2, docs/plan-runner-anim.md)
```

**The points are the truth.** A `Ride` is points with a position and a last
position. The runner has three: left and right foot (0, 1; along the ground)
and head (2), joined by sticks, so `rideTouches`, `centre`, `facing`, 
flags, safe spots and the pose message work unchanged. New point kind `foot`
(counts as a ground kind, so safe spots and the name label work). Each step:

1. Read base, up and velocity from the points. A velocity that isn't the one
   we wrote is an **impulse** from outside (boost item, bumper, cannon, blast,
   superjump): added to the ground speed, or, if it lifts us off (> 60 px/s
   along the normal), it puts us in the air. A position that isn't ours is a
   **move** (teleporter, cannon): in the air with the points' velocity as it is, up eased from what it was.
2. Run the state for DT.
3. Write the three points, all with the same velocity, plus what the rest of
   the game reads: `groundT/gnx/gny` (superjump), `foot` on plain track (safe
   spots), `dir`, `gx/gy` (gravity lines), `touchT`, `t`, `gHere`; `settle` first (drawing blends from
   `px/py`), `damp` (freeze) applied to the speed, points written before `onHit`.

Hooks outside `src/character/` (all small):

- `physics/vehicles.ts`: the id, the def (`character: true`, `crash: false` as for the truck so `turnAround` only flips `dir`), kind `foot`.
- `physics/body.ts` `Ride`: one optional field `run` (the controller's state).
- `game/ride.ts` `simulate`: `if (ride.def.character && !ride.crashed) stepRunner(...) else step(...)`; `tryJump` hands the press to the runner; `turn()` does nothing for it.
- `physics/crash.ts`: a character's joints come from its drawn pose; feet 0/1 are tied to the ragdoll's feet, so it is one body.
- `game/effects.ts` `controlsFor`: reversed swaps only left/right for a character.
- Input: Space and Up/W (and ▲ on touch) jump, held for height; Down/S (▼) crouches, slides, rolls; ← → run. `Controls` gains `jump` (held): Space, Up/W and ▲ hold and release it, the press is queued once (not on key repeat).
- `cameraTarget`: the body's middle for a runner (the feet swing round as it turns).
- UI: name, icon, key help, touch labels, the picker's order.

A crash (spikes, mine, missile, laser, crush) is the same ragdoll as the
riders'; the head touching a line is not a crash for a runner.

## 2. Body and world queries

Height 58: a foot circle r 11 (centre 11 above the ground), a chest circle
r 9 at 31, a head circle r 8 at 50. Crouched, sliding, rolling: foot and a
head circle at 24 (top 32). All stacked along the body's `up`: the ground
normal on the ground, easing to against gravity in the air (12/s, turned
about the body's middle).

`world.gather(x, y, r)` once a step: unique solid lines near the body
(scenery, crumbled traps and switched-off types handled) and movers, into
reused arrays. Queries:

- `touching(x, y, reach)`: every surface nearer than reach: normal, distance,
  type, surface velocity (movers' blend, belts, disc spin).
- `sweep(x, y, r, dx, dy, max)`: **exact** first contact of a moving circle with
  every segment (its face, then its two ends), capsule (movers) and ball; the
  notched wheel by 2 px marching. Says whether it met a **face** or a **vertex**.
- `ray(...)`, `crosses(a, b)`.

Moving by exact sweeps means nothing thin is ever stepped over and there are
no substeps. Overlaps come only from movers, new lines and turning the body:

- each step starts by pushing out of overlaps (4 passes; still jammed: back to the
  last good spot, speed in off; the last good spot is forgotten on any outside move).
- after any turn of the body, if a line crosses foot → head or a circle overlaps by over 1 px:
  in the air the turn is not made this step; on the ground crouch, and if that
  doesn't clear it the move is undone and we stop.

## 3. Ground

State: `gs` (px/s along tangent t; t is the normal turned clockwise, so + is
screen right on a floor), `n` (**always a face's normal, never the
point-to-centre normal of a corner**), `nS` (n smoothed over 20 px of travel;
for slope force, slipping and the jump's direction).

Per step:

1. **Carry**: on a mover, move by its surface's motion. Changing support keeps
   world velocity when the surfaces' own velocities differ (gs is re-measured against the new one). When the surface
   slows along n faster than gravity + 1500 px/s² while moving out, we leave with
   the highest normal speed of the last 3 steps: launch pads, catapults, seesaws.
2. **Speed**: input, friction, slope, line type (sections 5, 7).
3. **Move**: sweep all the body's circles along `t` for `|gs|·dt`, the first contact wins, up to 5 contacts a step:
   - foot meets a **face** rising by θ: ≤ 45° more ground, n = its normal, |gs| kept, carry on
     along it; 45–70° the same but the kept share eases from 1 to cos θ; above, a wall: stop, speed remembered 0.07 s.
   - a face within 50° of up is ground whatever the turn (the far side of a V): its n, `|gs|·max(0, cos θ)`.
   - before anything the foot meets counts as a wall, **step up**: lift ≤ 12 px along n, go on, sweep
     down; kept if every circle is clear and it comes down on a walkable face or a corner. n and gs unchanged (a kerb).
   - chest or head: from above (n·normal < −0.2) crouch and go on, else a wall.
4. **Stay down**: sweep the body along −n.
   - touching within 0.3 px: that's the ground (a face sets n, the current one first on a tie; a corner leaves it.
     After 14 px on corners alone, n comes from the last two supports).
   - dropped further, or on a corner that's behind us: one **ballistic test** along the way we've been going
     (nS's tangent, so one drawn face's tilt doesn't count): D = max(14, |gs|·0.08), T = D/|gs|.
     A ray from the foot that far ahead meeting something: rising ground, stay. Else a ray down from its end:
     the ground may have dropped by at most min(½(g_into + 5200)T², D·tan 70°). Within it, and ground within 14 px
     under the foot now: go down to it. Else fly, along that same smoothed way.
     At 660 that is a 23° lip, at 360 38°, walking 70°. Sticky lines always hold; gravity lines ×3.
     nS starts afresh on landing and after a wall.
5. **Grip**: nS past 50° from up with |gs| < 230 slips: 50–100° slides down
   (input locked 0.2 s); past 100° falls. Not on sticky lines.

**Which way is right?** Input maps to t by a latch: chosen when the key goes
down (screen-right against t; surface-relative when it's ambiguous), held
until it's released, 0.2 s after leaving the surface, or gravity turns by itself. So holding right
carries you all the way round a curl, and a fresh press on a ceiling goes the
way it looks on screen. ride.ts tells the runner where screen-right is when the view isn't turned with
gravity (the setting).

**Pitfall list from the research, answered**: ghost joints (keep |gs|, faces only); visual angle smoothed separately, never fed back; overlap jams (section 2); stray bits
(steps of ≤ 12 px are walked over); gravity flicker (gravity turns only from the foot's contact).

## 4. Air, walls, ledges

- **Gravity**: own jump and falls 2000 (2× world, scaled by gScale and fields). **Lofted** 1×: after a launch from
  outside (cannon, pad, bumper, bounce, blast, superjump), flying off an uphill lip above 450 px/s without a jump, and in wind, until the next landing, wall or
  jump, because tracks are built for G = 1000 arcs. Released early while rising: ×2.2. Apex (|v| < 80, held) ×0.55. Fall cap 1150 (not lofted).
- **Air control**: accel 1500 towards ±560; never slows what is faster in the held direction (only −120/s).
  After a wall leap, input is weakened for 0.14 s. No gravity (zero-G): up/down/left/right push 500 up to 320, so you can swim.
- **Landing** (moving into a surface). Moves are swept as on the ground, sliding along what they meet. A corner's surface is the most walkable face that ends there; a corner with none is only slid past.
  - within 60° of up: land, `gs = v·t`.
  - 60–130°: attach only if running along it: |v·t| > 260, more than 1.4× the speed into it, and going up or it is sticky. Otherwise a wall (≤ 115°) or a bump.
  - past 130° (a ceiling): bump, unless sticky or gravity.
  - steep landings also give 30% of the lost speed downhill, so a slope catches you running.
- **Wall slide**: a surface 60–115° from up, by foot or chest, while falling, and not one that curves into ground within 40 px below (that is a pipe: land and run it): with input into it, speed down eases to 90→260 over 0.8 s; without, you fall past.
  Arriving with speed upward: it carries on up the wall (gravity only).
- **Wall jump**: within 0.1 s of the wall, or within 5 px of it. Seb's three, on J = 800: into it (300, 640), nothing (340, 300→420), away (680, 680).
  "Away" is the wall's side of gravity's horizontal, not its raw normal, so wobbly walls give steady jumps. Stick time 0.2 s.
- **Ledge**: falling or barely rising (< 120), not holding down, input or motion towards it, ≥ 0.25 s after the last.
  Ray down from 14 px ahead of the chest, from 10 above the head: walkable (≤ 40°) top between chest and head+10.
  The grab point is the edge (walk back towards us until the ray misses, 2 px a try). Needs: the crouched body fits on top, nothing crosses from hand to edge. Works for single floating lines and platforms (the hang rides along). A bare wall tip isn't a ledge.
  Hang: jump or up or towards → climb (0.28 s along an arc, control back early if holding towards: comes up running at 250); away + jump → leap; down → drop.
  Near misses: feet within 14 px below an edge while pressing in → stepped up on to it.
- **Head corner**: rising into a ceiling's end by < 9 px: nudged past it.

## 5. Moves and numbers (first values; tuned by playing)

| | |
|---|---|
| Run | 0→360 at 2000/s²; 360→660 at 520 (the build-up) |
| Turning round (skid) / letting go | 2800 / 1000 |
| Above 660 | holding −90/s, letting go −450; hard cap 1700 (boost), MAX_V overall |
| Slope force | running 0.75·G up, 1.1·G down; sliding or rolling 0.6·G up, 1.4·G down; soft cap 1200 / 1500 |
| Climbing | input accel fades from full at 50° to 260 at 75°: no walking up walls, but always up what you can stand on |
| Slide (down, > 230) | friction 260, ends under 120 as a crouch; on a slope > 14° crouching starts one |
| Crouch walk | 130 |
| Roll | landing with down held, or down at > 520: the slide's physics, drawn as a roll |
| Jump J | 800 (160 px at 2×G, apex 0.4 s) |
| Jump direction | the normal up to 25° from up and past 75°; between, bent towards up when running uphill. Speed along the ground is kept; downhill's fall speed is cancelled first |
| Coyote / buffer / after-jump no-snap | 0.1 / 0.12 / 0.08 s |

Energy check: entering a R = 200 curl at 660 with 0.75 G and 260 input: v² at
the top = 660² − 2·750·400 + 2·260·628 ≈ 162 000 → 400 px/s, above the 230 grip. Vertical wall from
660: 435 600 / (2·(750−260)) less the grip speed's ≈ 390 px of wall run before slipping. Good.

## 6. States

`ground` (stand, walk, run, skid, crouch, slide, roll), `air` (rise, fall,
wall-touching), `hang`, `climb`. The state says which physics runs; the
animation reads it plus speeds and events (`jump`, `land(speed)`, `walljump`, `skid`…).

## 7. Compatibility

| | On foot |
|---|---|
| Track | as above |
| Boost | +2200/s² along its drawn way, up to 1700, on ground, wall and hang alike; standing input can't fight it to a stop on level ground |
| Sticky | attach from any side, no slip, 0.3× slope force; airborne within 10 px pulls in; jump leaves it |
| Gravity | the foot's contact turns gravity into the line; then it is level ground |
| Bouncy | hitting it reflects the speed in (at least 450, from 80 up); lofted; jump held adds 25%; holding down lands instead |
| Honey | `honeyed()` speed (exported), input accel cut to 500, jump ×0.7, wall slide 40 |
| Trap | `traps.touch` from feet, wall slide and hang; gone ones aren't there |
| Scenery, switched-off types | through `rideType` |
| Platforms, swings, ferris, seesaw, gate | movers: carried, velocity inherited on leaving; squashed between one and a line → crouch, then crush |
| Belt | surface velocity under gs |
| Slot wheel | disc with notches; its spin carries |
| Launch pad, touch seesaw | contact is reported each step (`onTouch`), launch by the carry rule |
| Bumper | contact reported; its kick arrives as an impulse |
| Spikes, mines, missiles, laser | crash, as a rider |
| Bubble, wind | gravity share and air drag at the body's middle; wind lifting more than gravity takes you off the ground; reversed gravity turns "up" over |
| Teleporter, cannon | an outside move, then in the air |
| Boost item, superjump, bomb blast, freeze, zero-G, reverse | impulse; impulse; impulse; no input and drag; no gravity (jump floats off); left/right swapped |

## 8. Tests

`pnpm test`: headless, on the same course the playground shows
(`dev/playground/course.ts`). Among them: run time to top speed; the same
script under gravity turned 0/90/180/37° gives the same path (catches axis
bugs); joints cost no speed on wobbly ground; pipe wall → ceiling; spiral; sticky ball all the way round;
shaft climbed by wall jumps; every ledge height; tunnel slide; each line type; each gadget; a
kerbs at a walk, wobble at 1200, ceiling drop, seesaw throw, a teleporter exit under a low ceiling; a
fuzz run (random input over every station for minutes: never NaN, never
through a line, never stuck inside one).

`pnpm dev` + `?playground`: the real game on the course, with a panel: jump to
a station, live state, slow motion, tuning sliders. Dev only, never built.

## Review log

- Round 1 (Opus 5.6): REVISE, 11 points. All taken: corner normals never set
  the ground's slope; snap only downwards, on nothing touched; the lip and crest tests
  became one ballistic test; body turns are checked; settle, gHere, damp and
  write-before-hit; `crash: false`; jams forget the last spot on an outside move;
  launches by deceleration (seesaws too); lofted off fast uphill lips and in wind; input beats the slope up to 50°;
  held jump wiring. From the suggestions: blended turn cost, smoothed slope
  normal, gentler slide asymmetry, latch kept 0.2 s, honey input, camera, pipes don't wall-slide.
- Round 2: REVISE, 5 points, all taken: the drop allowed is capped (walking off a ledge); the
  ballistic test goes by the smoothed way; it looks for rising ground first; V pits; an explicit
  step-up. Notes taken: ties keep the face, 1 px tolerance on turns, stale n on tiny stairs.
- Round 3: AGREE. One gap closed while building: no ground within 14 px under the foot always means fly,
  whatever is ahead (a shelf with a wall just past it). Only the foot's contact counts as ground.
