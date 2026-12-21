# Plan: wider tilts, gate and pendulum orientation, ferris gondolas on centre mounts, missile lock-on range, a solid gate

Follows docs/plan-select-tool-object-props.md. Every setting is still one
`PropDef` in `track/objProps.ts`, stored sparsely in `o.p`, sanitized the same
way from the wire, map files and the panel. No new wire fields.

## 1. One "tilt" setting, wider ranges

The `tilt` key keeps meaning "clockwise from the kind's resting direction",
in degrees, and the select tool's knob keeps setting it (`ObjInfo.knob:
'tilt'`, knob drawn at `tilt + π` from anchor a, `KNOB_ARM`). Only ranges and
labels change, by passing the range to the `tilt()` factory:

| kind   | label            | range  | what turns |
|--------|------------------|--------|------------|
| plat   | Platform tilt    | ±90    | the slab |
| swing  | Platform tilt    | ±180   | the slab (ropes still from a to its ends) |
| ferris | Platform tilt    | ±90    | every gondola's slab (renamed from "Gondola tilt") |
| gate   | Angle (new)      | ±180   | the whole gate: rails and bar's travel axis, about its foot a |
| pend   | Angle (new)      | ±180   | the swing's rest direction about pivot a (0 = hanging down, 180 = straight up) |

The knob's snapping and clamping already read min/max from the PropDef, and
its angle wraps to [−180, 180), so ±180 needs no knob change. gate and pend
get `knob: 'tilt'`.

Old maps: none have tilt on gates or pendulums, and the default stays 0, so
nothing moves. Wider ranges only accept more; older clients in the same room
are the same build (single-file deploy), so there's no mixed-version clamp to
worry about.

## 2. Gate orientation (geometry: `track/objects.ts`)

- `gateAxis(o)`: unit vector of "up the gate" = (sin tilt, −cos tilt).
- `gateBar(o,t)` returns foot + axis·lift → foot + axis·(h+lift) (same
  numbers as today at tilt 0).
- `reach`: a + axis·2h (plus a for safety). `dist2`: segment a → a + axis·h.
- render/objects.ts `r` (cull radius) unchanged (2h + 10 is direction-free).
- Physics mover and `hitsObject` already use `gateBar`, so they follow.

## 3. Pendulum orientation

- `hang(o, th)` gets the rest direction: `pendRest(o)` = tilt for pend, 0 for
  swing (a swing's tilt is its slab, not its ropes). The ball/platform is at
  a + L·(sin(rest+th), cos(rest+th)).
- `alongRope` uses the rotated rest direction (pend) or straight down (swing).
- `swingArc` / reach follow through `hang`.
- Resize of a hanging object (`select.setSize`) keeps where the ball rests:
  rest = a + L·dir; new a = rest − v·dir; b = a + v·down (b only carries
  the length; pendLen = |b − a|). At tilt 0 that's today's behaviour.
- Motion stays closed-form; no gravity is simulated, so an upside-down
  pendulum just swings round "up".

## 4. Ferris gondolas on centre mounts

- Gondola i's slab is centred on its spoke end (`gondolaHook`), rotating
  about its own centre by `tilt`. No ropes and no drop: `GONDOLA_DROP` goes
  (hazards hit test, movers, reach, render cull radius all lose it).
- Drawn: spoke to the slab's centre, a round pin/bracket at the centre on top
  of the slab, slab rotated about it.
- Gameplay change for existing maps: gondolas sit 30 px higher (on the rim
  instead of under it). Accepted: the user asked for a general ferris update.
- `GONDOLA_ROOM` spacing unchanged; with ±90 tilt neighbours can't overlap
  more than at 0 because each slab only turns about its own centre and the
  centres are ≥ GONDOLA_W + 12 apart.

## 5. Missile lock-on range

- New PropDef on missile: `lock`, "Locks on within", 60–600 px, step 10,
  default 170 (today's LOCK).
- hazards.ts: `LOCK` → `prop(o,'lock')`; `KEEP` → lock + 150 (today 320).
- Select highlight (render/selection.ts): when one missile launcher is
  selected, draw its lock circle dashed around a (cheap, helps tuning).
- Deterministic: only our own ride decides locking; the setting travels with
  the object like every other.

## 6. Solid gate (subagent)

A subagent redesigns how the gate is drawn: a solid filled bar (not a stroked
dashed line), a solid frame/posts it slides in, readable at small zoom. It
draws in the gate's local frame (rotated by tilt about the foot), so it works
at any angle. To keep files apart, the drawing moves to a new
`src/render/gate.ts` (`drawGate(o, t)`), called from render/objects.ts; the
subagent edits only that file. Collision is unchanged (the bar's centreline
segment, thickness 4); the drawn bar should be about as wide as what you hit
(≈ 10–14 px) so it doesn't look like you can pass through it.

## 7. Docs

docs/map-format.md: new ranges, gate/pend `tilt`, missile `lock`, ferris
note. README object paragraph unchanged except "gondolas" wording if any.

## Checks

- typecheck + build.
- Browser: each kind at a few angles (0, 45, 90, 180), knob drag on gate and
  pendulum, resize a tilted pendulum, ride onto a 90°-tilted ferris gondola,
  missile with lock 400 visibly locks from further.
- Export/import round-trip with the new keys; junk values clamp.
- Subagent review of the implementation; fix; commit.

## Changes after review

- **Separate key `rot` ("Angle", ±180, clockwise)** for the gate (from
  upright), the pendulum and the swing's ropes (from hanging down). `tilt`
  stays "the slab's tilt": plat ±90, ferris ±90, swing ±90 (panel only).
  The swing's "orientation ±180" is read as its ropes' direction (`rot`), like
  the pendulum: a slab at 180° is the same as at 0.
- `ObjInfo.knob` names its key: plat, ferris `tilt`; gate, pend, swing `rot`.
  The knob sits where the object points (gate: up its axis; pend/swing: along
  the rope), at KNOB_ARM 1.8 so it clears the arrows. A slab's knob folds its
  angle mod 180 into ±90, so it doesn't jump at the wrap.
- Pendulum and swing: screen angle of the rope at rest = π/2 + rot; the swing
  offset th keeps its old sign (angle π/2 + rot − th), so rot 0 is unchanged.
  b is kept at the rest point: editObj puts b at a + L·dir for hanging kinds,
  so objBlocked, the selection's dashed line and setSize (keep b, a = b − v·dir)
  all stay right.
- plat and swing reach use slabEnds with the tilt.
- Every GONDOLA_DROP use goes (hazards 94/128/513, objects reach, render ropes
  and cull: wheelR + GONDOLA_W/2 + PLAT_TH).
- Missile `lock` tip says a locked missile keeps turning within lock + 150.
- A sideways gate rams as fast as an upright one lifts: same speeds as today,
  accepted.
