# Plan: shared pickups, traps and shots across the room

## What's wrong today (checked in the code)

- **Pickups are per rider.** `game/pickups.ts` keeps `taken` (a local Map) and
  sends nothing when you ride through one ("Pickups are per rider ... so nothing
  is sent"). Everyone can take the same taco, bomb or coin.
- **Coins in versus** are counted per player (`vs.coins`, `coin {r, id}`): every
  player can take every coin once each.
- **Trap lines are per ride.** `physics/body.ts` keeps `ride.crumble`
  (Seg → ride time). A trap crumbles only on the screen of whoever rode it;
  everyone else still sees it and can ride on it.
- **Tennis balls pop per ride** (`popped` WeakMap in `game/hazards.ts`): a ball
  that hit someone keeps flying on everyone else's screen, and can hit them too.
- **Homing missiles lock per client**: a missile locked on A flies straight on
  B's screen and can also lock on B, so one missile can hit two riders. Its
  burst is already shared (`blast {m}`).
- Already shared and fine: mines (`boom {id}`), bolts (`fire`/`hit`), bombs
  (`bomb`/`bboom`), blasts.
- Also a trap: `resetPickups()` runs on every parked spawn (switching vehicle in
  free draw), which would undo shared state locally. Resets must only happen
  on transitions that every client goes through together.

## Research summary (sources in the review notes)

- Send events, not state; one message per event; timers worked out locally from
  a shared timestamp (no respawn messages). WebSocket is TCP: no acks or resends.
- Contested pickups: predict locally (take it at once), let one rule pick a single
  winner, and undo the effect on the rare loser. Photon/Colyseus do it with a
  host/server confirming. Idempotent one-way events (a crumble) need no
  arbitration: first trigger wins, repeats are ignored.
- Late joiners get one snapshot of persistent state; in-flight projectiles can be
  skipped (short-lived). Host migration is free if every peer applies every event.
- Batch events into as few messages as possible.

### Choice: timestamp tie-break, not host arbitration

Every claim carries the **shared clock** time it happened (`Date.now() +
net.clockOffset`; the offset is already worked out from pings but unused). Every
client keeps, per thing, the claim with the **earliest (time, player id)**. Every
client sees every claim (the relay forwards all of them), so they all end on the
same winner. They get there with no host round trip, nothing to resend when the
host leaves, and one message per claim. A client that learns it lost undoes what it can (see below).
Host arbitration would also work, but it needs a request and an answer, special handling while
the host changes, and the same undo logic anyway. "First" is decided by a clock
that may be off by tens of ms between players, which is fair enough for a party
game, and it never disagrees between clients.

## Design (revised after review 1)

Two layers, so the network mechanism knows nothing about tacos or traps:

- **`src/net/claims.ts`**: the mechanism. A store of claims `key → {by, at}`, the
  merge rule, batching, the epoch, the late-joiner snapshot, resend after a
  throttle, and undo callbacks for our own claims. Policy comes from hooks.
- **`src/game/claims.ts`**: the policy. What each key means (object, trap
  segment, ball), how long until it's back, whether a sender's claim is believable,
  what the epoch is (from the mode), and what happens when someone else takes something
  (a mine's blast). It sets the hooks.

### Shared clock

`sharedNow() = Date.now() + net.clockOffset`. The offset comes from the
lowest-RTT pong so far, not the latest. When the first pong lands, our claims
made before it are shifted by the new offset. `sceneTau()` in free draw uses
`sharedNow()` too, so ball and missile numbers `k` match between devices whose
clocks differ (this also fixes the existing `blast {m}` key on such devices).

### Merge rule (every client the same, on `at` exactly as sent)

For key K holding `old`, a claim `c`:
1. `c.at >= old.at + back(K)`: the thing had come back, so this is a new take.
   `c` replaces `old` (no contest).
2. Otherwise it's a contest: the smaller `(at, by)` stays. If ours is replaced,
   its undo runs.
`back(K)` comes from the policy: a pickup `respawnMs()`, a coin or a mine while racing
∞, a trap `TRAP_DELAY + TRAP_BACK`, a ball ∞. `respawnMs()` reads rules and
the map's flags, which are the same on every client. `at` is never changed on
receipt. A claim more than 30 s from our clock is dropped (it's garbage).

### Epoch: claims belong to a round

Each `took` carries `e`, the epoch: `free`, the menu screen name, `r<n>` (race
n), `v<round>` (a versus race phase). Claims from another epoch are dropped,
so a claim racing a reset can't leak into the next round, and a late joiner's
snapshot lands on the right round.
- The policy says which epoch we're in. `claims.ts` checks it each frame, and when
  it changes it drops the old claims. A claim that holds "while racing" (a mine
  gone for the match) is kept within a versus match.
- Full clears at mode boundaries (every client runs these): a new screen
  (`applyScreen`), a new versus match (applyVs's new-match branch, `stopVersus`),
  a new race (`resetRace`, `stopRace`).
- **Versus draw phase**: epoch `null`, which means local only. Test rides take pickups
  and set off mines just for you (as today). Nothing is sent or applied.
- `spawn(paused)` no longer resets pickups (switching vehicle in free draw would
  undo shared state on one screen).
- `objClears` (a wipe or a map load) no longer forgets claims: map files load on
  each client separately, after a snapshot may have arrived. Claims for keys we
  don't have (yet) are kept (the store is capped at 3000) and looked up when used.

### Wire: one message type, batched

```
took {e, l: [key, at, key, at, ...]}          live claims (by = sender)
took {e, l: [key, at, by, ...], s: 1}          the host's snapshot to a joiner
```
- **Leading-edge throttle**: the first claim after a quiet spell goes out at once, so a
  pickup has no added delay. Claims in the next 100 ms are batched into one message.
  Riding a long freehand trap sends at most 10 a second, usually 2–4.
- Replaces `boom {id}` (mines) and `coin {r, id}` (versus coins).
- Our claims from the last 10 s are resent once after the server says `throttled`
  (it may have dropped one). The merge is idempotent, so a duplicate is harmless.
- Received claims are dropped from versus or race spectators (`vsHidden`/`raceHidden`), and from
  senders whose last pose is far (>600 px) from the claimed thing, as `boom`
  and `coin` are checked today.

### Per thing

| Thing | Key | Claimed when | Back after `at` | If we lose |
|---|---|---|---|---|
| Collectable (taco, zero-G, reverse) | obj id | ridden through (effect applied) | `respawnMs()` | the effect's previous end restored (undo) |
| Coin (versus race) | obj id | ridden through (counted) | ∞ in the round | no point; "X got it first" |
| Item (bomb, laser...) | obj id | ridden through, hands were empty | `respawnMs()` | hands emptied if still holding it |
| Mine | obj id | touched | racing ∞, else `respawnMs()` | nothing (both blew up) |
| Trap line | seg id | first touch | gives way `TRAP_DELAY` after, back `TRAP_BACK` (4 s) after that | nothing (earliest wins) |
| Tennis ball | `b:<obj>:<k>` | pops on a rider | ∞ (each ball flies once) | nothing |

- **Coins**: `vs.coins`, the `coin` message and the `cn` wire field go.
  `scoreRound` (host) counts coin claims in `spent`, one point each for its `by`.
  A claim that arrives after scoring is lost, as today.
- **Traps** (`physics/body.ts`): `ride.crumble` goes. The physics reads a hook,
  `traps.at(seg)` (shared ms or undefined), and a step clock, `traps.now` (shared ms of
  *this physics step*: `simulate` sets it to `sharedNow() - acc` and adds DT per
  step), so a frame of several steps doesn't give way early. A touch calls
  `traps.touch(seg, now)`, which claims it. Drawing uses `sharedNow()`. Our crash
  timing doesn't change: ride time and step time advance together.
  Change in behaviour: a trap is down for everyone for 4 s, and a respawn no longer
  brings it back early. The README will say so.
- **Balls**: the per-ride `popped` WeakMap, `poppedOn`, its use in
  `render/objects.ts:133` and the `movers.onPop` bookkeeping now read the shared store. A
  popped ball is gone for everyone.
- **Missiles**: no lock claims and no remote homing (cosmetic, a message per
  near pass, a second simulation). The real bug is that when `blast {m}`
  arrives for a missile homing on us, our copy keeps flying. Fix: in
  `stepMissiles`, `if (h && shown.has(key)) h.dead = true`. So the first rider hit
  stops it for everyone, within the network delay.
- **Bolts and bombs**: already shared. Bombs keep ignoring traps, so every client
  rolls them the same.
- `goneObjs`, `setGone` and the `g` field in the `vs`/`race` wires go (mines are
  claims now).

### Late joiners, host changes

- The host answers `need` with `menu`, `vs`, `race`, the track, flags, **then**
  `took` (snapshot, the current epoch). The earlier messages set the joiner's epoch,
  so the snapshot is accepted.
- Host leaves: nothing to do. Every client has every claim.

## Files

- new `src/net/claims.ts` (mechanism), new `src/game/claims.ts` (policy)
- `src/net/socket.ts` / `room.ts`: `sharedNow`, lowest-RTT offset, route `took`,
  drop `boom`/`coin`, snapshot on `need`, resend on `throttled`, doc table
- `src/game/pickups.ts`: claims instead of `taken`; mines by claim; undo
- `src/game/effects.ts`: `addFx` returns an undo
- `src/physics/body.ts`, `src/render/trackLayer.ts`: shared traps via hooks
- `src/game/hazards.ts`, `src/render/objects.ts`: shared ball pops; missile fix; `sceneTau` shared
- `src/game/ride.ts`: step clock; no reset on parked spawn
- `src/mode/versus.ts`, `race.ts`, `menu.ts`, `src/track/objects.ts`: epoch,
  clears, coin scoring, drop `goneObjs`/`g`/`cn`/`coin`
- README

## Verify

- `pnpm typecheck`, `pnpm build`.
- Two tabs on the mock rooms server (`?room=CODE`): free draw, take a pickup in A,
  and it's gone in B, then back for both after the respawn time. Ride a trap in A and it
  crumbles in B, then comes back. A mine in A blasts and disappears in B. Count the
  `took` frames.
- Contest, in the console: feed `onTookMsg` an earlier claim for something we hold,
  and the hands empty. A later claim after the respawn is a new take, not a contest.

## Revision after review 2

- **Epoch = scope + round.** `claimRules.epoch()` returns `{scope, round, local}`;
  the wire carries `e: "scope:round"`. Scopes: the menu screen (`freedraw`, ...),
  `r<n>` for race n (round 0, every phase: load, race, results), `v` for versus.
  Versus round = `2·round` while drawing (`local`: test rides stay on your screen)
  and `2·round+1` from the race through results/final (so `scoreRound` still sees
  the coins). Changing round drops the claims `keep` doesn't keep (mines gone
  while racing survive the whole match); changing scope drops everything. A new
  versus match clears explicitly (applyVs's new-match branch, `stopVersus`), so
  the plain `v` scope is safe.
- **Claims ahead of us are held, not dropped**: a `took` for a later round of our
  scope, or another scope, waits up to 3 s and is applied if we get there
  (clients switch rounds when the host's message reaches each).
- **Merge is symmetric**: `|c.at − old.at| ≥ back` → the later stays, whichever
  arrives first (a resent or late old claim can't evict a retake).
- **`back` is frozen per claim** when it lands, so a later rules or flags change
  can't make clients disagree about a claim they already hold.
- **Nothing is sent before the first pong**; claims made before it are moved onto
  the offset when it lands (none went out with the wrong clock).
- Trap step clock: `simulate` sets it to `sharedNow() − acc·1000` *after*
  `acc += dt`, then adds `DT·1000` per step.

## Fixes from the code review

- The host's list goes to a joiner while drawing too (mines gone this match).
- Claims are flushed before `finish`/`out`, so a coin taken at the line isn't
  dropped as coming from a player who's done.
- Claims from before joining a room are cleared on `welcome`.
- If `claim` fails at the last moment, the pickup's effect is undone at once.
- Pruning drops long-landed ball keys before any claim that still holds.

## Checked in the browser (two and three tabs on the mock server)

- A took a taco, a bomb and two trap segments: four `took` messages; B's claims
  were identical; B, riding 0.6 s behind, fell through the trap and got neither pickup.
- Both came back on B by the clock with no message.
- An earlier claim from another player took A's laser out of A's hands, with a toast;
  a claim from a far-off rider and one from another round were ignored.
- A third player joining late got the whole list (a mine already set off was gone).

## Fixes from the second code review

- A parked spawn in a local epoch (a versus test ride) forgets the claims that
  stayed on our screen, so a fresh test ride has everything back.
- Every `took` goes out in messages of at most ~8 KB (`sendList`); a newcomer's
  list holds only what is still gone, sent 50 ms apart.
- Undos are kept for `RESEND_MS + AHEAD_MS` (plus slack), as long as an earlier
  claim can still reach us; an effect's undo leaves a newer one of the same kind alone.
- Claims wait in batches tagged with their epoch until the clock is known and
  the socket is open, so neither a round change nor a reconnect loses one.
