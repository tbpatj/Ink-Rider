# Plan: the runner's animation

The runner (docs/plan-runner.md) moves; this draws it. A small stick figure in the game's own style
(`src/render/person.ts`: thick round limbs in the rider's colour, dark legs, skin-coloured head and hands),
with many states, that never pops, never slides its feet more than it must, and costs next to nothing.

## 1. A pose is a row of numbers

One `Float32Array`, the same layout for every animation (`pose.ts`, `CH`), always for a figure facing right, up = +y,
from the foot circle's centre (the sole is 11 px under it). Angles in degrees:
hips (height, shift), torso and head lean, thigh, knee and foot of each leg, arm and elbow of each arm, whole-body spin, squash;
then what the animator adds: how planted the feet are, how much the hands hold (and where), the headband's stream, and
the **root offset** (an angle about the body's middle and a height), for the controller's jumps in place.

**Hip height is a channel, baked at load**: for planted clips it is worked out from the feet (lowest sole on the ground, plus
the flight's lift), then smoothed round the cycle, so it never ticks as the lowest foot changes. In the air, sliding, rolling
and hanging it is authored. While drawing, a planted pose is only ever *raised*, if a sole (or knee, or seat) would go under the line.

Joints come out by forward kinematics into one reused buffer, then to the world by (foot centre, up, facing). Hands that hold
an edge are the one place with inverse kinematics (`ik` in physics/rider.ts), shoulders at the neck, target from the ledge.

## 2. Clips

A clip is seconds, loop or not, and key poses in one Float32Array. Sampling: Catmull-Rom, so 1 to 8 keys are enough.
Cycles (walk, jog, sprint, crawl, push) are written as **one leg and one arm over a whole cycle**; the far side is the same
half a cycle on. Foot contact is at phase 0 (near) and 0.5 (far) in all of them, so mixing them at one phase doesn't skate.

- ground: idle, fidget (after 5 s), walk, jog, sprint, skid, crouch, crawl, slide, roll, push
- air: rise, apex, fall, flail (falling fast); flip (running and wall jumps, throws); wall slide; hang; climb; swim
- added on: landing bend and squash by how hard; bump recoil; lean by acceleration and against the slope

## 3. The animator

`Look` is all it knows: state, forward and upward speed, slope, event count (wraps), kind and strength, frozen.
Ours is read off `Run` (`lookOf`); another player's arrives with their pose. The same animator draws everyone.

1. State → clip. Locomotion is one state: idle, walk, jog, sprint at the **same phase**, mixed by speed. So is the air: rise,
   apex, fall, flail mixed by upward speed. Ground and wall slide are held 60 ms when lost, unless a jump says so.
2. Phase advances by distance, |speed|·dt / stride. Stride 62 px walking, 135 jogging, 200 at 660, growing past that so
   cadence never passes 4.5 a second.
3. On a change of what's shown (the state, or a clip within it: fidget, crawl, tuck, flip): `offset = shown − new`, dying away with an **ease-out** (60 ms for a jump or landing, to 140 ms).
4. **Spin always finishes forwards**: a flip or roll cut off stays tucked and turns on (at 1,000°/s or more) until it's nearly
   upright. Pivot 4 px over the hips: 19 up in the air, 5 when rolling. A roll turns at most 4 times a second.
5. **Turning round** is a quick swing of the drawing's width, −1 to 1 in 90 ms, so no pose is ever mirrored mid-blend. `dir` only turns
   once `gs` does (a skid is held to the end).
6. **Root**: a landing's whole turn, any other turn quicker than running makes, and kerbs (the controller adds up its hops in
   `Run.hop`) go into the root offset, which dies away in 80 ms. Over 80 px it's a teleport: everything resets.
7. Hands: hanging, on the ledge; climbing, on the ledge's place seen from the body, from the climb's own curve and its time.

Time is the ride's own (stops when paused, slow in slow motion); real time for others.

## 4. Where it's used

- `DrawPose.body?: ArrayLike<number>`: ours from `ridePose`; onion skins keep a copy (26 numbers each); ghosts run their own
  animator. Missing: the idle pose (picker, parked).
- wire: pose message gains `a: [state, forward, up, slope, events, kind, strength]`, integers, checked and clamped on arrival; left
  out for vehicles. Kept in the snap and read at the delayed time, together with `dir`; part of `poseChanged`. A ghost's phase goes
  by how far it's drawn to have moved, so one that stops being sent stands still; paused, it idles.
- crash: the ragdoll starts from the pose's joints (squash 0); points 0 and 1 tie to its feet; `drawRag` gets the bare head.
- cannon: the head, as for everyone.

Files: `src/character/anim/{pose,clips,animator}.ts` (no DOM), `src/render/runner.ts` (draws joints).

## 5. Look

Same person, but on foot: no helmet. Short dark hair, a headband in the player's colour with two tails that
stream behind, shirt in the player's colour. Its own character; nothing taken from Fancy Pants but the feel:
big arcs, a deep forward lean at speed, legs that blur into long strides, arms back in a sprint.

## 6. Checks

Tests: every clip finite and in joint limits (knee, elbow ≥ −5); loops close; over 12,000 random frames no limb
moves more than 26 px a frame against the body, nor head or hips more than 13, and the turn (spin and root) never jumps 40°, with
nothing left out; soles on the line, stance feet slipping under 40% (absolute) up to a sprint; 10 fps landings stay sane; 10,000 animator steps under 50 ms.
By eye: `?playground=gallery`, a sheet of every clip's frames, and film strips from the real game; an Opus reviewer
looks at the pictures as well as the code, until agreed.

## Review log
- Round 1: REVISE, 9 points, all taken: baked and smoothed hips, root offset, spin finishes forwards, facing, a fuller Look
  and wire, state holds, ghosts read at the delayed time and move by displacement, IK hands, the ragdoll. From the notes: ease-out,
  capped cadence, aligned contacts, no bend while sliding. Not taken: leaving out fidget and flail (they are only a few keys each).
- Built before round 2's verdict came (a slip: the plan should have been agreed first), so round 2 judged plan, code and looks at once.
- Round 2: REVISE on all three, all taken. Plan: blend on every clip change, hops reported by the controller, honest limits in the
  tests (no exemptions for spin, absolute slip). Code: extras taken off properly, springs in small steps, ghosts not replaying an
  event after a pause, skids only from 120 px/s. Looks: ball, walk, sprint toe-off, launch key, fall, push, idle, skid, hang with a
  swing, near arm a shade darker, a scramble when rising against a wall.
- From the player: the wall slide looked off (sitting on air, a foot in the wall). Redrawn facing the wall, hands and soles on it.
- Round 3: plan AGREE, looks AGREE, code one bug: the scramble up a wall could face away from it, and could cancel a wall jump's
  flip. Fixed as the reviewer set out (which it counts as agreed), with a test that fails without either half of the fix; its
  notes taken too: heavier landings, the hang swings back first, a leap turns round inside the tuck, tilts signed by the drawing.
