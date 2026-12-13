# AC13 code plan (replanned for the owner split): the user's aggregates come only from the user's rows; each owner gets its own with `--owner`; a map with no user runs works

Group G2 (AC13, AC14, AC15), replanned 2026-12-08 after the owner-split decisions (state.json, 05:38 and 08:44). Obsolete
AC13 plan (pooled reference) overwritten. Code-planner, read-only: no production code written.

## Tests this plan turns green (RED now, 8)
- B1 `brief` text and JSON ignore a player's runs (`finished` 2 today, `complevels` ['9','21']).
- B2 `regression: brief's route best time` (`timeOf` keyed by stem; the player's row wins).
- C1 zero-user statistics exit 0 (`runs`, `deaths`, `attempts`, `weapons`, `herding`, `groups`, `fights`, `brief`).
- C2 `sections`, `routes`, `bursts`, `regions` with no user PB: exit 0, JSON object with `note` (text: the note first).
- D1 `brief --owner someplayer --cat m --json` (`m.pb.file`, `m.pb.time`, `m.finished` 2, `m.attempts` 1, complevels ['9']).
- D2 `attempts --owner someplayer --cat m --json` (exactly `st04m604`; att.txt RED today).
- D3 `runs --owner someplayer --json` (the two finished runs and the attempt; no user run).
- D4 `brief --owner someplayer` on a zero-user map.
GREEN guards that must stay green: A1 (statistics identical with and without others), A2 (`fights --build` bytes), A3,
A4, B3, P3, P9, P10, T4, T8, T9, T12.

## Test defects found while planning (for the user; see also AC15)
1. Fixture timing (test/helpers/others-fixture.mjs, approved, hash-locked): `runTrace` puts tag 3 and tag 4 40 tics apart
   (the player's 25), under the 2 s (70-tic) unit rule, so a run's units are ONE merged unit `exit+line:12+tag:3+tag:4`
   (`routes --json` shows it), not the `['tag:3','tag:4','exit+line:12']` the fixture's `record` route declares. The
   fight data then links no run to `record` (checked: `fights --build` gives `record` runs []). The player's attempt
   `st04m604` (tag 3 only) cannot link to a merged-unit route either. So D-tests that need `record` links (AC15 P6, P8)
   cannot pass as written. Options for the user: (a) re-time the shared fixture (tag 4 at least 70 tics after tag 3 in
   every run) and update the tic expectations of T1-T12 and A-tests, or (b) declare `record` with the merged key and drop
   the attempt assertion of P8. Not decided here.
2. B4 is dropped (already in the test plan): AC17 owns the player-folder warning. The brief warning still names the
   player's folder for now; the text tests strip that line.

## Changes (scripts/query.mjs)

1. `load(mapPath, code, { detail, owner })` (line ~94): split the body into `buildOwner(who)` returning
   `{ runs, attempts, pbRun }` built as today, with two differences:
   - the pb flag: `pbFile` only for the user (`who === ''`, from `strg04m/analysis/pb.json`); players' runs have `pb: false`;
   - `pbRun`: user: `runs.find(r => r.pb)`; a player: `runs[0] ?? null` (runs are sorted by timeTics; the fastest finished
     run of that owner, the Q6 rule; a player's pb.json is not read).
   `load` returns `{ ...buildOwner(owner), ownerRuns: who => memo buildOwner(who), owners(), hasRuns(), things, regions, dir,
   lines, wad }`.
   - `owners()`: distinct non-empty `owner` values of `index.csv` rows, plus the sub-folder names of `dir/attempts/`
     (sorted, lower case). Used by AC14 for "no player X on this map".
   - `hasRuns()`: some index row (any owner) with `time !== ''` and `countsFor(r, code)`. Used by the guard in `main()`.
2. `main()`: the guard `if (!runs.length) fail(no finished runs for category ...)` (line ~427) becomes
   `if (!hasRuns()) fail(...)` with the same text: it fires only when no run of any owner exists in the category.
   Zero-user maps then reach the commands.
3. `--owner` validation (line ~401): accepted by `brief`, `runs`, `attempts`, `deaths`, `sections`, `routes`, `bursts`,
   `weapons`, `herding`, `groups`, and `fights --build` (as now); still refused by per-run commands (AC14/AC15 name
   players in the run argument) and by `regions` (map-level). Name must match `^[a-z0-9-]+$`. The check moves to a
   `OWNER_COMMANDS` list.
4. No-PB handling (`sections` line ~491, `routes` ~529, `bursts` ~578, `regions` ~1002): instead of `fail('no PB for this
   category')`, a helper `noPb(command)` prints and exits 0: JSON `{ note, ... }` (an object with the command's empty
   result: `sections` `{ note, sections: [] }`, `routes` `{ note, routes: [], branches: [], none: [] }`, `bursts`
   `{ note, bursts: [] }`, `regions` `{ note, regions: [] }`); text: the note as first line. Note text (contains "PB" and
   "this category"): `no PB of yours in this category: <command> has nothing to show; for a player's use --owner <player>`
   (regions: `... regions is map-level: it needs your PB here`). The old fail text is not used anywhere else.
5. `fights` with no run argument and no PB (line ~906, `pickAny(undefined)`): the same note, exit 0 (C1 needs exit 0; the
   test does not check its JSON shape beyond parsing it). With a PB it is unchanged.
6. `deaths` (line ~669): the file is `attemptsFile(o.owner)` (line ~671 uses `attempts.csv` today); a missing file gives
   `rows = []` (no fail). Text: `0 attempts, where they ended`. JSON: `[]`.
7. `attempts` (line ~913): `have` from the owner's attempts (already `attempts()`), `missing` read from `attemptsFile(o.owner)`
   (absent: none). A missing `fights.json` still fails as today. Output shape unchanged (an object, see defect C1 below).
8. `weapons` (line ~683): when `chosen` is empty (no runs of the owner), print the empty data (`runs: [], weapons: [],
   monsters: [], ammo: {}, notes: []`) and exit 0, before `chosen[0].wad` is read.
9. `brief(mapPath, o)` (line ~301): takes `o.owner` (default ''):
   - `ownerRows = index.filter(r => (r.owner ?? '') === who)`; `finished`, `complevels`, `timeOf` (line ~364, the B2 fix:
     rows of the owner only) and `attempts` (line ~337: `attemptsFile(who)`, not the user's `attempts.csv`) use `ownerRows`.
   - `mapViews(index, who)` (category.mjs, already owner-filtered) gives the category codes.
   - `wad`, `mapName` stay from all rows (map identity; not an aggregate).
   - `pb` per category: user: pb.json as today; a player: the fastest finished owner run (`pickOwnerPb`, see 10) with
     `{ file, time }`; view folder `${who || folder}${code}` for `routes`, `fights`, `funnel`, `pbGroups`.
   - `pbGroups`: `load(mapPath, code, { owner: who })`.
   - `unprocessed`: unchanged (AC17 changes it).
10. Helper `pickOwnerPb(runs)` = `runs[0] ?? null` (the owner's runs are already the category's finished runs, sorted).

## Changes (scripts/lib/brief.mjs)

- `categories[].pb` becomes `{ file, time }` or null (was the time string). Text: `PB ${c.pb?.time ?? '-'}` and
  `(${c.pb.file stem})` (the same text as today for the user). `cat.pb` likewise (`cat.pb?.time`).
- A title line when `--owner` is set: `(runs of player <owner>)` after the map title (text only).
- `unprocessed` and the rest of the text unchanged.

## Changes (scripts/lib/fights.mjs, scripts/lib/fightdata.mjs, scripts/category.mjs, scripts/lib/category.mjs)

None for AC13. `mapViews(index, owner)`, `attemptsFile(owner)`, `runFolderName` already take the owner.

## Minimal (not in AC13)
- Per-run `<player>/<run>` names (AC14), the reference rule and route stats for players (AC15).
- The warning for a player's unprocessed demos (AC17).

## Risks to the user's outputs (must stay identical)
- `brief --json` changes shape for the user: `categories[].pb` (and `cat.pb`) is `{file, time}` instead of a string. Text
  unchanged. Choice for the user (see report): keep the string and rename the test's `m.pb.file` to `m.pbRun`/`m.pbTime`,
  or accept the object. The plan implements the object, as the approved D1 test reads it.
- The guard: a map with user runs, or with any owner's runs, is unchanged; the text is unchanged for maps with none.
- `pbRun` for the user is still the pb.json one. `pb` flag only from the user's pb.json.
- The zero-user notes appear only where the user has no PB (or no runs); with a PB the output is byte-identical (A1 guards).
- `deaths` on a map with `attempts.csv` reads it as before (`attemptsFile('')` is `attempts.csv`).
- `timeOf` restricted to the user's rows: a user `routes` best is the same when a player's row has no same-stem user row.

## Order
1. `load`: `buildOwner`, `owners()`, `hasRuns()`, owner `pbRun`, pb flag for the user only. Run the query tests: A1 to A4,
   B3 stay green.
2. `main()`: the guard (`hasRuns`), `--owner` validation list, the `noPb` helper, `deaths`/`attempts`/`weapons`/`fights`
   empty paths. Run C1 (except the `attempts` `[]` assertion, see defect), C2, D2, D3, D4.
3. `brief`: owner rows, `timeOf`, `attemptsFile(who)`, `pb` object, `pbGroups` owner; `brief.mjs` text. Run B1, B2, D1, D4.
4. `npm test`: 1305 existing plus the new ones; A1 and A2 stay green.

## Test defect (C1), for the user
- C1 asserts `json(cli(... 'attempts', '--cat', 'm', '--json'))` deep-equals `[]`. `attempts --json` prints the object
  `{ routes, fights, attempts, summary, noTrace }` (as it does for a user with runs). Plan: keep the object; the assertion
  should check `.attempts` is `[]` (the test plan's intent). Needs the user's approval to change the test.
