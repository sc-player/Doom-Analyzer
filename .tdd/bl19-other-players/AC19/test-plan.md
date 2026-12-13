# AC19 test plan: owner-qualified run names

Feature: owner-qualified run names (BL19). Planned 2026-12-09. No tests or production code written; RED/GREEN judged by
reading `scripts/query.mjs` and `scripts/lib/*.mjs` (tests not run).

Note: `feature-plan.md` has AC1 to AC18 only. The rule below is the approved one from the planning message; AC19 should be
added to `feature-plan.md` (and `state.json`) before the test plan is approved.

## Rule under test

- A run or attempt loaded under `--owner <player>` has `name` `<player>/<stem>` (stem lower-cased, as today).
- The user's runs (no `--owner`, or `--owner` absent) keep bare names.
- Fight records in `fight-data.json` stay bare (the owner is in the folder path, `someplayerm/analysis/`).
- stderr notes and warnings that name a run use the qualified name.

## Code facts (read, not run)

- `load()` (query.mjs ~line 96): `makeRun` takes `name: stem(r.file).toLowerCase()` for every owner. So all names are bare
  today, and every output below prints a bare name for a player's run under `--owner`. This is the single source of the RED.
- Names come out of `r.name` in every output site listed in the rule (sections `bestRun`, routes `fastest`/`runs`, bursts
  `best.run`, groups `run`, weapons `runs`, herding `run`/`runs[].name`, attempts names). Changing `name` in `load()` for
  an owner moves all of them at once; no per-command change is needed for the names themselves.
- Risks the code plan must handle (pinned by the GREEN guards T13 and T15):
  - `pickAny` / `resolveOwned` (query.mjs ~line 315-336) builds `${owner}/${r.name}`. If `r.name` is already qualified,
    the result is `someplayer/someplayer/st04m603`. Also `pick` matches `r.name === q` exactly, so a bare `st04m603` typed
    under `--owner someplayer` must still match (today it matches by the `includes` fallback).
  - `fightdata.mjs` writes `run.name` into `fight-data.json` records (`runs`, `attempts`, `through`, `endedIn`,
    `milestones`). A qualified name there would break the "stays bare" rule.
- `pb.file` for a player: `brief` takes `pb.file` from `pickOwnerPb` (bare `st04m602.lmp` today).
- `OWNER_COMMANDS` (query.mjs ~line 458): brief, runs, attempts, deaths, sections, routes, bursts, weapons, herding, groups,
  and `fights --build`. `compare` and `ammo` take no `--owner`; a player's run reaches them only as `<player>/<run>` (AC14/AC15).

## Fixture (test/helpers/others-fixture.mjs, `mapWithOthers`)

- User: `st04m602` finished (0:02.86, trace t3 20 / t4 95 / end 100), attempt `st04m601` (death at 45, kept trace).
- Player `someplayer`: `st04m602` finished (0:02.00 = 70 tics, PB of the player; trace end 160, same units as the user's),
  `st04m603` finished (0:02.50, `tag:3` at 40, exit at 88, no ammo columns by default), attempt `st04m604` (death at 40,
  kept trace under `attempts/someplayer/`). `someplayerm/analysis/fight-data.json` is the player's fight data.
- `fights.json` with route `record`. Regions from `withRegions` (yard, hall, exit room; front group).
- Test-local rewrites (same helper, overwrite one file in the sandbox; no helper change):
  - bursts and herding need kill rows: rewrite `runs/someplayer_0002.00_st04m602/trace.csv` with
    `runTrace({ t3: 20, t4: 95, end: 160, kills: [30, 31, 32] })` (`runTrace` is exported by the helper).
  - attempts noTrace: append a row `st04m606.lmp` (intended `m`, endTic 30, cause `death`) to
    `attempts/someplayer/attempts.csv` with no `attempts/someplayer/st04m606.csv.gz`.
  - stderr `no detail trace for`: the player's runs have no `trace-detail.csv.gz` (the fixture writes none), so `--detail`
    reaches the error without a rewrite.

## Cases

Files: `test/unit/query-cli.test.mjs` (new describe "query CLI: a player's run names are qualified (BL19 AC19)"),
`test/unit/query-attempts-as-runs.test.mjs` (attempts), `test/unit/query-fights.test.mjs` (fight-data). Helper: none new.
Run arguments use the existing `cli(sb, args)` and `json(...)` helpers of each file.

| # | Test name (behaviour) | Setup | Action | Assertion | File | RED / GREEN |
|---|---|---|---|---|---|---|
| T1 | runs --owner someplayer names each of its runs `someplayer/<stem>` in the text name column and in --json | `mapWithOthers(sb)` | `runs --owner someplayer --cat m` (text), and `--json` | JSON names are `someplayer/st04m602`, `someplayer/st04m603`, `someplayer/st04m604`; text has each qualified name; none bare | query-cli | RED: names are `st04m602` etc. (bare) |
| T2 | compare takes a player's run as `someplayer/<run>` and prints its qualified name in the headers, the title, the end line and a.name/b.name | `mapWithOthers(sb)` | `compare st04m602 someplayer/st04m603 --cat m` (text and `--json`) | `a.name`=`st04m602`, `b.name`=`someplayer/st04m603`; header row and end line contain `someplayer/st04m603` | query-cli | GREEN (guard): `pickAny` already qualifies (AC15 test); no `--owner` on compare |
| T3 | sections --owner someplayer names the best run of each stretch `someplayer/<stem>` | `mapWithOthers(sb)` | `sections --owner someplayer --cat m --json` | every non-null `bestRun` matches `^someplayer/`; at least one non-null | query-cli | RED: `bestRun` bare |
| T4 | routes --owner someplayer names every run, attempt and reference in the route tree qualified: fastest, runs, attempts, none, bestRun, furthestRun | `mapWithOthers(sb)` | `routes --owner someplayer --cat m --json` | each name field of the player's rows (`fastest`, `runs[]`, `attempts[]`, `none[]`, `bestRun`, `furthestRun`) matches `^someplayer/` where it names a run; the user's route `record` with `st04m602` is absent (BL19 AC13) | query-cli | RED: names bare |
| T5 | routes --by regions --owner someplayer names fastest, members and runs qualified | `mapWithOthers(sb)` | `routes --owner someplayer --cat m --by regions --json` | `fastest`, every `members[]` and `runs[]` value match `^someplayer/` | query-cli | RED: bare |
| T6 | bursts --owner someplayer names the run in each row and in best.run qualified | `mapWithOthers(sb)` + kill rewrite (see fixture) | `bursts --owner someplayer --cat m --json` and text | every row `run`/`best.run` matches `^someplayer/`; text rows carry `someplayer/` | query-cli | RED: bare |
| T7 | groups --owner someplayer names each run in a group row qualified | `mapWithOthers(sb)` | `groups --owner someplayer --cat m --json` | every row `run` matches `^someplayer/` (user's `st04m602` absent) | query-cli | RED: bare |
| T8 | weapons --owner someplayer names the runs it measured, and the single run in its heading, qualified | `mapWithOthers(sb, { ammo: true })` | `weapons --owner someplayer --cat m --json` (runs); `weapons st04m603 --owner someplayer --cat m` (text heading) | JSON `runs` all `^someplayer/`; text heading contains `someplayer/st04m603` | query-cli | RED: bare |
| T9 | herding --owner someplayer names the run and the strays' runs qualified, for herding <run> and herding --all | `mapWithOthers(sb)` + kill rewrite | `herding st04m603 --owner someplayer --cat m --json`; `herding --all --owner someplayer --cat m --json` | `run` and every `runs[].name` (and `things` run field) match `^someplayer/` | query-cli | RED: bare |
| T10 | attempts --owner someplayer names each attempt and each attempt without a trace qualified | `mapWithOthers(sb)` + noTrace row (see fixture) | `attempts --owner someplayer --cat m --json` | `attempts[].name` is `someplayer/st04m604`; `noTrace` contains `someplayer/st04m606`; no bare names | query-attempts-as-runs | RED: bare |
| T11 | brief --owner someplayer gives the PB as `someplayer/<stem>` in text and in JSON pbRun and pb.file | `mapWithOthers(sb)` | `brief --owner someplayer --cat m` (text) and `--json` | text line `PB 0:02.00 (someplayer/st04m602)`; JSON `pbRun` = `someplayer/st04m602`; `pb.file` names `someplayer/st04m602` (form: see Choice 1) | query-cli | RED: `(st04m602)` bare |
| T12 | stderr: an ambiguous run under --owner and a missing detail trace name the player's run qualified | `mapWithOthers(sb)` | `weapons st04m60 --owner someplayer --cat m` (exit 1); `runs --owner someplayer --cat m --detail` (exit 1) | stderr `ambiguous run someplayer/st04m602, someplayer/st04m603`; stderr `no detail trace for someplayer/st04m602` | query-cli | RED: bare in both |
| T13 | stderr: a trace without ammo columns names a player's run qualified (`trace of`) | `mapWithOthers(sb)` (default: no ammo columns) | `ammo someplayer/st04m603 --cat m` | exit 1; stderr contains `the trace of someplayer/st04m603 has no ammo columns` | query-cli | GREEN (guard): `pickAny` already qualifies |
| T14 | fight-data.json records of a player's fights stay bare (the owner is in the folder) | `mapWithOthers(sb)` | `fights --build --owner someplayer --cat m --write` (copy the invocation from query-fights.test.mjs); read `someplayerm/analysis/fight-data.json` | every `runs`, `attempts`, `through`, `endedIn` name is bare (`st04m602`, `st04m604`); none contains `/` | query-fights | GREEN (guard, RED risk): fightdata uses `run.name` today, bare; becomes wrong if names change without a bare field |
| T15 | the user's outputs keep bare names when another player's runs are on the map | `mapWithOthers(sb)` | `runs --json`, `compare st04m602 st04m601 --json`, `herding --all --json`, `brief --json` (no `--owner`) | every name is bare (`st04m602`, `st04m601`); none contains `someplayer` | query-cli | GREEN (guard) |
| T16 | a player's run given as `<player>/<run>` or a bare name under --owner resolves once, not qualified twice | `mapWithOthers(sb, { ammo: true })` | `weapons st04m603 --owner someplayer --cat m --json`; `compare st04m602 someplayer/st04m603 --json` | exit 0; name is `someplayer/st04m603`, never `someplayer/someplayer/`; bare `st04m603` still resolves | query-cli | GREEN (guard): it guards the RED-risk in `pickAny` |

Count: 16 tests. RED 11 (T1, T3 to T12), GREEN 5 (T2, T13, T14, T15, T16). Five GREEN tests are guards, not planning slips:
they pin behaviour that already holds and that the rule change could break.

## Expected RED (current code)

- T1: `expected 'someplayer/st04m602', got 'st04m602'` (runs names, text and JSON).
- T3: `bestRun`: `expected /^someplayer\//, got 'st04m602'`.
- T4: first failing name field is `fastest`: got `st04m602`.
- T5: `fastest` bare.
- T6: `best.run` bare (after the kill rewrite, bursts has rows; without it the test would be vacuous).
- T7: group row `run` bare.
- T8: `runs` JSON bare; heading `weapons st04m603` (bare) lacks the prefix.
- T9: `run` bare in `herding st04m603`; `runs[].name` bare in `--all`.
- T10: `attempts[].name` bare; `noTrace` bare (`st04m606`).
- T11: text `PB 0:02.00 (st04m602)`; `pbRun` `st04m602`; `pb.file` `st04m602.lmp`.
- T12: stderr `ambiguous run st04m602, st04m603` and `no detail trace for st04m602 (...)`.

## Interfaces assumed

- No CLI change. Same flags: `--owner <player>` (the OWNER_COMMANDS list), `--cat m`, `--json`, `--detail`, `--write`.
- `load()` returns runs with `name` `<owner>/<stem>` when `owner` is set, bare when it is `''`. `file` stays the file name.
- Fight data writer (`fightData` in `fightdata.mjs`) writes bare stems for owner runs (e.g. via a bare `stem` field or by
  stripping the prefix at the write).
- `resolveOwned` / `pickAny` do not add the owner a second time to a name that already carries it.
- Output of `pb.file` for a player: see Choice 1.

## Choices and ambiguities for the user

1. `pb.file` form under `brief --owner`: `someplayer/st04m602.lmp` (file name qualified, as this plan assumes) or
   `st04m602.lmp` with only `pbRun` qualified. The rule says "pbRun/pb.file", so the plan qualifies both.
2. `compare` has no `--owner`; its names are qualified only through `<player>/<run>` (T2, T13 GREEN). Say if `compare`
   should also take `--owner` (that would be a new option, with its own RED tests).
3. The stderr note "N runs entered areas outside every region" lists run names. Not covered: it needs a player's trace on a
   sector no region maps (a further rewrite), and the note text is not yet fixed. Add a test if you want it.
4. `attempts` `noTrace` (T10) is in the `attempts` output (query.mjs line ~1020); if you meant only `fights --build`
   `noTrace`, T10 narrows to the attempts names.
