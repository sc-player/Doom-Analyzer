# AC10 test plan (rewritten 2026-12-07 after the user's answers): a player's demos never change the user's views, and each player gets their own view set

## What AC10 owns now
- The user's views (`strg04/`, `strg04m/`, ...) are byte-stable when player demos are added: `analysis/pb.json`,
  `analysis/progress.csv`, `attempts.csv`, `index.csv` values of the user's rows, and the set of user view folders.
- A player's demos build a view set of their own, `<owner><code>/` beside the user's (`player4m/` for player4's UV Max),
  each with `category.json`, `analysis/pb.json`, `analysis/progress.csv`, `analysis/fight-data.json`, built only from
  that player's rows. A player's run is never the user's PB, and a player's view is never named with the user's map name.
- The complevel check flags a player's row against the map's complevel, taken from the user's rows.
- `--check-runs` (regions.mjs) reads player runs and player attempts, labelled with their owner (user decision, part of
  the AC10 answers; no AC names it, so it is planned here).
- No code path needs a user run: a map with only a player's demos must process, build that player's view set and not fail.

Superseded from the previous plan: the `strg04o/` leak tests (a player's NoMo demo now gives `player4o/`, not
`strg04o/`), the "countsFor gives a player's run no count" test (a player's run counts in its own view), and the
"player's run never a PB" test (it is a PB of its own view, never the user's).

## Current code facts (read 2026-12-07; pure probes run with node, scratch script outside the repo)
- `isUserRun` filters `pickPb`, `attemptCutoff`, `progressRows`, the `newPb` hits and `load()`. So user views are
  already isolated; a player has no view set at all yet.
- `mapViews(index)` has no owner filter: probe `[user m, player intended o unfinished, player finished o]` gives
  `['', 'm', 'o']`. Today `writeMap` writes `strg04o/` for a player's NoMo demo. **RED** (the leak the old plan named).
- `folderReference(rows)`: majority over all error-free rows. Probe: user `strg/MAP04` once, two player rows `strg2/MAP04`
  give `{wad:'strg2'}`. Feeds the default `category.json` and `mismatchOf`. **RED** for user-first.
- `complevelCheck(rows, lump)`: majority over all rows. Probe: user complevel 9, two player rows at 2 give the user's
  row `complevel 9 (most demos here: 2)`. **RED**. Zero-user probe: players at 9, 9, 2 flag the 2 row (**GREEN** guard).
- `countsFor` is per row, owner-blind (fine: the owner's rows are the view's rows).
- `loadView`/`viewName(g, code)` name the view `lastSegment(g.dir) + code` (`strg04m`). No owner form exists.
- `writeMap` loops `mapViews(g.merged)` only: no player view folders, no per-owner pb/progress.
- `processDemos` uses `attemptCutoff(g.merged, g.viewOf(row.intended).view)` for every owner's attempt: a player's
  attempt takes the user's cutoff today.
- `scripts/category.mjs` `buildFightData` runs `query.mjs <map> fights --build --cat <c>` per category of fights.json:
  user runs only (`load()`/`all()`). No player fight-data exists. **RED.**
- `scripts/regions.mjs` `--check-runs`: finished runs are `runs/*/trace.csv` with the owner stripped by
  `replace(/^[^_]*_/, '')` (a player's run is indistinguishable from the user's). Attempts are read from top-level
  `attempts/*.csv.gz` only, so `attempts/<player>/` is skipped. **RED.**

## Assumed interfaces (the contract for the code planner; minimal)
- `mapViews(index, owner = '')`: codes of error-free rows of that owner (finished satisfied codes, intended, UV Speed).
- `pickPb(index, view, owner = '')`: fastest error-free finished row of that owner that counts for `view.category`.
- `attemptCutoff(index, view, owner = '')`: the owner's PB (or longest demo) only. See choice 1.
- `progressRows(index, view, { timeZone, owner = '' })`.
- `folderReference(rows)`: most common (wad, map) over the user's rows; when none qualifies, over all rows.
- `complevelCheck(rows, lump)`: expected complevel = lump, else majority over the owner '' rows with a complevel, else over
  all rows. Every row annotated against it (a player's row at another complevel gets its own note).
- View folder name of an owner: `${owner}${code}` (UV Speed = the owner name alone). writeMap writes, for each owner with
  an error-free row, `mapViews(merged, owner)` folders with category.json (default when missing), `analysis/pb.json`,
  `analysis/progress.csv`; `runs/`-prefixed run folder names as today.
- processDemos outcome `newPb`: the view folder names of the changed PBs (a player's PB names `player4m`).
- `query.mjs <map> fights --build --cat <c> --owner <player>` writes `<owner><c>/analysis/fight-data.json` from that
  player's runs only. `fights.json` stays map-level and is not per owner (interpretation of "routes, fights, fight-data":
  the routes and fights sections live in each view's fight-data.json; confirm, choice 5).
- `regions.mjs --check-runs`: a player's run is labelled `<owner>/<run folder name>`; `attempts/<owner>/*.csv.gz` are read.

## A. Pure builders: `test/unit/category.test.mjs` (new describe "views, PB and progress by owner (BL19 AC10)")
Rows: `row(...)`/`fin(...)` helpers as the file does; user `owner: ''`; player `owner: 'player4'`; `error: ''`.

| Test name | Setup | Action | Assertion | Status |
|---|---|---|---|---|
| `mapViews lists only the user's codes when no owner is named` | user finished m; player4 unfinished intended o; player4 finished satisfied o | `mapViews(rows)` | `['', 'm']` | RED: got `['', 'm', 'o']` |
| `mapViews of an owner lists the codes of that owner's rows only` | same rows | `mapViews(rows, 'player4')` | `['o']` | RED: got `['', 'm', 'o']` (owner ignored) |
| `countsFor counts a player's finished run for the code it satisfies` | player4 finished, satisfied `m` | `countsFor(row, 'm')` | `true` | GREEN guard (pure is owner-blind; isolation is by rows) |
| `pickPb of an owner names only that owner's run` | user finished 6:10.17 (m); player4 finished 5:00.00 (m) | `pickPb(rows, {category:'m'}, 'player4')` | `file` = player4's demo; `pb` = `runs/player4_0500.00_<stem>` | RED: got the user's file |
| `pickPb without an owner still names only the user's run` | same | `pickPb(rows, {category:'m'})` | user's file and `pb` | GREEN guard |
| `attemptCutoff of an owner uses that owner's rows only` | user PB 6:10.17 (cutoff 350); player4 unfinished intended o, 100 tics, no PB | `attemptCutoff(rows, {category:'o'}, 'player4')` | 25 (25% of its own 100 tics; choice 1) | RED: got 350 |
| `progressRows of an owner counts that owner's runs only` | user finished m day 1 at 6:10.17; player4 finished m day 1 at 5:00.00 | `progressRows(rows, {category:'m'}, {timeZone:'UTC', owner:'player4'})` | one row: attempts 1, finishes 1, bestTime `5:00.00` | RED: got the user's `6:10.17` |
| `progressRows of the user is unchanged by a player's rows` | same rows | `progressRows(rows, {category:'m'}, {timeZone:'UTC'})` | equals the user-only rows | GREEN guard |
| `folderReference prefers the user's rows` | user row strg/MAP04 (recorded first); two player rows strg2/MAP04 | `folderReference(rows)` | `{wad:'strg', map:'MAP04'}` | RED: got `strg2` |
| `folderReference uses the player rows when there are no user rows` | two player rows strg2/MAP04 only | `folderReference(rows)` | `{wad:'strg2', map:'MAP04'}` | GREEN guard |
| `complevelCheck takes the expected complevel from the user's rows` | user complevel 9, check ''; two player rows complevel 2 | `complevelCheck(rows, null)` | user row check `''`; each player row check contains `complevel 2` | RED: user row got `complevel 9 (most demos here: 2)` |
| `complevelCheck with no user rows takes the players' majority` | player rows complevel 9, 9, 2 | `complevelCheck(rows, null)` | checks `['', '', 'complevel 2 …']` | GREEN guard (current behaviour kept) |

## B. Views and files: `test/unit/category-run.test.mjs` (new describe "processDemos: a player's view set beside the user's (BL19 AC10)")
Reuse `setup`, `useFake`, `run`, `demoBuf`, `FINISH`, `ATTEMPT`, `readCsv`, `viewDir`, `mapDir`, `lsSorted`, `snapshot`,
`sameFiles`, `PDIR` (the AC5 pattern). Owner in these tests: `player4` (valid, not a map or code name). Player file names
distinct from the user's (`useFake` scenarios are keyed by base name). A NoMo scenario needs the `analysis` flags the
existing NoMo tests use (`nomonsters`); the test writer copies that helper.

| Test name | Setup | Action | Assertion | Status |
|---|---|---|---|---|
| `processDemos leaves the user's pb.json, progress.csv, attempts.csv and view list unchanged when a player's faster finish and attempt are added` | user F189 (PB 6:10.17) and A100 processed; read bytes of `strg04/analysis/*`, `strg04m/analysis/*`, `attempts.csv`, `index.csv` user rows | second run: player4 `strg04m-00190.lmp` FINISH 5:00.00 and `strg04m-00191.lmp` ATTEMPT | those bytes equal; view list is `['strg04', 'strg04m', 'player4m']` (the player's own, not the user's); no `strg04o` | RED: the user bytes hold, but the view list lacks `player4m` (GREEN part: bytes) |
| `processDemos creates no user view for a player's NoMo attempt; the player's own view holds it` | user F189 processed; player4 `strg04o-00007.lmp` unfinished intended o, past its cutoff | third run | `strg04o/` absent; `player4o/category.json`, `player4o/analysis/pb.json` = `{pb:null}`, `progress.csv` one row (attempts 1, finishes 0); the attempt in `attempts/player4/attempts.csv` | RED: `strg04o/` written |
| `processDemos gives a player's finished NoMo run its own view's PB and reports it there` | user F189 processed; player4 `strg04o-00007.lmp` finished, satisfies o, 7:00.00 | run | `player4o/analysis/pb.json` pb `runs/player4_0700.00_strg04o-00007`; `strg04/analysis/pb.json` unchanged; outcome `newPb` `['player4o']`; `reportLine` contains `NEW PB: player4o` | RED: `strg04o` view, `newPb` names `strg04o`/no owner |
| `processDemos keeps two players' views apart: each PB is that player's fastest` | user F189; player4 finish 6:00.00 and player5 finish 5:00.00 (both m) | run | `player4m` pb is player4's run; `player5m` pb is player5's; `strg04m` pb is still F189 | RED: no player views |
| `regression: a player's demo at another complevel adds no complevel note to the user's index row` | user demo at complevel 109 (vanilla header); two player demos at 202 (Boom header); user processed in its own batch first | read user row `check` before and after the player batch | user row `check` `''` both times; player rows contain `complevel 202` | RED: user row becomes `complevel 109 (most demos here: 202)` |
| `processDemos of only a player's demos builds the player's view set and does not fail` (zero-user constraint) | no user demo in the map; player4 FINISH `strg04m-00190.lmp` (m) and ATTEMPT `strg04o-00007.lmp` (o, past cutoff) | run | `failed` false; statuses `finished`, `attempt`; dirs `player4m/`, `player4o/` exist with category.json (wad `strg`, map `MAP04` from the player's rows), pb.json (`runs/player4_…`), progress.csv; no `strg04`, `strg04m`, `strg04o` directory; user `attempts.csv` has no rows; `index.csv` has 2 rows, owner `player4` | RED: user view folders written, no `player4m` |
| `processDemos of only a player's attempts (no finish of any owner) builds their views with no PB and does not fail` | no user demo; player4 ATTEMPT `strg04o-00007.lmp` past cutoff | run | `failed` false; `player4o/analysis/pb.json` = `{pb:null}`; no `strg04o/` | RED: `strg04o/` written |
| `regression: a player's view folder is not written over a folder the map keeps` | see F (pending choice 2) | | | pending |

Note: the AC5 tests (`bothDemos`) and the AC8 tests stay as they are, except AC8's short-demo test (see Existing tests).

## C. Fight data: `test/unit/category-cli.test.mjs` and `test/unit/query-fights.test.mjs`
| Test name | File | Setup | Action | Assertion | Status |
|---|---|---|---|---|---|
| `update of a player's folder builds the player's fight data beside the user's and leaves the user's bytes unchanged` | category-cli (next to `add rebuilds the fight data`, line ~155) | as that test (fights.json route `r`, cat m, units `['exit']`, fights `['all']`); `add` user F189 and A100; read `strg04m/analysis/fight-data.json` bytes; put player4 FINISH and ATTEMPT under `others/player4`; `update strg/strg04/others/player4` | user bytes equal; `player4m/analysis/fight-data.json` exists; its runs 1, attempts 1; file has no `strg04m` reference | RED: no player fight data |
| `update of a map with only a player's demos builds the player's fight data and exits 0` | category-cli | fights.json present; no user demo; player4 FINISH | `update strg/strg04/others/player4` | exit 0; `player4m/analysis/fight-data.json` exists; no `strg04m/analysis/fight-data.json` | RED: no player fight data (and the user folder is never created) |
| `fights --build --owner player4 reads that player's runs only` | query-fights | fixture: a user run and a player4 run in the map | `query fights --build --cat m --owner player4` | writes `player4m/analysis/fight-data.json` with the player's run only; the user's file untouched | RED: unknown option (assumed interface) |

## D. `--check-runs`: `test/unit/regions-cli.test.mjs` (next to the test at line ~177)
| Test name | Setup | Action | Assertion | Status |
|---|---|---|---|---|
| `--check-runs lists a player's run and attempt that enter an unreachable area, labelled with the owner` | the existing fixture with an unreachable area; a user run; a player4 run under `runs/player4_…`; a player4 attempt under `attempts/player4/` (gz) that enter it | `regions.mjs strg/strg04 --check-runs` | count line includes the player's run and attempt; the area lists `player4/<run>` and `player4/<attempt stem>` labelled; the user's entry unlabelled; nothing written | RED: player attempt missing, player run unlabelled |

## E. Zero-user constraint (coverage)
Covered by B "only a player's demos" (processDemos, views, failed false), B "only a player's attempts", A "folderReference
uses the player rows", A "complevelCheck with no user rows", C "a map with only a player's demos exits 0". Not covered here
(the constraint names them, but they belong to other ACs): `brief` on a player-only map (AC17), `query` `runs`/`routes`/
`brief` with no user runs (AC13), `compare`/`routes --match` for a player (AC14/AC16). Flag as gaps below.

## F. Owner names that collide with a folder or view (pending choice 2)
A view folder is `<owner><code>` in the map folder, so these can collide: an owner `runs`, `attempts` or `map` (UV Speed
view = the map's own folder), an owner equal to the map folder name (`strg04` = the user's UV Speed view), and owner
`player4` with code m vs owner `player4m` with UV Speed. Test once the rule is chosen: `regression: a player whose view
name is a folder or view of the map writes no view over it` (the demo indexed with an error naming the clash; no view
folder written; the user's files unchanged). Nothing writes such views yet, so the test is written
with the rule, before the code.

## Existing tests to edit
- `category-run.test.mjs`, AC8 "writes a player's short unfinished demo a row in attempts/<player>/attempts.csv but keeps
  no trace" (line ~1634): the player's 100-tic demo is judged by the player's own rows (choice 1). With no player PB and
  only that demo, the cutoff is 25 and it becomes an `attempt`. Edit: give player4 a finished run of the same code first
  (PB 6:10.17, cutoff 350) so the test still checks the short path; reason stated in the test comment.
- `category-run.test.mjs`, the AC8/AC5 `bothDemos` tests: no change (they check file identity, not views). Recheck once
  the code lands because `writeMap` now writes more folders (the 'lsSorted' assertions at lines ~836, ~1064, ~2082 are
  user-only maps and must stay the same).
- `category-cli.test.mjs`, `add rebuilds the fight data` (line ~155): its stdout check must tolerate a second `fight data:`
  line for each owner view (read the test before editing; no edit planned unless it fails).
- No edit: category.test.mjs pickPb/mapViews/progressRows/folderReference tests (all owner-less rows, unchanged results).

## Expected RED summary
- RED (must fail before code): A mapViews (2), pickPb (owner), attemptCutoff (owner), progressRows (owner), folderReference
  (user-first), complevelCheck (user-first); B player views (NoMo leak, own PB, two players, complevel note, zero-user x2),
  B user-bytes test (view list part); C (x3); D (1).
- GREEN guards (lock behaviour): A countsFor, pickPb (no owner), progressRows (no owner), folderReference (player fallback),
  complevelCheck (no user rows), B user pb/progress/attempts bytes (the bytes part).
- Pending: F (after choice 2).

## Files
- `test/unit/category.test.mjs`: new describe (A), appended after the BL19 AC9 block. No new helpers.
- `test/unit/category-run.test.mjs`: new describe (B) after the AC8 describe; one AC8 test edited (above).
- `test/unit/category-cli.test.mjs`: C tests next to `add rebuilds the fight data`.
- `test/unit/query-fights.test.mjs`: one C test (assumed `--owner`).
- `test/unit/regions-cli.test.mjs`: one D test next to `--check-runs`.
- Helpers: none new (reuse `test/helpers/fake-dsda.mjs`, the sandbox). Fixtures: none.
- Gaps for other ACs (not written here): `brief` player-only map (AC17), query `load()` owner selection and `complevelOf`
  keyed by file name (AC13), `compare`/`routes --match` with `<player>/<run>` (AC14/AC16), `fights --propose --write` must
  refuse a player's run (AC15), intent lines for player demos (AC11).

## Commands
- `node --test test/unit/category.test.mjs`
- `node --test test/unit/category-run.test.mjs`
- `node --test test/unit/category-cli.test.mjs`
- `node --test test/unit/query-fights.test.mjs`
- `node --test test/unit/regions-cli.test.mjs`
- `npm test` before GREEN is reported.

## Choices for the user (before the code plan)
1. Cutoff and PB of a player's view: strict (recommended: the player's own rows only, per "built only from that
   player's runs"; the AC8 short test is edited) vs the user's bar for the same code (no edit, but a player's view reads the
   user's PB).
2. Owner names that clash with a map folder or view (`runs`, `attempts`, `map`, the map folder name, `player4` + m vs
   `player4m` + UV Speed). Recommended: such a player's demo is indexed with an error naming the clash, no view written.
   Alternative: reserve the names at ingest only.
3. Zero-user map: the user's `attempts.csv` is written header-only (current behaviour, kept) vs not written.
4. Player's new PB: `newPb` names the player's view (`player4m`, recommended) vs a separate report field.
5. "routes, fights, fight-data" per player: I read it as each player view's `analysis/fight-data.json` (routes and fights
   sections) built from that player's runs, with `fights.json` map-level. Confirm.
6. Stale player views: removed only when the owner has no error-free row (rare; same rule as the owner's attempts file).
   Recommended; no test planned until an owner row can disappear.
