# AC19 code plan: a player's run names are owner-qualified

Planned 2026-12-09 from the RED tests (query-cli, query-attempts-as-runs, query-fights, describe "BL19 AC19") and
`scripts/query.mjs`, `scripts/lib/fights.mjs`, `scripts/lib/fightdata.mjs`, `scripts/lib/brief.mjs`. No code written.

## Changes

### 1. `scripts/query.mjs`, `load()` / `buildOwner(who)` (the source of every name)
- `makeRun` fields for both the finished runs (line ~137) and the attempts (line ~155): add `stem: stem(r.file).toLowerCase()`
  (bare, always) and set `name: who ? `${who}/${bareStem}` : bareStem`. The qualifier is `who` of that owner (`buildOwner`
  is per owner, so `ownerRuns(other)` qualifies with its own owner).
- `outside` note (line ~117) then lists qualified names automatically (fields.name).
- Nothing else in load changes: `sort` by `name` keeps the same order within one owner.

### 2. `scripts/query.mjs`, `pick()` (line ~295) and `resolveOwned()` (line ~318)
- `pick`: match on `r.stem` (not `r.name`) for the exact and `includes` tests, so a bare `st04m603` under `--owner someplayer`
  still resolves (T16). Ambiguity message keeps `r.name` (qualified: T12 expects `someplayer/st04m602, someplayer/st04m603`).
  For the user, `stem === name`, so no change.
- `resolveOwned`: `qualified = r => ({ ...r, owner, pb: false })` (no second prefix; `r.name` is already `owner/stem`).
  Exact and includes matches compare the bare part: `r.stem === run`, `r.stem.includes(run)`. Ambiguity list uses `r.name`.
  The `pb` branch is unchanged. This removes the `someplayer/someplayer/` double qualification (T16).

### 3. `scripts/query.mjs`, owner PB (line ~391-395, the categories builder)
- For an owner (`o.who` non-empty) only: `pb.file` = `${owner}/${pb.file}` (T11 expects `^someplayer/st04m602`), and
  `pbRun` = `${owner}/${stem}` (T11 expects exactly `someplayer/st04m602`). The user's `pb.file` and `pbRun` stay as today.
- Check that `pbGroups` / `pbRun` for the owner (line ~432, `load(..., { owner: who })`) take `pbRun.name`, which is now qualified
  and matches the runs' names used in `groupSpans`. Expected to be fine; verify in step 5.

### 4. `scripts/query.mjs`, the no-detail-trace error (line ~136)
- `fail(`no detail trace for ${name} ...`)` with `name` = the qualified name (`${who}/${stem}` or bare). T12 expects
  `no detail trace for someplayer/st04m602 ` (a space after).

### 5. `scripts/query.mjs`, the attempts `noTrace` list (line ~1017-1020)
- `missing` maps each row to the qualified file: `owner ? `${owner}/${x.file}` : x.file` (keeps `.lmp`, as the user's list does).
  T10 needs `someplayer/st04m606` in the JSON and no bare `"st04m606` (regex accepts `someplayer/st04m606.lmp`).
- `attempts[].name` is already qualified by step 1 (attempts use `makeRun`).

### 6. `scripts/query.mjs`, the fights --build input (line ~1009) and fights --propose input (line ~937)
- Both build `{ name: r.name, ... }` for `fightData` / `fightsPropose`. Change `name: r.name` to `name: r.stem` in the
  fights --build input (line ~1009, the one that calls `fightData({ doc, runs: input })`), so `fight-data.json` stays bare.
- `referenceFor` (line ~486): `referenceOf({ name: r.stem, owner: r.owner, units }, userRuns())`, and the fall-back `r.name`
  becomes `r.stem` for a bare route reference. Keeps fights.json references bare for a player's route (test line ~442 of
  query-fights).
- Line ~937 (`fights --propose`, the `input` before routes): same `name: r.stem` change, so `fights.json` names stay bare.
- `userRuns()` (line ~483) uses `r.name`: user's runs are bare, so no change needed; use `r.stem` anyway for safety.

### 7. `scripts/lib/fightdata.mjs`
- No change in the module. It keeps using `run.name` as its internal key (`byName`, `endDetail`), which the input now supplies
  as the bare stem (step 6). Its output (`runs`, `attempts`, `through`, `endedIn`, `milestones`) is then bare.
- Alternative considered (not chosen): output `run.stem` inside fightdata.mjs. That needs a separate key, since `byName` is
  keyed by `run.name`. The input-side change is smaller.

### 8. `scripts/lib/brief.mjs`
- No change. The text line `PB 0:02.00 (someplayer/st04m602)` and JSON `pbRun` come from `cat.pbRun` / `pbTime(cat.pb)`,
  which step 3 changes. `map.owner` line unchanged.

### 9. Herding, weapons, groups, bursts, sections, routes, runs, compare
- No code change. Each reads `r.name` from `load()`, so the qualified names flow through. `compare` / `ammo` pass through
  `pickAny` (T2, T13 guards). `weapons <run>` heading uses `chosen[0].name` (T8 heading).

## Minimal

- Not in this AC: `compare --owner` (choice 2 in the test plan), the stderr "outside every region" note wording (T not
  covered), and any change to `fight-data.json` shape beyond the names.
- No new CLI option, no new file, no change to `index.csv` or to the on-disk layout.

## Risks

- Double qualification: `resolveOwned` / `pickAny` would prefix an already qualified `r.name` (step 2 removes the prefix).
- `pick` matching `r.name` for owner runs breaks bare `<stem>` under `--owner` (step 2 matches `stem`).
- `fight-data.json` and `fights.json` references would turn qualified if the input uses `r.name` (step 6 uses `r.stem`).
  T14 is a GREEN guard that breaks if step 1 lands before step 6, so step 6 comes first.
- The user's output must not change: `stem === name` for `''`, and no code path adds a prefix when `who` is empty (T15).
- `referenceOf` falls back to `run.name` for an owner run with no matching user run; step 6 passes `stem` so the fallback
  stays bare (query-fights reference test, line ~442).
- `pbGroups` / `regionRouteGroups` / `killBursts` / `sectionTable` match runs by `name`. Both sides come from the same owner's
  load, so they stay consistent; verify with the bursts and routes tests.
- Sorting by `name` within one owner is unchanged, so `sections`, `routes`, `groups` row order does not change.

## Order

1. Add `stem` to `makeRun` fields (both callers); change fights --build input and fights --propose input to `r.stem`;
   `referenceFor` falls back to `stem`. Run `node --test test/unit/query-fights.test.mjs`: T14 and the reference test stay
   green (names still bare; nothing qualified yet).
2. `load()`: set `name` to `owner/stem` for owners (`buildOwner`). Then fix `pick` (match `stem`) and `resolveOwned`
   (no second prefix; match `stem`). Run `node --test test/unit/query-cli.test.mjs test/unit/query-attempts-as-runs.test.mjs`:
   T1, T3, T4, T5, T6, T7, T8, T9 and the attempts `attempts[].name` part go green; T2, T13, T15, T16 stay green.
3. Owner PB `pb.file` / `pbRun` qualified (query.mjs ~line 391-395). T11 green.
4. No-detail-trace message uses the qualified name (line ~136). T12 green (detail part).
5. `noTrace` qualified (line ~1017). T10 green.
6. Re-run all three files, then `npm test` (unit tier) and `npm run test:integration`. The user's outputs are unchanged
   (T15). Also check `query.mjs <map> fights --build --owner ...` output in the sandbox is bare (T14).

## Expected result per step

- After 1: T14 green (unchanged), reference test green.
- After 2: T1, T3-T9 green; T12 ambiguous-run stderr green; T16 green.
- After 3: T11 green. After 4: T12 green. After 5: T10 green.
- All 11 RED tests green; GREEN guards T2, T13, T14, T15, T16 stay green.
