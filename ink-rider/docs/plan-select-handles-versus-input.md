# Plan: select handles, stray placements and Enter in versus

Three bugs, three root causes.

## 1. Select tool: no handles until a reload

**Cause.** The handles (move, X/Y, end, knob) are drawn, hit-tested and held
still only while `!rideRunning()` (`render/selection.ts`, `input/canvasInput.ts`,
`render/objects.ts` `heldStill`). `rideRunning()` is "a ride exists and isn't
paused" and stays true after the ride is over: crashed, fell off the world
(`lost`, the rider is out of sight) or finished, until Space or P. So once you
have pressed play and the rider crashes or falls off, every object you select
shows no handles, selecting again doesn't help, and a reload (the ride back to
parked) "fixes" it. Selecting still works (the panel and outline show), which
is why it looks random.

The guard's intent is "not while the objects are moving under you": the rider
is in motion. That is `riding()` (not paused, not over, ride rule not off).

**Fix (lift the rule to one place).** In `editor/select.ts`:

```ts
/** May the one selected object's handles be used: the select tool, and no ride in motion (a crashed, lost or finished ride is over). */
export const handlesLive = (): boolean => editor.tool === 'select' && rules.select && !riding();
```

Used by all three call sites instead of their own copies of the condition:
- `render/selection.ts`: `if (handlesLive()) drawHandles();`
- `render/objects.ts` `heldStill`: `sel.objs.has(o.id) && handlesLive()`
- `input/canvasInput.ts` select press: `const h = handlesLive() ? handleAt(w) : null;`

`rideRunning()` keeps its meaning for touch input (no edits under a finger
while a ride is going, toolbar hidden) — unchanged.

## 2. Versus: a finger on the place banner places the item

**Cause.** In the versus drawing phase an object item swaps drawing for placing
it (`rules.place`), and `#placeBar` shows at the bottom. It is a `.panel`, so it
takes pointer events. When a two-finger pinch/pan starts with one finger on the
bar, the canvas only ever sees one finger: no pinch, so it is a one-finger tap
(or drag) and `releaseObj` puts the object down. Same for any other DOM element
a finger lands on (the toolbar, the HUD) while the other is on the canvas.

**Fix, two layers.**
1. `#placeBar` is a label: `pointer-events:none` (CSS), so both fingers reach the
   canvas and it is a pinch. (Mouse clicks there go to the canvas too, like
   anywhere else on the course.)
2. A guard in `input/canvasInput.ts` for any other element: track touch pointers
   that went down *outside* the canvas (window capture-phase listeners for
   pointerdown/up/cancel, `pointerType === 'touch'`, target not the canvas).
   - A canvas touch that goes down while an outside touch is down, or an outside
     touch that goes down during a one-finger canvas edit gesture, voids that
     gesture like a pinch does: `cancelStroke(); dropPress(); endDrags();` and
     nothing more happens until every canvas finger is up (a `voided` flag,
     handled where `pinch` is in `onPointerEnd`/`onPointerMove`/`onPointerCancel`).
   - Only edit gestures (draw, erase, place, select). An item tap while riding is
     left alone: a thumb holding gas on the touch buttons must not stop a tap on
     the canvas using the item.
3. Right click: a right (or any non-primary) button already pans and never
   places. A right button pressed *during* a left-button placement or stroke
   (a chord: a `pointermove` with `e.button === 2`) cancels it the same way
   (`cancelStroke(); endDrags();`), so it isn't put down on release.

Two fingers both on the canvas already make a pinch (`startPinch` drops the
press and the object being placed); unchanged.

## 3. Versus: Enter crashes you

**Cause.** Enter votes to skip a wait while one is offered; otherwise it falls
through to `toCheckpoint()`, which with `rules.crashBack` set (versus) calls
`bail()`: a crash. Mashing Enter to skip the results/countdown, one press late,
crashes you at the start of the race.

**Fix.** With crashBack there is no checkpoint to go back to (the crash puts
you back by itself, checkpoints are cleared each round): `toCheckpoint()` does
nothing then (`ride.ts`). The ride bar's checkpoint button hides under crashBack
and the keys help drops "Enter checkpoint" (`ui/rideUi.ts`). R (restart) keeps
bailing as the "I'm stuck" key.

Note: the unmerged `claude/respawn-bail-refactor-ab9f60` reworks bailing per
mode more broadly; this change is small and compatible with it.

## Verify
- `pnpm typecheck`, `pnpm build`.
- Browser: free draw, play, crash or fall off, select an object: handles show
  and drag; while riding they don't.
- Versus Enter and touch cases are reasoned through (two-device/touch gestures
  can't be driven from the browser pane); `voided` path unit-checked by reading.

## Revisions after review

- **Handles: no ride guard for using them.** `riding()` alone would still hide
  handles from a rider resting on the ground unpaused, the same symptom. The
  handles sit at the object's anchor, which never moves, and the panel already
  edits mid-ride, so the guard is dropped: `handlesLive()` = the select tool and
  `rules.select`, except on a touch screen while a ride is going, where touches
  can't edit (mirrors `noEditFor`). Held still (`heldStill`) only when no ride is
  in motion (`!riding()`): a rider must see objects as they really move.
- **Guard via `touchstart`:** one capture-phase `touchstart` on `document`; when
  `e.touches.length > 1` and a one-finger edit gesture is live on the canvas
  (a waiting edit press, a stroke, an object drag, an erase/replace drag, a
  select rectangle or handle), void it. `TouchEvent.touches` counts every finger
  on the screen, so nothing to keep in step and nothing goes stale. Voiding also
  drops a two-tap object's first point (`dropObjFirst`).
- **`#ink`** (same place, normal drawing) gets `pointer-events:none` too; its
  roll button `#vsItem` stays clickable.
- **Right chord** checked first in `onPointerMove` (before pinch/press returns),
  also drops a waiting press. **Ctrl+click** on a Mac (button 0 + ctrlKey, mouse)
  pans like a right click instead of placing.
- **Two-finger taps** where the first finger lifts before the second lands are
  two taps; can't be told apart without delaying every placement. Accepted.
- `toCp` must hide under crashBack (a map's checkpoint flags still save mid-race).
- The race's held-item chip (`#heldItem`) stays tappable; unchanged.
- **After code review:** a finger already resting off the canvas (a thumb
  holding a tablet) doesn't call edits off; only one that comes down during the
  edit, or within 250 ms of the canvas finger. `voided` gates only touch
  pointers (a pen or mouse is never stuck). An item tap still to come is left
  to finish. Ctrl+click doesn't fire a cannon either.
