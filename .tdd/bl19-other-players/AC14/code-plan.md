# AC14 code plan (replanned for the owner split): `<player>/<run>` resolves only among that player's runs; a bare name stays the user's

Group G2 (AC13, AC14, AC15), replanned 2026-12-08. Obsolete AC14 plan overwritten. Depends on AC13 (`load` returns
`ownerRuns(who)`, `owners()`, `hasRuns()`, owner `pbRun`). Code-planner, read-only: no production code written.

## Tests this plan turns green (RED now, 8)
- T1 `someplayer/st04m60` is ambiguous, listing `someplayer/...` candidates (finished and attempts).
- T2 `someplayer/st04m603` resolves to the player's finished run.
- T3 `someplayer/st04m604` resolves to the player's attempt (ends at its death: milestones before endTic 40).
- T5 `someplayer/st04m602` resolves to the player's run, not the user's (same stem).
- T6 `SomePlayer/st04m603` (owner and run matched case-insensitively).
- T7 `nobody/st04m602`: stderr `no player nobody on this map` (wording change; the test regex is that text).
- T10 `someplayer/st04m603` on a map with no user runs (needs AC13's guard change).
- T11 `someplayer/pb` is the player's fastest finished run (`0:02.00` st04m602, tics 70).
GREEN guards that must stay green: T4 (bare `st04m602` = the user's), T8 (`no run matching someplayer/zz`), T9 (`pb` and
`regions` never name a player), T12 (`pb` with no user PB: `no PB for this category`, no player in stdout), and the
existing "ambiguous or unknown run name" test (bare names).

## Changes (scripts/query.mjs)

1. New `resolveOwned(load, name, { finishedOnly })` (next to `pick`, line ~277). Used only when the run argument contains
   `/`:
   - split at the first `/`: `owner = lower(part before)`, `run = lower(part after)`; both must match `[a-z0-9-]+`
     and the run part non-empty (else `usage`-style error `no run matching <name>`).
   - `!load.owners().includes(owner)` -> `fail(\`no player ${owner} on this map\`)` (T7).
   - `const p = load.ownerRuns(owner)`; `attempts = finishedOnly ? [] : p.attempts()`.
   - `run === 'pb'`: `p.pbRun` or `fail(\`no PB of ${owner} for this category\`)`; return it qualified.
   - candidates: exact name in `p.runs` then in `attempts` (returns at once); else the all-candidates rule:
     `hits = [...p.runs, ...attempts].filter(r => r.name.includes(run))` (finished listed first, then attempts).
     This is the rule for `<player>/` names only (choice 1 of the AC14 test plan); bare names keep `pick`.
   - none -> `fail(\`no run matching ${name}\`)` (T8 text unchanged, `name` as typed); more than one ->
     `fail(\`ambiguous run ${name}: ${hits.map(q).join(', ')}\`)` where `q(r) = \`${owner}/${r.name}\``. The regex in T1
     takes `someplayer/st04m60` as typed.
   - return the run as a copy: `{ ...r, name: \`${owner}/${r.name}\` }` (qualified; `pb: false`; its own complevel and wad,
     which come from its own index row, through `load`).
2. `pickAny(name)` (line ~410): `name` contains `/` -> `resolveOwned(load, name, { finishedOnly: o.finished })`; else
   `pick(runs, pbRun, name, attempts)` as today (user only). `pickAny` is the only per-run entry point, so every
   per-run command gets the rule (AC15 adds the output names).
3. `pick` (line ~277): unchanged. Bare names never see a player's rows (T4, T9).
4. `main()`: `load` is called once for the user (as now); `load` gives `owners()` and `ownerRuns()` lazily. The `--owner`
   option is not needed for `<player>/<run>`.
5. `pb` (bare) keeps its meaning: the user's `pbRun` (pb.json). A player's run is never `pb: true` (T9): the bare pool
   has no player runs, and the qualified copy sets `pb: false`.

## Minimal
- No `--owner` on per-run commands (refused as in AC13).
- Output names beyond the run field are AC15's (`compare`, `pickups`, `ammo`, `herding`, `weapons`, `fights --propose`).

## Risks
- Regression: a bare run name that matches a player's run stem. The user's pool has no player rows, so the bare name
  stays the user's (T4 guards it). The stem `st04m602` exists for both: `milestones st04m602` gives the user's run.
- A player name that is also a substring of the user's run text: `someplayer/...` only searches that player's rows.
- An owner folder under `attempts/` with no index rows still counts as a player (owners() includes it); its runs are empty,
  so `<player>/<run>` gives `no run matching`, not `no player`. Accepted; say so in the error if the owner has no rows
  (a detail for the implementer: check `ownerRuns(owner).runs.length` and the attempts before the owner check).
- The `someplayer/pb` rule is Q6 (fastest finished); a player's pb.json is not read here.
- `load`'s `fail` on a missing trace applies to the player's runs too (as today for the user).

## Order
1. Depends on AC13 steps 1-2 (`load` owner builder and `hasRuns`); T10 needs the guard change.
2. `resolveOwned` and `pickAny` routing. Run T1, T2, T3, T5, T6, T7, T10, T11; T4, T8, T9, T12 and the existing
   "ambiguous or unknown run name" test stay green.
3. `npm test`.

## Choices and defects for the user
- Choice 2 (AC14 test plan): T7 wording `no player nobody on this map` (plan) instead of `no run matching`.
- Choice 3: `someplayer/pb` kept (Q6); T11 is the only test of it.
- T1 needs the all-candidates rule for `<player>/` names only (plan); bare names keep finished-first.
- Fixture note: T2/T3/T5/T6 times depend on `runTrace`/`simpleTrace`; no fixture change needed for AC14 (the timing
  defect in AC13 affects AC15 only).
