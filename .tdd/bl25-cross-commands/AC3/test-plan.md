# AC3 test plan: pickupStats(placed, runs)

## Interface assumed
`pickupStats(placed, runs)` exported from `scripts/lib/pickups.mjs`, pure.
- `placed`: the `items` array of `placedPickups` (`{ id, name, kind, x, y, region, secret }`).
- `runs`: `[{ name, events }]`, `events` as the timeline gives them: `{ type, tic, detail }`; for `type: 'pickup'`, `detail.tx` / `detail.ty` are strings (`'10'`) and `detail.thing` the sprite name. Only `pickup` events count.
- Returns an array, same order as `placed`, one element per placed item: all the item's own fields, plus
  `took` (runs with at least one matching pickup), `runs` (runs.length), `medianTic`, `firstTic`, `lastTic`.
- Match: `Number(detail.tx) === item.x && Number(detail.ty) === item.y` (position only). things.json has no sprite name,
  so "thing@tx,ty" reduces to the position, the same placed-at rule `run pickups` and `trace.mjs` use. Several placed items at one position are all credited.
- A run's take time for an item = the tic of its first matching event (a repeat is ignored).
  `medianTic` = median of those tics over the runs that took it (even count: mean of the middle two, as `median` in timeline.mjs);
  `firstTic` = min, `lastTic` = max of the same tics. All three `null` when `took` is 0.

## Files
Extend `test/unit/pickups.test.mjs`: change line 5 to `import * as P from '../../scripts/lib/pickups.mjs'; const { placedPickups } = P;`
(so a missing `pickupStats` fails only the AC3 tests, not the whole file). New `describe('pickupStats (BL25 AC3)')`.
Local helpers: `I(id, x, y, extra)` -> placed item; `pk(tic, tx, ty)` -> `{ type:'pickup', tic, detail:{ thing:'SHOT', tx:String(tx), ty:String(ty) } }`;
`R(name, ...events)`. No new files.

## Cases
Items: A (x10,y20), B (x30,y40), C (x50,y60), D (x70,y80).

| test | setup | assertion |
|------|-------|-----------|
| took counts the runs that took the item and runs is the total | 3 runs; A in all three, B in two, C in none | A took 3, B 2, C 0; every row runs 3 |
| a repeat pickup in one run counts once and keeps the first tic | run1 takes A at 40 and again at 60; run2 at 50 | A took 2, firstTic 40, lastTic 50, medianTic 45 |
| an item nobody took is listed with took 0 and null times | C untaken | row present, `took:0, medianTic:null, firstTic:null, lastTic:null` |
| medianTic is the middle tic for an odd count | A at 10, 20, 90 | 20 |
| medianTic is the mean of the middle two for an even count | A at 10, 20, 30, 41 | 25 |
| firstTic and lastTic are the earliest and latest first-take over the runs | A at 30 (run1), 10 (run2), 20 (run3) | firstTic 10, lastTic 30 |
| rows keep placed order and every item field, plus the five stats | placed in shuffled-id order | ids in input order; `deepEqual(row, {...item, took, runs, medianTic, firstTic, lastTic})` |
| only pickup events at the item's position count | run has a `kill` event with tx/ty of A, a pickup at (10,21), a pickup at (11,20) | A took 0 |
| a pickup at no placed position (a monster drop) is ignored and not listed | extra pickup at (999,999) | result length equals placed length; no row for it; other counts unchanged |
| a negative coordinate matches | item x -96, y -64; event tx '-96', ty '-64' | took 1 |
| two placed items at one position are both credited | A and A2 same x,y | both took 1 |
| no runs gives took 0 and runs 0 for every item | runs [] | all `took:0, runs:0`, times null |
| no placed items gives an empty array | placed [] | `[]` |
| inputs are not mutated | deep-frozen placed and runs | no throw, result equals a second call |

## Expected RED
Every test: `TypeError: P.pickupStats is not a function` (export missing). The AC1 tests in the same file still pass.
(The "no placed items" and "no runs" tests also fail this way, not by assertion; fine.)

## Notes
- No test depends on the AC1 `placedPickups` output; items are hand-made so AC3 fails only for its own reason.
