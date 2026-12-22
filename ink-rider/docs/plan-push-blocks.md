# Loose blocks: how they work

Boxes of any size, made of foam, wood, stone or iron, that fall, slide, tip,
stack and get pushed about.

## The physics (`src/physics/blocks.ts`)

A small rigid-body engine for boxes, stepped with the rides at 240 Hz: gravity
(and wind, zero-G bubbles), contacts with the track's lines, with each other
and with the moving objects, friction, and sleep once still. Contacts are
solved with impulses kept from one step to the next, so stacks stand.

A block takes part in the rest of the game as four moving sides (`PUSH`
movers). A ride or the runner that overlaps one shares the way out with it by
mass (`giveWay`), so a truck knocks a crate away and stops at a big iron one.

Weight is size × what it's made of. A 60 px box: foam 9, wood 36, stone 90,
iron 216. The runner is 70.

## Pushing

Running into a block, the runner asks it to move (`shove`): the heavier, the
slower, and past about 320 it doesn't budge. One with something solid behind it
is `braced`, and stops the runner as a wall does. While it moves, the push
animation goes by distance covered, so the feet don't slip; when it won't
move, the runner strains on the spot.

Blocks can be stood on, jumped off, grabbed by the edge and climbed. A heavy
one (stone or iron) falling from high up flattens the runner.

## Together (`src/game/blocks.ts`)

Everyone steps every block for themselves. A block belongs to whoever moved it
last, and they tell the others where it is ten times a second while it moves
and once when it has come to rest. A new start puts all of them back.

Blocks nobody touched (they fell, a pendulum hit them) are told of by the
player with the lowest id among those riding. If the server drops a message,
the resting places go out again.

Two people pushing the same block at the same moment take turns owning it, so
it may twitch a little.
