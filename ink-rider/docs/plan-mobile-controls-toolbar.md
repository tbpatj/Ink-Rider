# Plan: touch zones for the ride buttons, and a toolbar that never clips

## What is wrong today

**Ride buttons.** `#touch` has six round buttons in two clusters (`.lr`: jump
over lean back / lean forward; `.act`: turn beside gas over brake). Each
button listens for its own `pointerdown` (input/keyboard.ts
`initTouchButtons`), so only the 54–64 px circle counts. A thumb that lands
just outside, or in the 10–12 px gaps, does nothing (and the touch falls to the
canvas, where it may use the held item). `pointerleave` also releases a key
when the thumb rolls a few pixels off the circle.

**Toolbar.** On phones `#tools` holds pan, draw, line, erase, replace, line
type, flags, objects, more, settings: 10 × 38 px + 9 × 4 px gaps + 10 px
padding ≈ 426 px. A 375–393 px portrait screen is narrower, and the bar is
centred with `left:50%; transform:translateX(-50%)`, so both ends are cut off:
the pan button on the left, and **the "more" (dots) button and settings on the
right, which is why the menu seems gone**. Snap and axis go into "more" through
a hard-coded media query (responsive.css + `compact()` in toolbar.ts), not by
measuring. In versus drawing `#more` is hidden outright, so on a phone snap
and axis can't be reached at all there.

## 1. Ride buttons: touch zones (new `src/input/touchZones.ts`)

Keep the buttons' size, look and place exactly (touch.css untouched apart
from `pointer-events`). They become pictures; one handler decides which
button a touch means.

- **Zones as data.** Each visible `#touch button[data-key]` is a site: centre
  `c` and radius `r`, read from `getBoundingClientRect()` (so CSS stays the
  single source of placement). Sites are re-read on every `pointerdown`
  (cheap: six rects), so rotation, resizing and the `jumpOnly` sled state
  (`visibility:hidden` buttons are skipped) need no bookkeeping.
- **Which button.** A point `p` belongs to the site with the least *power
  distance* `|p − c|² − r²` (a power diagram, i.e. Voronoi weighted by size).
  Boundaries between two buttons are straight lines, perpendicular to the line
  joining their centres, so between gas and brake the line is horizontal,
  between turn and gas/brake it is slanted: two zones never overlap and every
  point has exactly one owner. Equal-size buttons split at the midpoint; the
  smaller jump/turn buttons give a little ground to the bigger ones, in
  proportion to size.
- **How far.** A site only claims points within `r + REACH` of its centre
  (`REACH = 30 px`, a named constant), so the zones grow the target by about a
  thumb's width all round without swallowing the rest of the screen (taps on
  the track still use items; the ride bar and held-item button stay
  reachable). Points beyond every site's reach belong to no one.
- **Never steal real buttons.** A press whose target is a `button` (or other
  control) outside `#touch` is left alone.
- **Input.** One capture-phase `pointerdown` on `window` while `#touch` is
  shown: if a zone owns the point, `preventDefault` + `stopPropagation`
  (the canvas never sees it), remember `pointerId → key`, and press it. Track
  `pointermove` for those ids: a thumb that slides into another zone *of a
  hold button* (gas ⇄ brake, lean back ⇄ lean forward) switches key, like a
  d-pad; sliding never re-fires a tap button (turn, jump), and sliding out of
  every zone keeps the current key held (a held thumb drifting is the common
  case). `pointerup` / `pointercancel` release.
- **Holding state by key, not by pointer.** A key is down while any pointer
  owns it (two thumbs on gas, lift one: still gas). `.held` class follows that.
  Hide of `#touch` (`updateRideUi`) and window `blur` release everything, so a
  key can never stick.
- **Touch default actions.** The existing `touchstart` `preventDefault` on
  `#touch` moves to the same zone test on `document` (non-passive), so long
  press / selection / double-tap zoom stay blocked in the grown zones too.
  The canvas already has `touch-action:none`; check.
- `#touch button { pointer-events:none }` so the zone code is the only path
  (no double presses). `initTouchButtons` in keyboard.ts is replaced by
  `initTouchZones()` from the new module; keyboard.ts keeps keys only.
- **Dev check.** `?zones` in the URL draws the zones (a canvas overlay in
  `#touch`, sampled grid) so placement can be eyeballed; costs nothing
  otherwise. (Optional; drop if it bloats.)

The math lives in a pure function `zoneAt(sites, x, y, reach)` so it can be
reasoned about apart from the DOM.

## 2. Toolbar: measured overflow into the "more" menu

Generalise the hard-coded "snap and axis go in the menu on phones" into
*measure, and move what doesn't fit*.

- **Data in the markup.** Buttons that may leave the bar carry
  `data-overflow="N"` (lower N leaves first) and a short `data-tip` label for
  the menu row: axis 1, snap 2, replace 3, pan 4, line 5, erase 6, draw 7.
  Buttons with a dropdown (line type, flags, objects, settings) and "more"
  itself have none: they always stay (their menus open under the bar).
- **Fit.** `fitToolbar()` in toolbar.ts:
  1. Clear `.overflowed` from every item; show `#more`.
  2. Room = `innerWidth − 2 × EDGE` (`EDGE = 8 px`, plus the side safe-area
     insets read from a CSS variable/computed padding) so the bar always has
     a margin.
  3. While the bar's width > room and an overflow candidate is still visible
     (not `hidden` by layout), add `.overflowed` (`display:none`) to the
     lowest-N one.
  4. Separators: hide a `.sep` that would be first, last or next to another
     sep once its neighbours are gone.
  5. `#more` shows if it has anything in it: the overflowed items, plus map
     and clear in free draw. (So in versus on a phone, "more" appears with
     snap/axis/etc.; in versus on a wide screen it stays hidden as today.)
  6. If the active tool is overflowed, "more" gets `.on` so the user can see
     the tool they are on lives in there.
  `#tools` gets `width:max-content` so its measured width is its natural
  width (a fixed box at `left:50%` otherwise shrink-wraps to half the screen).
- **When.** From `layout()` (which shows/hides buttons per mode), on
  `resize` / `orientationchange` (rAF-debounced), and after `setTool`
  (for the `.on` hint only, no re-measure).
- **Menu rows.** `renderMore()` builds a row for each overflowed item, in bar
  order, from the button itself (icon from `data-icon`, label from
  `tipText()`), `.on` mirrors the button, click = `button.click()` then close
  the menu for tools (a tool pick is a choice) or re-render for snap/axis
  (toggles stay open, as today). Then map and clear in free draw.
- **Cleanup.** Delete `compact()` and the `#tools #snap, #tools #axis,
  #tools .sep { display:none }` rule in responsive.css; the measurement does
  it. `layout()` stops forcing `#more` hidden in versus; `fitToolbar` owns
  `#more`'s visibility.
- The ride bar (`#ride`, ≤ 5 buttons) fits on every phone; no change.

## 3. Check

- `pnpm typecheck`.
- Preview at 375×667, 390×844 portrait, 844×390 landscape, 1280×800:
  toolbar fully on screen with margin; right things in "more"; picking a tool
  from "more" works and lights "more"; versus drawing shows "more" on phones.
- Riding on touch emulation: a press in a gap goes to the nearest button by the
  power rule, slide gas→brake switches, release clears `.held`, taps on the
  track away from the zones still reach the canvas.

## Revisions after review

Touch zones:
- The window capture listener also swallows `pointermove`/`pointerup`/
  `pointercancel` for the pointers it owns: the canvas's own move/up code
  ignores pointer ids (pan, stroke, erase) and would otherwise be driven by a
  thumb on gas.
- Claim a touch only when its target is the canvas or inside `#touch` (no list
  of controls to keep up). `.lr`, `.act` and the buttons all get
  `pointer-events:none`.
- Filter by reach first, then take the least power distance among what's left.
- Screen edges: the point is clamped into the buttons' outer bounds on the
  left, right and bottom before testing, so the strip between the pad and the
  edge (and the corner) belongs to the nearest button, not the canvas.
- Hysteresis of 5 px when a sliding thumb crosses between hold keys; a pointer
  that started on turn or jump never becomes anything else.
- The owner map is the truth: a hold key is down while some pointer owns it.
  Release all on `blur`, `visibilitychange`, `pagehide`, and whenever
  `updateRideUi` hides `#touch`.
- Hidden (sled) buttons are skipped by computed `visibility`.
- No `?zones` overlay.

Toolbar:
- CSS owns the room: `#tools { left:0; right:0; margin-inline:auto;
  width:max-content; max-width:calc(100% - 16px - insets) }`, `.bar > *
  { flex:none }`; `fitToolbar` loops while `scrollWidth > clientWidth`.
- Separators get the lowest overflow rank: they leave before any button.
- Refit on `resize` and from a `ResizeObserver` on `#tools` (it shows again
  after riding on a phone); skip while the bar is not rendered.
- `fitToolbar` runs last in `layout()`. `setTool` marks "more" and re-renders
  its menu if open. Menu rows carry no `data-tool`/`data-icon`.
- Versus: "more" lists only overflowed tools (title "More tools").
- Menus get `max-width:calc(100vw - 16px)`.
