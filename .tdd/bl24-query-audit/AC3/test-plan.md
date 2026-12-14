# AC3 test plan: `--owner` and `--json/--csv` in the same table

Same file and harness (`test/unit/query-options.test.mjs`); table as in AC1 and AC2.

## Cases
| test | setup | action | assertion |
|---|---|---|---|
| --owner is refused with its existing reason on each refusing command | sandbox | `map regions`, `map weapons`, `map pickups`, `routes fights --propose`, `routes build` each with `--owner someplayer` | exit 1, stdout empty, stderr matches `<group> <command> takes no --owner` and the reason: `the listing is map-level` (regions, pickups), `the reference is map-level` (weapons), `a run is named <player>/<run>` (routes fights), `the catalogue is built from every owner` (routes build) |
| every run command refuses --owner with the run reason | sandbox | all ten `run <c> st04m601 --owner p` | `run <c> takes no --owner` + `a run is named <player>/<run>` |
| --owner is accepted exactly where declared | sandbox | the `owner` column of the table (AC1/AC2): for each command with it, spawn with `--owner someplayer` (`stats fights --build`) | no `takes no --owner` and no `--owner:` refusal |
| --owner is refused on every command without it in the table | sandbox | complement of the column: all (group, command) pairs, `--owner p` | refuse; the set of refusers equals the set not in the `owner` column (derived, not hand-listed twice) |
| owner conditions keep their messages | sandbox | `stats fights --owner p` (no build) -> `takes it only with --build`; `routes list --match x --owner p` -> `cannot be combined`; bad names `../x`, `Bad_Name` on each owner-taking command -> `--owner: a player name` | unchanged text |
| OWNER_RULES and OWNER_REFUSED are gone | static | read `scripts/query.mjs` source | does not contain `OWNER_RULES` or `OWNER_REFUSED`; contains `const OPTIONS` |
| --json with --csv is a usage error | sandbox | `map runs --json --csv`, `map regions --json --csv`, `routes list --json --csv`, `stats sections --json --csv`, `run route st04m601 --json --csv` | exit 1, stdout empty, stderr matches `/--json and --csv/` and USAGE |
| --json alone and --csv alone are not errors | sandbox | `map regions --json`, `map regions --csv`, `map weapons --csv` | no `--json and --csv` message |
| --json with --csv is refused before the data is read | sandbox, no map data | `map runs --json --csv` on missing map | the json/csv message, not `no map data` |
| the existing owner tests keep passing unchanged | existing | `query-groups.test.mjs` "--owner is taken by ... refused everywhere else" and "bad --owner name" (except the deliberate `--cat m` edit on `map brief` from AC1) | green without edits to the owner logic |

## Expected RED
- Reason-text test: today the text is `--owner: not for map regions, the listing is map-level` (no `takes no --owner`), so the `takes no --owner` part of the match fails; the reason part would already match. RED on the new prefix only.
- Run-command test: today `--owner: not for run commands, ...`; same prefix failure.
- Complement test: GREEN today in effect (refusals exist); kept as the guard that the table-derived set equals the old set. Not a planning error: the "OWNER_RULES gone" test and prefix tests carry the RED.
- "accepted exactly where declared", "owner conditions keep", "existing owner tests": GREEN guards.
- "OWNER_RULES gone": fails today (`OWNER_RULES` present; `OPTIONS` absent).
- json+csv tests: today both are accepted (json wins), exit 0, so `exit 1` fails. "alone" tests are GREEN guards. "refused before data" fails (`no map data`).

## Interfaces assumed
- Error message format for owner: `<group> <command> takes no --owner: <existing reason>`; reasons exactly as listed above (the text after "not for ... , "), ambiguity noted below.
- `--json` with `--csv`: message containing `--json and --csv` (e.g. `--json and --csv cannot be combined`), checked right after option parsing and before data access.
- `OPTIONS` const and no `OWNER_RULES`/`OWNER_REFUSED` identifiers in `scripts/query.mjs`.
- Cross-option owner messages (`takes it only with --build`, `cannot be combined`, `a player name`) unchanged.
