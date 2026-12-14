# AC2 test plan: declared options for `routes` and `stats`

Same file, harness, `ARG` values and refuse/accept definitions as AC1 (`test/unit/query-options.test.mjs`).

## Final table additions (hand-checked)
| command | takes | notes |
|---|---|---|
| routes list | cat by all finished detail owner route match | `by`/`all` stay until AC6/AC7; `match` excludes `owner` and `by regions` by existing messages |
| routes fights | cat finished detail route propose write min-kills | needs `--propose` (existing message); owner refused (AC3) |
| routes deaths | cat owner route | finished no (uses `loadAttempts` directly); detail ? |
| routes build | cat | `--cat` only when given; takes no run, no owner |
| stats regions | cat finished detail owner | |
| stats brief | cat owner | |
| stats sections | cat all finished detail owner route | `--n` no |
| stats bursts | cat n detail owner | `all` no, `by` no |
| stats herding | cat finished detail owner things | |
| stats groups | cat detail owner | finished ? |
| stats fights | cat finished detail owner route build describe | owner only with build (existing message); propose/write: existing message, see below |
| stats attempts | cat finished detail owner route | |
| stats weapons | cat finished detail owner | |
| stats pickups | cat owner | detail ? |
| stats ammo | cat owner | detail ? |

## Cases
| test | setup | action | assertion |
|---|---|---|---|
| routes and stats commands take their declared options | sandbox | per command one spawn with all `takes` except json/csv; `routes list` split in two spawns (`--cat m --by regions --all --finished --detail --owner p`; `--cat m --match x --route r --finished --detail`); `routes fights --propose --write --route r --min-kills 1 --cat m --finished --detail`; `stats fights --build --describe --route r --owner p --cat m --finished --detail` | accept (no `takes no --`) |
| routes and stats commands refuse an undeclared option | sandbox | per command, `--n 3` (`stats bursts`: `--by regions`) | refuse naming the option |
| each AC2 example is refused | sandbox | `stats pickups --by regions`, `routes deaths --finished`, `stats sections --n 3`, `routes build --owner x` (owner: reason text, AC3), `stats regions --things 1`, `stats ammo --route r`, `routes deaths --all`, `stats attempts --all`, `stats bursts --by regions` | refuse naming that option |
| routes build rejects options it does not take | sandbox | `routes build --finished`, `--detail`, `--route r` | refuse |
| stats fights keeps build, describe, owner, cat | sandbox | `stats fights --build --owner p --cat m`, `stats fights --describe`, `stats fights --route r` | no `takes no` |
| stats fights accepts an explicit empty cat | sandbox | `stats fights --build --cat ''` and `... --build --cat '' --owner p` (exactly the argv of `category.mjs`) | no `takes no`, no usage error text on `--cat`; exit code is whatever the data gives |
| category.mjs's two calls stay accepted | sandbox | `routes build` (no flags) and `stats fights --build --cat '' [--owner p]` | no `takes no` |
| stats fights refuses an option of another command | sandbox | `stats fights --all`, `--by regions`, `--match x` | refuse |
| existing cross-option messages keep their text | sandbox | `stats fights --propose`, `stats fights --write` -> `/drafting is/` and `routes fights --propose`; `routes fights` (no propose) -> `/drafts the catalogue/`; `routes list --match x --owner p` -> `/cannot be combined/`; `stats fights --owner p` (no build) -> `/takes it only with --build/`; `routes list --match x --by regions` -> `/drop --by regions/`; `stats herding st04m601`, `run herding` (no run) messages | exact existing wording (the existing message wins over the generic one: `--propose`/`--write` on `stats fights` must not say `takes no --propose`) |
| a bad value is still its own error | sandbox | `stats bursts --n 1` -> `/--n must be a whole number/`; `routes list --by x` -> `/--by must be/` | unchanged |
| the table covers every GROUPS command | static | read `GROUPS` from `scripts/query.mjs` source text (as `query-groups` reads source) and compare to the test's table keys | same set of `<group> <command>`; the test's own TABLES in `query-groups.test.mjs` also equals it |

## Expected RED
- Refuse tests: the option is accepted today (exit 0 or a data error), so exit-code/stderr assertions fail.
- "takes declared", "keeps build/describe/owner/cat", "explicit empty cat", "category.mjs's two calls", "existing cross-option messages", "bad value": GREEN today; they are guards against an over-strict table and for messages that must not change. Written first so they fail loudly if the table is wrong.
- "stats fights refuses ...": `--all`/`--by`/`--match` accepted today, RED.
- "table covers every command": RED only if the test compares against an exported or source-parsed `OPTIONS` object; plan: assert the source contains `const OPTIONS` and one key per GROUPS pair (parse with regex on the text); fails today ("OPTIONS not found").

## Interfaces assumed
- Same CLI contract as AC1. The code needs a `const OPTIONS = { 'group command': [option names], ... }` in `scripts/query.mjs` with a key per `<group> <command>` (the source-text test reads it; no export, no import of the script).
- Precedence: the existing cross-option checks (`--propose`/`--write` on `stats fights`, `routes fights` without `--propose`, `--owner` rules) run before the generic undeclared-option error, so their messages are kept.
