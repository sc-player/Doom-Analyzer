# AC14 test plan (rewrite for the owner-split design): a player's run is `<player>/<run>` and resolves only among that player's runs

Group G2 (AC13 + AC14 + AC15, replanned 2026-12-08 after the owner-split design decisions). No tests or production code written.
Fixture: `mapWithOthers` from `test/helpers/others-fixture.mjs` (AC13 plan). The user has `st04m602` (finished, 0:02.86,
complevel 21), `st04m601` (attempt) and a pb.json naming `st04m602.lmp`. `someplayer` has `st04m602` (finished, 0:02.00,
complevel 9), `st04m603` (finished, 0:02.50, complevel 9) and attempt `st04m604` in `attempts/someplayer/attempts.csv`.

## Design this plan tests

- A bare name (`st04m602`, `pb`, `240`) resolves among the user's runs and attempts only. Nothing changes for the user.
- `<player>/<run>` resolves among that player's finished runs and attempts only (their own rows, their own folder).
- `<player>/pb` is that player's fastest finished run (Q6, recommended, in state.json answers).
- A player's run is never `pb: true` for the user. Its complevel and wad come from its own index row.
- Zero-user rule: a player's run resolves on a map with no user runs.

## What the code does now (scripts/query.mjs)

- `pick(runs, pbRun, name, attempts)` (line ~277): `pb` or `undefined` gives the PB; otherwise exact name, substring over
  finished runs, then substring over attempts only when no finished run matches. There is no `<owner>/` form.
- `load()` (line ~94) returns one owner's runs and attempts. Every `<player>/` name fails with `no run matching`.
- `main()` (line ~427) fails with `no finished runs for category` when the user has no runs, before any command runs.
  This guard blocks the zero-user case (T9).
- `pb` flag: `r.file.toLowerCase() === pbFile` from the user's pb.json. A player's run with the same file name would
  get `pb: true` if the pool were merged without the owner check (T7 guards this).

## Cases

Files: `test/unit/query-cli.test.mjs` (new describe `query CLI: a player's run names (BL19 AC14)`). The complevel test
moves to AC15 (`outline`), and the `fights --propose` test moves to AC15 as well.

| # | Test name | Setup | Action | Assertion | Status |
|---|---|---|---|---|---|
| T1 | `someplayer/st04m60 is ambiguous and names both candidates as someplayer/...` | shared fixture | `milestones someplayer/st04m60 --cat m` | exit 1; stderr matches `/ambiguous run someplayer\/st04m60: .*someplayer\/st04m603.*someplayer\/st04m604/`; no bare `st04m602` candidate in stderr | KEEP, RED: `no run matching someplayer/st04m60` today. Needs the all-candidates rule for `<player>/` names (choice 1) |
| T2 | `someplayer/st04m603 resolves to their finished run` | shared fixture | `milestones someplayer/st04m603 --cat m --json` | exit 0; `[['tag:3', 40], ['line:12', 88], ['exit', 88]]` | KEEP, RED: `no run matching someplayer/st04m603` |
| T3 | `someplayer/st04m604 resolves to their attempt, which ends at its death` | shared fixture | `milestones someplayer/st04m604 --cat m --json` | exit 0; `[['tag:3', 20]]` (only milestones before its endTic 40) | KEEP, RED: no match today (the attempts list is the user's) |
| T4 | `a bare run name resolves to the user's run only, never to a player's run of the same name` | shared fixture | `milestones st04m602 --cat m --json` | exit 0; `[['tag:3', 20], ['tag:4', 60], ['line:12', 100], ['exit', 100]]` (the user's `0:02.86` trace) | KEEP, GREEN guard: the player's runs are not in the bare-name pool today; this stops an ambiguous match later |
| T5 | `someplayer/st04m602 resolves to the player's own run, not the user's (same file name)` | shared fixture | `milestones someplayer/st04m602 --cat m --json` | exit 0; `[['tag:3', 15], ['tag:4', 40], ['line:12', 70], ['exit', 70]]` (the player's `0:02.00` trace) | NEW, RED: `no run matching someplayer/st04m602` |
| T6 | `SomePlayer/st04m603 resolves: the owner name is matched case-insensitively` | shared fixture | `milestones SomePlayer/st04m603 --cat m --json` | exit 0; same as T2 | NEW, RED: `no run matching` (the owner is lower-cased on split in AC1, so this is the pool's match rule) |
| T7 | `nobody/st04m602 is an error that names the player` | shared fixture | `milestones nobody/st04m602 --cat m` | exit 1; stderr matches `/no player nobody on this map/` | KEEP, RED on the wording (today `no run matching nobody/st04m602`, which names the player but not as "no player"). Choice 2 decides the wording. If the current wording is kept, rewrite to `/nobody/` and it becomes a GREEN guard |
| T8 | `someplayer/zz is an error naming the player and the run: no run matching someplayer/zz` | shared fixture | `milestones someplayer/zz --cat m` | exit 1; stderr contains `no run matching someplayer/zz` | KEEP, GREEN guard (today's text is the required text; a change that said "no player" for a known player would break it) |
| T9 | `pb names the user's run even when a player's demo has the same file name (the player's run is never pb: true)` | shared fixture | `milestones pb --cat m --json`, `regions --cat m --json` | `pb` gives the user's `0:02.86` milestones `[['tag:3', 20], ['tag:4', 60], ['line:12', 100], ['exit', 100]]`; `regions` stdout has no `someplayer` | KEEP, GREEN guard. It becomes a real check once player runs enter the pool: a merged `runs.find(r => r.pb)` or a file-name match would pick the player's run |
| T10 | `a player's run resolves on a map with no user runs` | `mapWithOthers(sb, { user: false })` (no user index row, trace, attempts.csv, pb.json) | `milestones someplayer/st04m603 --cat m --json` | exit 0; as T2 | KEEP, RED: the `no finished runs` guard in `main()` fires before the name is looked up (same guard as AC13 C1) |
| T11 | `someplayer/pb is that player's fastest finished run` | shared fixture | `milestones someplayer/pb --cat m --json` | exit 0; the player's `0:02.00` st04m602 milestones (T5 values) | NEW, RED: `no run matching someplayer/pb` (Q6, recommended; choice 3 asks if it stays) |
| T12 | `pb with no user PB fails as today: a player's fastest run is never the user's PB` | `mapWithOthers` with the user's pb.json removed (user rows kept) | `milestones pb --cat m --json` | exit 1; stderr contains `no PB for this category`; stdout has no `someplayer` | GREEN guard: the PB-less message is today's. Guards that no pool fallback makes a player's run the `pb` |

Notes:
- T1 to T3, T5, T6, T10, T11 check the pool: `<player>/` searches only that player's finished runs and attempts.
  T1 mixes a finished run (`st04m603`) and an attempt (`st04m604`) in one candidate list. Choice 1 is the rule for it.
- T4, T8, T9 are the guards on the bare-name rule and the `pb` flag.
- T8 is a guard: it passes now, and the required text is unchanged. Choice 4 asks to keep or drop it.
- Moved out of AC14 (the old T8 and T10): `outline someplayer/st04m603 --weapons` (complevel 9, AC15) and
  `fights --propose someplayer/st04m603` (reference-only, AC15).

## Files
- `test/unit/query-cli.test.mjs`: T1 to T12 (new describe block).
- `test/unit/query-fights.test.mjs`: none for AC14 (its tests moved to AC15).
- `test/unit/query-attempts-as-runs.test.mjs`: none.
- The existing test "an ambiguous or unknown run name is an error naming the candidates" (query-cli.test.mjs ~line 101)
  uses bare names and keeps its text. No edit.

## Commands
- `node --test test/unit/query-cli.test.mjs`
- `npm test`

## Expected RED (summary)
- RED now: T1, T2, T3, T5, T6, T7 (wording), T10, T11.
- GREEN guards now: T4, T8, T9, T12.

## Interfaces assumed
- Name form `<player>/<run>`, `<player>` `[a-z0-9-]+`, matched case-insensitively. `<run>` uses today's bare-name rules
  (exact stem, unique substring, finished first) within that player's rows.
- `<player>/pb`: the player's fastest finished run.
- Errors (exit 1, stderr):
  - ambiguous: `ambiguous run someplayer/st04m60: someplayer/st04m603, someplayer/st04m604` (today's format, qualified);
  - unknown run for a known player: `no run matching someplayer/zz` (unchanged text);
  - unknown player: `no player nobody on this map` (choice 2).
- A player's run in output is named `someplayer/<stem>`. Its `pb` is false. Its complevel is its own row's.
- No new exports from `scripts/query.mjs` (it runs `main()` on import).

## Choices for the user
1. Ambiguity across finished runs and attempts. Today `pick` prefers finished runs and looks at attempts only when no
   finished run matches. T1 needs `someplayer/st04m60` ambiguous between a finished run and an attempt. Plan: the
   all-candidates rule applies to `<player>/` names only, so bare names keep today's behaviour.
2. Unknown player (T7): `no player nobody on this map` (plan), or keep today's `no run matching nobody/st04m602`?
3. `<player>/pb` (T11): keep (Q6, recommended), or drop and use `runs --owner <player>` (AC13) instead?
4. T8 is a guard that passes now. Keep it or drop it?
5. Fixture stems are the AC's (`st04m602`, ...). Real demo stems are `strg04m-00602`, so real-name tests would use
   `someplayer/00603`-style names. The plan keeps the AC's names.
