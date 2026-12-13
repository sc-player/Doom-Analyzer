# AC18 test plan: end to end on STRG MAP04, the user's outputs do not change

Planned 2026-12-09 (group G3: AC17, AC18). No tests or production code written. Feature plan: AC18 (`feature-plan.md`).
Tier: integration (`test/integration/category.test.mjs`). Real files only: the dsda-doom fork exe, DOOM2.WAD, STRG.wad and
the strg04m demos. Each test skips with a clear message through `skipUnless`/`need` (`test/helpers/paths.mjs`) when one is
missing. Nothing here runs in `npm test`.

## Design

- Reuse the fixed subset of the existing describe in `test/integration/category.test.mjs` (`ALL`, the list that already
  includes strg04m-00189 and is processed in `before`), so the replay is not repeated. Do not process the whole `strg/strg04`
  folder (about 920 demos); CLAUDE.md says the tests use fixed lists.
- Sequence in one sandbox (`realSandboxSpec`): (a) `category.mjs update strg/strg04` on the fixed list; snapshot the user's
  outputs; (b) copy one listed strg04m demo into `strg/strg04/others/someplayer/`; (c) `category.mjs update strg/strg04`
  again (the map-level command the AC names); snapshot again. The "without" side is step (a), so no second replay.
- The copied demo is a real file name from the list (e.g. `strg04m-00257.lmp`), so the compare argument is
  `someplayer/strg04m-00257`, not `someplayer/st04m602` (see Choices).
- Snapshot the user's dsda-doom folder before and after with `snapshotUserDsda(userDsdaDirs())` (existing helper). The
  replay must not write there.

## Cases

| # | Test name (behaviour) | Setup | Action | Assertion |
|---|---|---|---|---|
| 1 | `the user's pb.json, progress.csv, attempts.csv, category.json and fight data are byte-identical after a player's demo is added` | steps a-c above | read the user's files at both snapshots | every file byte-equal; the known answers hold in the user's output: strg04m-00189 `6:10.17`, kills `224/224`, items `43/114`, secrets `3/3`; the dsda-doom snapshot unchanged |
| 2 | `query compare pb someplayer/<stem> --cat m prints both runs and a total` | after step c | `query.mjs strg/strg04 compare pb someplayer/strg04m-00257 --cat m` | exit 0; stdout names the user's PB (`strg04m-00189`, `6:10.17`) and the player's run (`someplayer/strg04m-00257`) with their times; a total line is printed |
| 3 | `a player's fight-data.json has the same keys as the user's, at every level` | after step c | read `strg04m/analysis/fight-data.json` and `someplayerm/analysis/fight-data.json` | the set of key paths (recursive, arrays by first element) of the player's file equals the user's; no value is compared |
| 4 | `the owner split holds on the real folder: the user's runs are bare, the player's are owner-qualified` | after step c | `index.csv` rows; `query.mjs strg/strg04 runs --cat m --json` | every row with `file` from the user's list has `owner` `''`; the copied demo's row has `owner` `someplayer` and `source` under `others/someplayer/`; the `runs` names: the user's bare (no `/`), the player's `someplayer/<stem>`; the output contains no other owner |

Test 1 is the AC's main assertion; its known answers are read from the same outputs and match the existing assertions at
`category.test.mjs` ~153-165 (the 00189 row) and `query.test.mjs` ~147 (weapon tics 12956). Note: `STRG04M_KNOWN` in
`paths.mjs` gives 00189 as `6:20.89`. That is the static total of 13,331 tics, not the finish. Use `6:10.17` (12,956 tics),
as CLAUDE.md does.

## Files

- `test/integration/category.test.mjs`: new `describe` (`BL19 AC18: owner split on STRG MAP04`) after the existing
  describe, with its own `before` that runs the sequence above. All four tests here, so one replay serves them.
- `test/helpers/paths.mjs`: no change expected (`realPaths`, `realSandboxSpec`, `skipUnless`, `need`, `snapshotUserDsda`
  already exist).

## Expected RED (before the code)

No RED from reading. Every test here depends on code that is already in the tree (AC1-AC16: owner split in
`category-run.mjs` and `category.mjs`, per-player views (AC10), qualified runs and compare (AC14-AC15)). AC17 changes only
the brief warning, which none of these tests read. So each test is an end-to-end guard, GREEN from reading:

- Test 1: GREEN from reading. It fails only if the owner split leaks into the user's files (for example a view or
  attempts file that now includes the player's rows). Message on failure: the file name and the first differing line.
- Test 2: GREEN from reading. Fails if the owner-qualified argument does not resolve (`no such run`) or the total is missing.
- Test 3: GREEN from reading, but the least certain: it depends on the player's view (`someplayerm`) writing a
  `fight-data.json`. If the key sets differ, that is a finding (a real shape difference), not a planning error.
- Test 4: GREEN from reading. Fails on an owner column that is blank for the copy, or a bare name for a player's run.

All four can only run with the real data (dsda-doom exe, WADs, strg04m demos). None runs in the unit tier. If a
file is missing, each reports `skip` with the missing paths.

## Interfaces assumed

- The commands as the AC names them: `category.mjs update strg/strg04`, `query.mjs strg/strg04 compare pb <owner>/<stem> --cat m`,
  `query.mjs strg/strg04 runs --cat m --json` (JSON array of rows with a `name`).
- `index.csv` columns `file`, `owner`, `source` (AC2). The user's outputs as named in the AC: `analysis/pb.json`,
  `analysis/progress.csv`, `attempts.csv`, `analysis/category.json`, `analysis/fight-data.json` (the file names are read
  from the sandbox, not invented here).

## Choices for the user

1. The copied demo's name: the AC text says `someplayer/st04m602`, which is a fixture name (`test/helpers/others-fixture.mjs`).
   Real files need a real name. Plan: copy `strg04m-00257.lmp` (a listed demo) into `others/someplayer/`.
2. All four tests share one replay in `category.test.mjs` (about 15-20 s saved by not putting test 2 in
   `query.test.mjs`, which would replay again). Plan: keep them together.
3. Tests 1-4 pass on reading, which makes them guards rather than RED tests. That is the only option for an end-to-end
   check after AC1-AC16 are built; say if you want a RED-first check instead (for example a deliberate leak, which is not
   how TDD usually runs).
