# Plan: the select tool, object settings, and the map file's format

## What we're building

1. **Object settings (props).** Every object kind can carry settings beyond its
   two points: a platform's tilt (moving platform, swing, ferris gondolas),
   speed, turn direction, size, timings, and for pickups their duration or
   power and whether (and when) they come back. They are track data: saved in
   the map `.json`, sent to everyone, and every client works the motion out
   from them and τ as before (still closed forms, still nothing streamed).
2. **The select tool** (free draw only). Tap an object or a line to select
   it; Shift+tap adds or removes; drag on empty space draws a selection
   rectangle (Shift+drag adds to the selection). A tap on nothing (no Shift)
   clears it. Esc clears; Delete/Backspace erases what's selected.
   - One object selected: on-canvas handles. A **move** handle at its anchor
     with **X and Y axis arrows** (drag an arrow to move along that axis only,
     the centre to move freely), a **rotation knob** (tilt for platforms,
     swings and gondolas; aim for launchers, the strip's angle for spikes and
     the start angle for the slot wheel), and for kinds with a second point an
     **end handle** (a platform's trip end, a wheel's rim).
   - Lines selected: change their type in one go (same rules and messages as
     the replace tool).
3. **The selection panel.** Desktop: a narrow sidebar on the right, "Selected
   (n)" with a clear (×) button; each object is a collapsible row with its
   settings, lines are one row with the type picker. Phones: a bottom sheet
   (about half the screen) that can be minimised to its header, with the
   same × to clear. On phones one drag selects many; there's no Shift.
4. **The map file documented** (`docs/map-format.md`): lines, flags, track
   settings and objects with every kind's settings, their units, ranges and
   defaults.

## Data model

### Props are a schema, not code per kind

`src/track/objProps.ts` describes every setting once:

```ts
interface PropDef {
  key: string;           // short, it goes on the wire and into map files
  label: string;
  kind: 'num' | 'angle' | 'bool' | 'choice';
  min?: number; max?: number; step?: number; unit?: string;
  def: number | boolean | string | null; // null: inherit (the map's or the game's)
  choices?: [string, string][];          // value, label
  tip?: string;
}
const PROPS: Record<ObjKind, PropDef[]>
```

- `Obj` gains `p?: ObjProps` (`Record<string, number | boolean | string>`),
  **sparse**: only values that differ from the default are kept, so most
  objects and the wire stay as they are.
- `prop(o, key)` reads a value (the default when left out). Motion,
  physics, drawing, pickups and the panel all read through it.
- `sanitizeProps(kind, raw)` is the one validator: unknown keys and wrong
  types dropped, numbers finite, clamped to [min, max] and rounded to `step`,
  choices checked, defaults removed. Used by the wire, map import and the panel.
- The panel builds its fields from the schema, so a new setting is one line.

Geometry stays in the two points. "Size" is a derived field per kind
(`size: {get(o), set(o, v)}` next to the schema): a wheel's radius moves b
along its spoke, a rope's length lifts a, a platform's trip length moves b,
the spike strip's length moves b. Bounds are the kind's minDrag/maxDrag, and
the result goes through `clampDrag` like everything else.

### The settings, by kind

| kind | settings |
|---|---|
| plat | `tilt` (°, −60…60), `speed` (×, 0.1…4), `w` platform width (60…400) |
| swing | `tilt`, `speed`, `w`, `amp` (swing, °) |
| ferris | `tilt` (gondolas, °), `speed`, `dir` (auto / cw / ccw), `n` gondolas (2…12) |
| slot | `speed`, `dir`, `n` notches (2…8) |
| pend | `speed`, `amp` |
| gate | `period` (s), `h` bar height |
| launch | `every` (s between balls), `v` ball speed |
| missile | `every` (s between salvos) |
| spike, mine | mine: `power` (×) |
| collectables (taco, zero-G, reverse) | `dur` (s), `respawn` (bool, default on), `respawnS` (s, empty = the map's) |
| coin | `respawn`, `respawnS` (in versus coins are still once a round) |
| items | `power` (×) where it means something (bomb, laser, boost, super jump), `dur` for zero-G blast and freeze; `respawn`, `respawnS` |

`dir: auto` keeps today's rule (dragged left turns anticlockwise), so old
maps play exactly as before. Every default equals today's constant, so a map
without props is unchanged.

### Shared geometry helper (lifting structure)

Today "a level slab at c, width w" is written three times (the physics
movers, `hitsObject` for balls and missiles, the drawing). With tilt they'd
all need the same rotation, so it becomes one function in
`track/objects.ts`: `slabEnds(c, w, tilt) → [x1, y1, x2, y2]`, used by all
three. Likewise `fireTime(k)` / `missileTime(k, j)` / `wheelSpin` /
`platAt` / `pendPeriod` / `gateOpen` take the object, so its settings apply
everywhere at once.

### Pickups

- Respawn: `back(key)` (game/claims.ts) asks the object: the mode's rule
  first (versus: once a round), then the object's own (`respawn` off →
  never; `respawnS`), then the map's (`flags.o.respawn`), then 8 s. An object
  not here yet (a map still loading) falls back to the map's, as today.
- Duration: `addFx(b, id, prop(o, 'dur'))` (it already takes a duration).
- Items in hands keep the object's settings: `hands.held` becomes
  `{ id, p }`. Boost and super jump scale by `power`; a bomb's blast by
  `power` (sent on `bomb {…, p}`); a laser's knock, a zero-G blast's or a
  freeze's duration go on `fire {…, p, d}`, applied by the one who is hit,
  each clamped there by the same schema.

## On the wire

```
obj    {o:[[id, by, kind, x1, y1, x2, y2, p?, r?]]}   p: settings (left out when none)
objs   {by, o:[...]}                                   as obj, from the host to a joiner
oedit  {o:[[id, by, kind, x1, y1, x2, y2, p?, r]]}     an object moved or re-set (free draw)
```

- `parseObj` accepts 7, 8 or 9 entries; `p` through `sanitizeProps`.
- **`oedit`** changes an object anyone put down (free draw lets anyone
  erase anyone's too). The receiver accepts it only when it has that object
  with the same kind, and its own rules allow selecting (free draw); the
  author (`by`) stays the original's.
- **Concurrent edits converge**: each object carries a revision `r`
  (Lamport counter, not in map files). An edit sends `r + 1`; a receiver
  applies it only if `(r, sender)` is greater than what it has, comparing the
  sender id on a tie. The two editors of the same object both end up with
  the winner's. State to a late joiner carries `r`.
- Edits batch like retypes: the panel and the handles queue them in
  `editor.edited` and `flush()` (every 80 ms) sends them; a slider being
  dragged sends at most that often, and the last value always goes.
- Map files: an object is `[id, kind, x1, y1, x2, y2, props?]`.

## Code layout

| file | what |
|---|---|
| `track/objProps.ts` (new) | the schema, `prop`, `sanitizeProps`, `withProps`, size accessors |
| `track/objects.ts` | `p`/`r` on `Obj`, wire, `slabEnds`, motion functions reading props |
| `game/hazards.ts`, `render/objects.ts` | tilt, counts and timings from props via the shared helpers |
| `game/pickups.ts`, `game/claims.ts`, `game/items.ts`, `game/effects.ts` | per-object respawn, duration, power |
| `editor/select.ts` (new) | selection state, hit tests, rectangle, handle drags, `editObj`, delete, retype |
| `editor/editor.ts` | `'select'` tool; replace's retype loop lifted into `retypeSegs(list, t)` for both |
| `input/canvasInput.ts` | the select tool's press/drag/release go to select.ts (Shift from the event) |
| `render/selection.ts` (new) | highlight, rectangle, handles |
| `ui/selectPanel.ts` (new), `styles/select.css` | the panel and its fields |
| `net/room.ts`, `net/sync.ts` | `oedit`, props and revision on `obj`/`objs`, flushing edits |
| `mode/rules.ts`, `ui/layout.ts`, `ui/toolbar.ts`, `index.html`, `input/keyboard.ts` | `rules.select` (free draw only), the button (into "more" on phones), keys 8 / Esc / Delete |
| `docs/map-format.md`, README, index.html header | the map file and the protocol |

## Inputs

Each number setting is a slider plus a text field (`inputmode="decimal"`),
with − / + steppers. Typing is checked as you go: an invalid value marks the
field and isn't applied; Enter or leaving the field applies the clamped,
rounded value and shows it. Empty means "the default" where a setting
inherits (`respawnS`), shown as a placeholder ("map: 8 s"). Booleans are
switches, choices a segmented row. A field being edited isn't overwritten by
a remote change until it loses focus.

## Not in scope

Selecting in race or versus; moving lines; editing many objects' settings at
once (each object has its own row).

## Changes after review

Two reviews (sync/architecture, UX/input) changed these:

**Sync**
- Every object carries `r` (revision) and `w` (who made that revision);
  the wire is `[id, by, kind, x1, y1, x2, y2, p | 0, r, w]` on `obj`, `objs`
  and `oedit`. Any incoming copy (`obj`, `objs`, `oedit`) replaces ours only
  if `(r, w)` is greater, so the host's lazily-read snapshot can't undo an
  edit a joiner already got. An `oedit` for an id we don't have yet is
  parked (newest only, a few seconds, cleared with the track) and applied
  if the object turns up older; one that raced an erase just expires.
- Edits sent in the last few seconds are resent when the server says it
  dropped messages (`throttled {dropped}`), like claims.
- The editor sanitizes its own copy (`sanitizeProps`, `clampDrag`) before
  applying it, so sender and receivers hold the same numbers. Numbers are
  rounded to the step's decimals, never `Math.round(v/step)*step`.
- `objs` batches by bytes, not by 50.

**Claims stay a function of the key**: a pickup's key carries its own
respawn, `p:<id>@<s>` (`@x` for never, a bare `@` for the map's), so
`back(key)` needs no object and every client agrees even mid-load. The claim
is kept under `p:<id>` (claimRules.slot), so two riders who briefly see
different respawn settings (an edit on its way) still contest the one pickup;
each claim lasts as long as its own key says. Balls and missiles are keyed by their launch time
in ms, not their number k, so changing a launcher's interval can't re-point
an old claim at a new ball.

**Props everywhere**: reach, cull radii, `gateBar`, swing arcs, `eachBall`
and the missile loops read the object's own values; effects keep their own
duration for the HUD timer. Ranges are capped so nothing tunnels or overlaps
(launcher interval ≥ 0.75 s, ball speed ≤ 1200, wheel speeds bounded, the
gondola count limited by the wheel's size). The first edit to a wheel in
`auto` writes its current direction into `dir`, so rotating its start angle
can't flip it. Slot notch count is left out for now.

**Items**: one number per item, `power` (×), resolved when it's picked up
(`hands.held = {id, k}`) and sent as `p` on `fire`/`bomb`; the one hit
clamps it. Boost and super jump: force; bomb and laser: throw; zero-G blast
and freeze: duration.

**Input**
- The select tool decides on release: a press on a handle of the selection
  starts that handle at once; otherwise it waits for tap-or-drag (mouse
  too). A tap selects (Shift, read at press, toggles); every drag that isn't
  on a handle is a rectangle. Rectangles are tested in screen space (camera
  rotation included): lines that touch it, objects whose anchor is in it.
- Handles sit on the object's static definition (a, b), not its moving
  pose; they are a constant size on screen (bigger for touch). Axis arrows
  follow world X/Y; the knob snaps to 5° (15° with Shift). A pinch or a
  cancel mid-handle puts the object back. No handles while riding.
- Choosing a line type (picker or T) no longer switches away from select;
  the panel has its own type row for the selected lines.
- Keyboard: only text fields count as typing; sliders and checkboxes blur
  after use, panel buttons don't take focus. Esc in a field reverts it;
  Esc otherwise closes a menu first, then clears the selection. Deleting
  more than 20 things asks for a second press.
- Leaving free draw clears the selection and goes back to draw.

**Panel**
- Objects are grouped by kind (collapsed, with a count); a group of several
  has an "All n" row first that sets every one of them at once.
- Desktop: right sidebar below the status pill; under ~1000 px wide, phone
  layout. Phones: a sheet docked above the toolbar (portrait) or at the
  right (landscape), minimisable, hidden while riding.
- Numbers: slider + compact text field (`inputmode=decimal`, `,` accepted),
  live `aria-invalid`, clamped on Enter/blur with the limit shown; − / +
  only on small integer fields; speed's slider is logarithmic. Respawn
  seconds is disabled when respawn is off.
