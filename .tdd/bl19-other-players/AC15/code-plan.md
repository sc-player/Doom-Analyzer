# AC15 code plan: every per-run analysis takes `<player>/<run>` and names it; a route keeps a reference run (user first, else a player's); each player's route stats sit in their own fight data

Group G2 (AC13, AC14, AC15), replanned 2026-12-08 (state.json decisions 05:38 and 08:44). Obsolete plan: none (this file is new).
Depends on AC13 and AC14. Code-planner, read-only: no production code written.

## Tests (RED now: P1, P2, P4, P5, P6, P7, P8; GREEN guards: P3, P9, P10)
- P1 `compare st04m602 someplayer/st04m603 --json`: `c.a.name`, `c.b.name` (needs an output change, see Defects).
- P2 every per-run command takes `someplayer/st04m603` and prints it (see Defects: 6 of the 10 commands print no run name).
- P4 `outline someplayer/st04m603 --weapons --json`: complevel 9, model boom (the run's own row).
- P5 `fights --propose someplayer/st04m603 --json`: `reference` `someplayer/st04m603` (the user never ran that route).
- P6 `fights --propose someplayer/st04m602 --write --route record`: the route's reference stays `st04m602` (the user's).
  Fails also on the existing route id (see Defects).
- P7 zero-user map: `fights --propose --write` writes `reference` `someplayer/st04m602`; `fights --build --owner someplayer`
  writes `someplayerm/analysis/fight-data.json`; no `strg04m/analysis/fight-data.json`.
- P8 `fights --build --owner someplayer` keeps the user's keys and lists the player's runs on `record` (fixture defect, see
  Defects; the code already writes the owner's file, it is the links that fail).
- P3, P9, P10: guards (regions identical; user `record2` empty; reference identical in fights.json and both views).

## Changes (scripts/query.mjs)

1. Per-run name output: `pickAny` (AC14) returns the qualified copy, so `name` is `someplayer/<stem>` in: `compare`
   (`a.name`/`b.name`, `rowsOf` keys), `pickups` (`who`), `ammo` (`run`), `herding <run>` (`run`), `weapons <run>` (`runs`),
   `fights --propose` (`reference`), `outline` text (no name today; unchanged), `groups <run>`, `route`, `sectors`
   (no name in their output today; unchanged shape, see Defects).
2. `compare` (line ~449): the JSON gets the two names additively: `out({ a: { name: a.name }, b: { name: b.name }, ...c }, ...)`
   for `--by milestones` only (the user's `compare --json` gains two keys: a visible change, see Risks).
3. `thingNamer` (line ~429): built from the user's runs' events; when a player's run is picked, the events of that owner's
   runs are added (`thingNamer({ things, events: [...runs, ...picked owner runs].flatMap(events) })`). Only when a player's
   run is named, so user-only commands are unchanged.
4. `fights --propose` (line ~820): `r = pickAny(args[0])`. With no run argument and no user PB: fail with
   `no PB of yours in this category: name a run (e.g. someplayer/pb)` (see Defects, P7). Then the reference:
   `const reference = referenceOf(propose, userRuns)` (new in `fights.mjs`, below); `doc.reference = reference` and
   `addRoute(..., { reference })` (line ~830) use it. A user run keeps `r.name` (bare).
5. `fights --propose --write` with `--route R` for an existing id: unchanged (`addRoute` throws; see Defects, P6).
6. `fights --build --owner <player>` (line ~897): unchanged. It already writes `<player><code>/analysis/fight-data.json`
   from the owner's runs and attempts; the route entries list the owner's runs and attempts with `reference` copied from
   `fights.json` (`routesOf`). Confirmed by the probe: the owner's file has the same keys as the user's.
7. `load` (AC13): owner runs are bare-named; qualification happens only in `resolveOwned` (AC14).

## Changes (scripts/lib/fights.mjs)

- New pure helper `referenceOf(run, userRuns)`:
  - `run`: `{ name, owner, units }` (`units`: the milestone-unit keys from `unitsOf`, in order).
  - `userRuns`: `[{ name, kind, end, units }]` (the user's finished runs and attempts, with their unit keys).
  - A user's run (`owner` empty): returns `run.name`.
  - A player's run: the first user run with equal `units` (finished before attempts, then tic order) returns its bare
    `name` (the user ran the route); else returns `${run.owner}/${run.name}`.
  - Pure; the caller passes the keys. Rule of decision 2026-12-08 05:38: the user's run first when the user ran the route,
    a player's only when the user never did. Choice for the user: "ran" = equal unit keys, finished or attempt (plan).
- No change to `addRoute`, `routesOf`, `proposeFights`, `fightSpans`, `outline`.

## Changes (scripts/lib/fightdata.mjs, scripts/category.mjs, scripts/lib/category.mjs)

None. The route's `reference` already passes through `routesOf` into each view's fight data (`routeData.reference`), and
`category.mjs update` already builds each owner's view (AC10). P7 and P10 use the existing paths.

## Test fixture (needs the user's approval; the test files are hash-locked)
- Shared fixture timing (AC13 defect 1): tag 3 and tag 4 are 40 tics apart, so every run has one merged unit
  `exit+line:12+tag:3+tag:4`; `record`'s declared units do not match, and the attempt `st04m604` (tag 3 only) cannot link to
  any route with a merged unit. P6 and P8 need a fixture change before they can pass (re-timing, or a route that declares the
  merged key and no attempt link). P7 is not affected (it writes from the player's own propose).
- P2 `ammo`: the ammo-column trace variant exists (`withAmmo`).

## Minimal (not in AC15)
- The route section for a player is the owner's fight data (AC10 already writes it): no new file, no new key.
- A player's pb.json and per-owner brief files: not used.

## Risks to the user's outputs (must stay identical)
- `compare --json` gains `a` and `b` keys (names). Text output unchanged. Choice for the user (see Defects, P1).
- `fights --propose` for a user run: `reference` unchanged (`r.name`). `fights.json` written for a user propose is byte-identical.
- `thingNamer`: user-only commands use the user's events only (no change); a picked player's events join only in that command.
- `fights --propose` with no run and a user PB: unchanged; with no PB it now fails with the new message instead of
  `no PB for this category` (exit 1 in both cases).
- The reference rule changes nothing for a user's own propose or for routes the user ran (P6's intent).

## Defects in the approved tests (for the user; no test changed)
1. P2: `milestones`, `route`, `sectors`, `pickups`, `groups` and `outline` print no run name in JSON or text today (the
   user's output has no name either). The test expects `someplayer/st04m603` in stdout for all ten commands. Options:
   (a) drop those six from the name check (they are proven by their own milestone/tic assertions, T2, T3); (b) add a
   `run` key to their JSON (additive; changes every user JSON of those commands). Plan assumes (a).
2. P1: `compare --json` has no `a`/`b` names today (`compareRuns` returns segments and total). Options: additive keys
   (plan, see Changes 2) or drop the `c.a.name` assertion.
3. P6: `fights --propose ... --write --route record` on a fights.json that already has `record`: `addRoute` throws
   `route record already exists` (exit 1); the test expects exit 0 and the old reference. Plan: keep the error (today's
   behaviour); the test should check the reference of `--propose` JSON (no `--write`) instead.
4. P7: `fights --propose --write` with no run argument on a zero-user map has no PB to default to. The test expects the
   fastest run of any owner, i.e. a pooled default. Plan: fail with the message above; the test should pass
   `someplayer/pb` explicitly (no pooled fallback, decision 08:44). Choice for the user.
5. P8: fixture timing (above). Its `rec.attempts` assertion (`st04m604`) cannot pass under any route the fixture can
   declare for `record`.

## Order
1. Depends on AC13 and AC14 (`load` owner builder, `resolveOwned`, qualified copies).
2. `referenceOf` in `fights.mjs` with unit-level checks in the test run (no new test file; covered by P5, P6).
3. `query.mjs`: `compare` names (after the user's approval of Defect 2), `thingNamer` union, `fights --propose` reference and
   the no-PB message. Run P1 (if approved), P4, P5, P7 (if the test is changed to `someplayer/pb`), P2 (for the commands
   kept by the approved choice).
4. Fixture decision (Defect 5 / AC13 defect 1), then P6 and P8.
5. `npm test`: every existing test stays green; the user's outputs match the saved fixtures (A1, A2, P3, P9, P10).
