# AC9 test plan: `routes list` with no catalogue, and `--owner`

File: `test/unit/query-routes-list.test.mjs` (same file, setup and helpers as AC8). Tests L14, L15, L16, L17 of the AC8 plan
cover the `--owner` listing rule (only routes that owner followed, counts from that owner's rows); this plan adds the
no-catalogue behaviour and the remaining `--owner` edge cases.

## Behaviour pinned
No catalogue = `fights.json` missing, unreadable as routes, or with no route of category `--cat` (`catalogueRoutes(doc, cat)`
is empty; routes of other categories do not count; a category whose routes all lack units is NOT "no catalogue": it lists zero routes and the left-out note, AC8 L13). Then, after the existing no-PB check, `routes list`:
- builds nothing on the fly, writes nothing (no fights.json created, existing one byte-identical), exits 0;
- text: exactly one line (plus the final newline):
  `no routes catalogue for <Category name> [<cat>] in <map path>: build it with node scripts/query.mjs <map path> routes build (node scripts/category.mjs update <map path> builds it too)`
  e.g. `no routes catalogue for UV Max [m] in strg/strg04: build it with node scripts/query.mjs strg/strg04 routes build (node scripts/category.mjs update strg/strg04 builds it too)`
  (`<Category name>` from `CATEGORIES[cat].name`, the code itself when unknown; same text with `--owner`);
- `--json`: exactly `{ "note": <the line>, "routes": [], "branches": [], "none": [], "noUnits": [] }`;
- `--csv`: the line as text (like `noPb`), exit 0.
`--by regions` and `--match` are not affected (they never read the catalogue's routes list).

## Cases (all `--cat m` unless stated; fixture A = `mapWithOthers(sb)`, user and player present)
| id | test name | setup, action | assertion | expected RED |
|----|-----------|---------------|-----------|--------------|
| N1 | no fights.json prints the build hint and exits 0 | A; delete fights.json; text | status 0; `stdout` equals the note line + `\n` exactly (the example above); stderr empty | status 0 but stdout is the tree listing (`1 route: ...`): assertion "equal" fails |
| N2 | the note is not built on the fly and writes nothing | as N1 | `existsSync(fights.json)` false afterwards; stdout does not match `/route 1|routes?:/` | stdout matches today's listing |
| N3 | a fights.json with routes only in another category counts as no catalogue | fights.json = `{map, fights: [], routes: [{id:'nomo',cat:'o',units:['tag:3'],fights:[]}]}`; text | stdout is the note for `UV Max [m]`; file bytes unchanged | tree listing printed |
| N4 | a fights.json with no routes key counts as no catalogue | fights.json = `{map:'strg/strg04', fights: []}` | same note; file bytes unchanged | tree listing printed |
| N5 | `--json` gives an empty routes list and the note | A, fights.json deleted; `--json` | `deepEqual` to `{ note: <line>, routes: [], branches: [], none: [], noUnits: [] }` | `note` undefined, routes non-empty |
| N6 | `--csv` prints the note as text | `--csv` | status 0; stdout is the note line | tree CSV printed |
| N7 | the category name in the note follows `--cat` | A, fights.json with only an `m` route; `--cat o` (the user has no `o` runs: status must still be 0 -- if the existing "no finished runs for category" failure fires first, drop this case and say so) | note says `NoMo [o]` | fails with the no-finished-runs error or lists the tree |
| N8 | `--owner someplayer` with no catalogue says the same | A, fights.json deleted; `--owner someplayer` | status 0; stdout equals the same note line | tree listing for the player |
| N9 | the no-PB note still comes first | `mapWithOthers(sb, { user: false })`, fights.json deleted; `--json` | status 0; `note` matches `/PB/` and `/categor/`; does not match `/routes build/` | PASSES today (guard for the order of checks) |
| N10 | a catalogue that exists is not announced as missing | A; text | stdout does not match `/no routes catalogue/` | PASSES today (guard) |
| O1 | `--owner` lists only routes that owner followed | = AC8 L14 (do not duplicate; listed here for traceability) | | |
| O2 | `--owner` counts come from the owner's rows only, even for a route the user also follows | B (built), `--owner someplayer --json` | route `REC`: `runs ['someplayer/st04m602']` (the user's st04m602 not in it); `attempts []` | = AC8 L15 |
| O3 | `--owner` for a player with no demos on the map | A; `--owner nobody` | unchanged existing behaviour: exit and message as today (assert status and stderr equal those of `stats sections --owner nobody` run on the same sandbox) | PASSES today (guard against a changed owner check) |
| O4 | `--owner` with `--match` is still a usage error | A; `routes list --owner someplayer --match someplayer/st04m602` | status 1, stderr matches `/routes --owner and --match cannot be combined/` | PASSES today (guard) |

O1 and O2 are not extra tests (they are L14 and L15); keep the numbering in comments only. Tests: N1-N10, O3, O4.

## Expected RED summary
N1-N8 fail today (the CLI builds the route tree from the runs and prints it, whatever fights.json holds). N9, N10, O3, O4 pass today and
stay green (they pin the order of checks and the unchanged owner and match rules).

## Existing tests needing deliberate updates
Same list as the AC8 plan (query-cli lines ~124 and ~1371, query-attempts-as-runs ~249, integration query ~68): those sandboxes have no
catalogue or only a route without units, so they would now print the N1 note; each needs a `routes build --cat m` call first (or a
hand-written fights.json) before `routes list`. No other existing test reads the on-the-fly listing; the no-PB test (`query-cli` ~775)
passes unchanged because the PB check is first.

## Interfaces assumed
CLI only, as AC8. The note text above is the contract (code reads `CATEGORIES` from `scripts/lib/category.mjs`, already imported).

## Ambiguities
- Whether an unreadable fights.json (invalid JSON) is the existing hard error (`readFights` fails) rather than "no catalogue": assumed the
  existing error, not tested here.
- "Lists only the routes p followed" is judged live from p's rows (a run or attempt of p on the route), not from the stored `owners`
  (hand-written routes have none). With no `--owner` every catalogue route of the category is listed; the user asked for the player rule only.
