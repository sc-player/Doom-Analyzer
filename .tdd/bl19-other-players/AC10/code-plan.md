# AC10 code plan: no player's demo changes a user view; each player gets their own view set

Status: planned 2026-12-08 (code planner). Production code not written. Test files not changed.
Owner '' = the user. Every function below defaults to owner '' so the user's path is the current code.

## 0. Decisions carried in from the test plan (approved "all recommendations")
- Player view folder = `<owner><code>` beside the user's (UV Speed = `<owner>`). `player4m/` for player4's UV Max.
- Player cutoff and PB come from the player's own rows only (choice 1).
- Owner names that clash are indexed with an error and get no view (choice 2). Test F (regression) is still unwritten:
  see section 7.
- Zero-user map works: a map with no user error-free row writes no user view folder; user `attempts.csv` stays written
  (header-only), as today (choice 3).
- Player's new PB is reported as the player's view name, `newPb: ['player4m']` (choice 4).

## 1. scripts/lib/category.mjs (pure)

### 1a. `defaultCategory({ wad, mapFolder, map, code, dir, owner = '' })`
- `name: (owner || mapFolder) + code` (was `mapFolder + code`). Other keys unchanged.
- Turns green: category-run B "player's view set" tests (default category.json name), no pure test.

### 1b. `mapViews(index, owner = '')`
- Filter `if (r.error !== '' || str(r.owner) !== owner) continue;` before the `set.add` lines. Everything else same.
- Pure tests: RED `mapViews lists only the user's codes when no owner is named` (`['', 'm']`) and
  `mapViews of an owner lists the codes of that owner's rows only` (`['o']` for player4).
- Callers: writeMap (per owner), processDemos newPb loop (per owner), query.mjs line ~372 keeps the default.

### 1c. `pickPb(index, view, owner = '')`
- Filter: `str(r.owner) === owner` replaces `isUserRun(r)`.
- `pb: runs/${runFolderName(best.time, best.file, str(best.owner))}` (owner '' for the user: same string).
- Turns green: `pickPb of an owner names only that owner's run`.

### 1d. `attemptCutoff(index, view, owner = '')`
- `const pb = pickPb(index, view, owner);`
- reference filter: `str(r.owner) === owner && r.intended === view.category && r.error === '' && r.tics !== ''`.
- Turns green: `attemptCutoff of an owner uses that owner's rows only` (25 for the 100-tic player demo).
- User: identical numbers (isUserRun == owner '').

### 1e. `progressRows(index, view, { timeZone, owner = '' } = {})`
- `const cutoff = attemptCutoff(index, view, owner);`
- `counted` filter: `str(r.owner) === owner` replaces `isUserRun(r)`.
- Turns green: `progressRows of an owner counts that owner's runs only`.

### 1f. `folderReference(rows)` (user first)
- Split the current body into `referenceOf(rs)` (same logic, unchanged sort), then:
  `return referenceOf(rows.filter(r => str(r.owner) === '')) ?? referenceOf(rows);`
- Users's rows with a unique reference win; otherwise every row (a player-only map gets the players' reference).
- Turns green: `folderReference prefers the user's rows`. Guard: `uses the player rows when there are no user rows` stays green.
- Callers: loadView (default category wad/map), processDemos `ref`/`mismatch` (a player row on another WAD is then a
  mismatch against the user's reference, as wanted).

### 1g. `complevelCheck(rows, lump = null)` (user first)
- When `lump == null`: `expected` = majority over `rows.filter(owner '')` that have a complevel, when that majority is
  unique; otherwise the majority over all rows (current rule, unique top count). Ties: no expected (as today).
- The `by` text is unchanged (`most demos here: N`). Every row is still annotated against `expected` (a player's row
  at 2 gets `complevel 2 (most demos here: 9)`).
- Turns green: `complevelCheck takes the expected complevel from the user's rows`, and (via processDemos) the regression
  `a player's demo at another complevel adds no complevel note to the user's index row`.
- Guard: `complevelCheck with no user rows takes the players' majority` (falls to all rows: same as now).

### 1h. New exports (owner names, view names, clashes)
```js
const MAP_ENTRIES = ['attempts', 'map', 'others', 'runs'];   // folders the map folder holds besides the views
export const viewNameOf = (owner, code) => str(owner) + code; // '' owner: the user's view name is the map folder + code (see loadView)
export function ownerClashes(owners, mapFolder) -> Map<owner, message>
```
`ownerClashes` (pure, the single rule for choice 2):
- Candidates: the distinct non-empty owners, sorted with `cmpStr` (so the later name is the one refused).
- For each owner o, in order: for each code c in `viewCodes()` (all codes, not only the ones with views, so the rule is
  stable): `name = o + c`.
  - refused, static: `MAP_ENTRIES.includes(name)` → `owner ${o} would name a view ${name}, a folder of the map`.
  - refused, static: `name.startsWith(mapFolder) && viewCodes().includes(name.slice(mapFolder.length))` →
    `owner ${o} would name a view ${name}, the map's own view`.
  - refused, cross-owner: `taken.has(name)` → `owner ${o} would name a view ${name}, already the view of owner ${taken.get(name)}`.
  - A refused owner adds nothing to `taken`. An accepted owner adds `o + c` → `o` for every code.
- Result: Map of refused owners to their message. The user ('') is never in it.
- Examples: owner `runs` (UV Speed view `runs`) refused; `strg04` in map `strg/strg04` refused (UV Speed view = the user's);
  `strg04m` refused (the user's m view); `player4` accepted, `player4m` refused when `player4` is sorted first (its
  `m` view is `player4m`, its UV Speed view `player4m` is the same name) — the later one is refused.
- Where it is used: section 2 (inspect, static check of the one owner) and section 3 (step 6, all owners of the map).

### 1i. `parseRunFolder(name)` (for regions --check-runs)
- `const m = /^(?:([a-z0-9-]+)_)?\d+\.\d{2}_(.+)$/.exec(String(name)); return m ? { owner: m[1] ?? '', stem: m[2] } : null;`
- Same regex as `RUN_NAME` in category-run.mjs (which may switch to it later; not needed now).

### 1j. Unchanged
- `isUserRun` stays exported (query.mjs uses it; after 1e/1c nothing in category.mjs or category-run.mjs needs it;
  category-run's `isUserRun` import is removed when unused, see 2c).
- `countsFor`, `intendedCode`, `attemptsFile` (already owner-aware), `runFolderName` (already owner-aware).

## 2. scripts/lib/category-run.mjs

### 2a. `viewName(g, code, owner = '')`
- `(str(owner) || lastSegment(g.dir)) + code`. Current call sites pass no owner: same names for the user.

### 2b. `loadView(dir, g, code, warnings, owner = '')`
- `const name = viewName(g, code, owner);` `path = join(dir, name, 'category.json')`.
- `defaultCategory({ wad, mapFolder: lastSegment(g.dir), map, code, dir: g.dir, owner })`.
- `at` (warning prefix) uses `name`. Otherwise unchanged.

### 2c. `mapGroup(g, cfg, warnings)`
- `g.viewOf = (code, owner = '') => { const k = `${owner}|${code}`; return views.get(k) ?? views.set(k, loadView(dir, g, code, warnings, owner)).get(k); };`
- Import: drop `isUserRun` (no longer used here) if the 2e/2f edits remove its last use. `pickPb`, `progressRows`,
  `attemptCutoff`, `mapViews`, `folderReference`, `ownerClashes`, `complevelCheck` are imported.

### 2d. `inspect(path, i, ...)` (static refusal, no replay)
- Right after `const key = split.key;` and before `demoTarget`:
  ```js
  const clash = split.owner ? ownerClashes([split.owner], lastSegment(key)).get(split.owner) : null;
  if (clash) {
    const map = { dir: key, mapFolder: lastSegment(key), wad: '', map: '' };
    return { item: { ...item?? , ...} }   // see below
  }
  ```
  The `item` object is built after the checks in the current code: build it inline:
  `{ item: { i, base, abs, buf, stat, dir: key, map, problem: clash } }`.
  Result: indexed with `error` naming the clash (step 4 `it.problem` path), owner set by indexRow, never replayed, no view.
- Guard: `key` is non-empty here (split of a path with an others folder always has a key; a demo directly in the demo dir
  has no owner).

### 2e. `writeMap(g, cfg, { traceBuild, timeZone })` — views part only (rest unchanged)
Replace the final `for (const code of mapViews(g.merged))` loop with:
```js
const clashes = g.clashes ?? new Map();
const owners = ['', ...[...new Set(g.merged.map(ownerOf))].filter(o => o !== '').sort(cmpStr)];  // cmpStr: a local helper (a < b)
for (const o of owners) {
  if (clashes.has(o)) continue;                       // refused owner: no view (its folders belong to the other owner)
  const rowsOk = g.merged.some(r => ownerOf(r) === o && r.error === '');
  if (o !== '' && !rowsOk) {                          // stale player views: removed only when the owner has no error-free row
    for (const c of VIEW_CODES) { const p = join(dir, viewName(g, c, o)); if (existsSync(p)) rmSync(p, RM_OPTS); }
    continue;
  }
  for (const code of mapViews(g.merged, o)) {
    const { view, path, exists } = g.viewOf(code, o);
    const name = viewName(g, code, o);
    const anDir = join(dir, name, 'analysis');
    mkdirSync(anDir, { recursive: true });
    if (!exists) writeFile(path, json(view));
    writeFile(join(anDir, 'pb.json'), json(pickPb(g.merged, view, o)));
    writeFile(join(anDir, 'progress.csv'), toCsv(progressRows(g.merged, view, { timeZone, owner: o }), PROGRESS_COLUMNS));
  }
}
```
- `ownerOf` already exists in writeMap (`r.owner ?? ''`). Use a module-level `const ownerOf = r => str(r.owner)` if needed (str is defined below writeMap? `str` is defined at line 143, before writeMap: fine).
- Note `viewName(g, c, o)` for stale removal with `c` from `VIEW_CODES` (line 29, exists).
- The user's loop: `mapViews(g.merged, '')` = same codes as today's `mapViews(g.merged)` (it filtered by error only; now also by owner '').
- Missing user rows: `mapViews(merged, '')` is `[]` → no user folder (zero-user constraint).
- Attempts file (existing loop) and index.csv unchanged; the attempts loop already removes a player's file when the owner has
  no error-free row.

### 2f. `processDemos` (step 4 and step 6)
Step 6, right after `g.merged = complevelCheck(applied.index, groupLump(g, cfg));` add:
```js
g.clashes = ownerClashes(g.merged.map(r => str(r.owner)), lastSegment(g.dir));
g.merged = g.merged.map(r => g.clashes.has(str(r.owner)) && r.error === ''
  ? { ...r, error: g.clashes.get(str(r.owner)) } : r);
```
(Before the `byKey` line so that the job rows take the new objects.)
- Step 4 is unchanged (refresh and failing paths as now).

Attempt cutoff (step 6, the `for (const job of g.unfinished)` loop):
```js
const owner = str(row.owner);
const attempt = row.intended === '?'
  || (row.tics !== '' && tics >= attemptCutoff(g.merged, g.viewOf(row.intended, owner).view, owner));
```
- The attempts push already uses `row.owner ?? ''`; keep it.

newPb (step 6, replacing the `pbs` block and the `hits` line):
```js
const pbs = [];   // [owner, code, file key]
for (const o of ['', ...[...new Set(g.merged.map(r => str(r.owner)))].filter(o => o && !g.clashes.has(o)).sort(cmpStr)]) {
  if (o && !g.merged.some(r => str(r.owner) === o && r.error === '')) continue;
  for (const code of mapViews(g.merged, o)) {
    const { view } = g.viewOf(code, o);
    const before = pickPb(g.index, view, o), after = pickPb(g.merged, view, o);
    if (after.pb && (!before.pb || demoKey(after.file) !== demoKey(before.file))) pbs.push([o, code, demoKey(after.file)]);
  }
}
// in the g.finished loop:
const hits = pbs.filter(([o, , file]) => file === demoKey(row.file) && o === str(row.owner)).map(([, c]) => c)
  .sort((a, b) => (b === row.intended) - (a === row.intended) || rank(a) - rank(b));
newPb: hits.map(c => viewName(g, c, str(row.owner))),
```
- Replaces the `isUserRun(row)` test: a player's PB only names that player's views.
- The owner-list expression should be shared with 2e (one local helper `ownersOf(g)` returning owners in writeMap order,
  '' first, excluding clashes where needed). Implementer may choose the helper; behaviour above is the contract.
- Turns green: `processDemos gives a player's finished NoMo run its own view's PB and reports it there` (newPb ['player4o'],
  `NEW PB: player4o`), `keeps two players' views apart`.

### 2g. Unchanged
- `removeStaleRuns`, `syncRunIntents`, `writeRun`, run folders, attempts writing, `runKey`.
- `g.viewOf` is only used in 2e, attempt cutoff, newPb and mapGroup: all updated above.

## 3. Turns green in category-run.test.mjs (describe B)
- bytes of the user's pb/progress/attempts unchanged + view list `['strg04','strg04m','player4m']` (2e, 2a).
- NoMo leak: no `strg04o` (2e: player's o view is `player4o`); `player4o/analysis/pb.json` `{pb:null}`; progress one row
  attempts 1 finishes 0 (1c, 1e, 2e); attempt in `attempts/player4/attempts.csv` (already the AC8 path).
- Own PB, newPb `['player4o']` (2f newPb, 1c).
- Two players (2e loop over owners, 1c per owner).
- Complevel regression (1g, and the user row check stays '').
- Zero-user: only player demos → `mapViews(merged, '')` empty → no user view folder; player views written; `failed` false
  (2e, 1f, 1g). `index.csv` 2 rows owner player4.
- Only attempts: `player4o/analysis/pb.json` `{pb:null}`, no `strg04o` (2e).
- Clash (choice 2): inspect (2d) and step 6 (2f). Test F is not written yet (see section 7).

## 4. scripts/query.mjs (`fights --build --owner`)
- parseArgs options: add `owner: { type: 'string', default: '' }`.
- Validation (near the parseArgs try): if `parsed.values.owner` is non-empty, it must match `/^[a-z0-9-]+$/` and the command
  must be `fights` with `--build`; else `usage(...)` (exit 1). Keep the user path unchanged when `--owner` is absent.
- `load(mapPath, code, { detail = false, owner = '' } = {})`:
  - `runs`: `.filter(r => str(r.owner) === owner && r.time !== '' && countsFor(r, code))` (was `isUserRun(r)`; `r.owner` is ''
    for user rows, so the user path is the same). `isUserRun` import removed only if unused elsewhere (grep before editing).
  - `attemptsDir` / rows file: `const af = join(dir, ...attemptsFile(owner).split('/'))` (attemptsFile from category.mjs,
    already exported and owner-aware: 'attempts.csv' for '', 'attempts/<owner>/attempts.csv' otherwise); trace path
    `join(dirname(af), `${stem}${detail ? '.detail' : ''}.csv.gz`)`.
  - `pbFile` view: `(owner || parts.at(-1)) + code`.
- Call at line ~399: `load(mapPath, o.cat, { detail: o.detail, owner: o.owner })`.
- `fights --build` branch (line ~891): `const outDir = join(dir, (o.owner || mapPath.split(/[\\/]+/).filter(Boolean).at(-1)) + o.cat, 'analysis');`
  The rest (fightData, write) unchanged. No mkdir for a missing view is needed: the CLI only asks for owners that have a
  view (section 5).
- Turns green: `fights --build --owner player4 reads that player's runs only` (player4m/analysis/fight-data.json, summary runs 1
  attempts 0, the user's file bytes unchanged). The test's `q` helper passes `--cat m`.
- Other commands: `load(..., {})` default owner '' = unchanged.
- Help text (USAGE line 78 and the header): add `[--owner <player>]` to `fights ... --build`.

## 5. scripts/category.mjs (CLI, fight data per owner)
- `main()`: in the `update` branch set `let onlyOwner;` → `onlyOwner = parts[at + 1].toLowerCase()` when `at >= 0`, else undefined.
  Pass `buildFightData(result.maps ?? [], onlyOwner)` (replace `buildFightData(result.maps ?? [])`).
- `buildFightData(maps, onlyOwner)`:
  - For each `key` in maps (unchanged: fights.json check, categories from routes, cat default 'm'):
    - owners: if `onlyOwner !== undefined` → `[onlyOwner]` (no user, see the zero-user CLI test that forbids a user build);
      else read `<runsDir>/<key>/index.csv` with `parseCsv` (demo.mjs) and take `['']` only when some user row has
      `error === ''`, plus each distinct non-empty owner with an error-free row, sorted.
    - For each owner and cat: for an owner (non-'' ) skip when `join(mapDir, owner + cat)` is not a directory (no view,
      no fight data, no warning). The user keeps the current behaviour (always built when it has an error-free row; this
      is the only new condition for the user: a zero-user map gets no user fight data).
    - spawn: `[QUERY, key, 'fights', '--build', '--cat', cat, ...(owner ? ['--owner', owner] : [])]`. Output and
      warning text unchanged (`fight data: ...`).
- Turns green: `update of a player's folder builds the player's fight data beside the user's and leaves the user's bytes
  unchanged` (player4m fight data exists; no user rebuild, so the user's bytes are unchanged), and `update of a map with
  only a player's demos builds the player's fight data and exits 0` (exit 0; no strg04m fight data).
- Existing `add rebuilds the fight data` (no player): owners [''] → same single build as today. Its stdout check must
  still find `fight data:` (no edit expected).

## 6. scripts/regions.mjs (`--check-runs`)
- Import `parseRunFolder` from `./lib/category.mjs` (check the file's existing imports first).
- Finished runs:
  ```js
  const finished = !existsSync(runsDir) ? [] : readdirSync(runsDir).filter(r => existsSync(join(runsDir, r, 'trace.csv')))
    .map(r => {
      const p = parseRunFolder(r) ?? { owner: '', stem: r };
      const name = p.owner ? `${p.owner}/${r}` : p.stem;   // see the note: the test asks for the folder name of a player's run
      return { name, text: readFileSync(join(runsDir, r, 'trace.csv'), 'utf8') };
    });
  ```
  Note for the user: a user's run is labelled by its stem (`strg04m-00001`, unchanged), a player's finished run by
  `<owner>/<run folder name>` (`player4/player4_0001.00_strg04m-00004`) because the RED test asserts that exact text.
- Attempts: top-level `attempts/*.csv.gz` (unchanged, user, name = stem) and, for each subdirectory `attempts/<owner>/`,
  its `*.csv.gz` files that are not `.detail.csv.gz`, named `${owner}/${stem}` (test: `player4/strg04m-00005 at tic 9`).
- Output lines (count line, `area N (sector S): k runs: name at tic T`) unchanged; `checkRuns` unchanged (it takes
  `{ name, text }`).
- Writes nothing (unchanged). Turns green: `--check-runs lists a player's run and attempt ... labelled with the owner`.

## 7. Owner-name clash test (choice 2, not yet written)
- Test F in `test/unit/category-run.test.mjs` (describe B, after the zero-user tests), named
  `regression: a player whose view name is a folder or view of the map writes no view over it`:
  owner `strg04` (map folder) with a finished m run, and owner `player4` + `player4m` pair (cross-owner) in a second run.
  Assert: the demo's index row has the clash in `error`, no run folder, no view folder for the clashing owner, user
  files unchanged. This test is the orchestrator's to add (RED before code, as the test plan's F says); the plan's code
  makes it pass. Not one of the 19 RED tests.

## 8. Risks to existing (pinned) tests
- `category-run.test.mjs` ~line 1714 (AC8 retrace): `snapshot(mapDir, rel => rel.startsWith('attempts/<player>/'))` is
  compared before and after a retrace of the player's demos. Now the player's views (`<player>m/`) are in that snapshot
  and change when the retraced demo changes the player's progress/PB. Likely RED after GREEN. Fix: the skip predicate also
  skips `<player>` view folders (test edit, needs approval; the views are expected to change).
- `category-run.test.mjs` ~line 1338 (rerun replays nothing, whole map snapshot): second run writes identical bytes, so
  green (writeFile skips equal bytes).
- `category-run.test.mjs` ~line 1378 (player's refused demo: `lsSorted(md) == ['attempts.csv','index.csv']`): a refused
  owner has no error-free row → no views, no player attempts file → green.
- `category-run.test.mjs` ~lines 277, 417, 437, 465, 518, 546-604, 824-836, 1064, 1816, 2031: user-only maps (no player
  rows) or player demos with errors → same listings. Checked by reading; no change expected.
- `category-run.test.mjs` AC8 short-unfinished test (~1637): already edited (player finishes F189 first); green with 1d.
- `category-cli.test.mjs` line ~201/~605 (alpha refresh, no demos, no views): no player views written → green.
- `category-cli.test.mjs` line ~369 (`FOLDER_DEMOS` listing): the `other` folder is not `others`; user-only → green.
- `category-cli.test.mjs` new player fight-data test: its assertion `!readFileSync(pfd).includes('strg04m')` cannot pass for
  any implementation: fightData writes run and attempt stems (`strg04m-00200`, `strg04m-00100`) into the file. Test is
  wrong as written; proposed assertion `!text.includes('strg04m-00189')` (the user's F189 only). Needs user approval.
- Pure tests in category.test.mjs: all rows owner-less → same results (checked for mapViews, pickPb, attemptCutoff,
  progressRows, folderReference, complevelCheck tests).
- `query.mjs` default `load()` owner '' = the user's rows: unchanged results (isUserRun === owner '').
- Behaviour change, not covered by a pinned test: `folderReference` and `complevelCheck` now prefer the user's rows. For a
  map with more player rows than user rows, the user's default category.json wad/map and the mismatch notes change only when
  the user's reference differs from the players' majority (intended).
- Behaviour change: the user's fight data is not built for a map with no user error-free row (new rule in section 5).

## 9. Order (run tests between steps)
1. category.mjs: 1a-1i. Run `node --test test/unit/category.test.mjs` (7 RED → green; all others green).
2. category-run.mjs: 2a-2g (and 2d inspect). Run `node --test test/unit/category-run.test.mjs` (7 B RED → green;
   expect the ~1714 AC8 snapshot test to fail: see section 8, stop and report rather than editing).
3. query.mjs: section 4. Run `node --test test/unit/query-fights.test.mjs`.
4. scripts/category.mjs: section 5. Run `node --test test/unit/category-cli.test.mjs` (player fight-data assertion stays
   RED until the user approves its edit).
5. regions.mjs: section 6. Run `node --test test/unit/regions-cli.test.mjs`.
6. `npm test` (unit) and `npm run test:integration` (must show 66/66 still; the integration user files do not change).

## 10. Callers (every changed signature)
- `mapViews`: category-run writeMap, processDemos newPb; query.mjs and tests use the default.
- `pickPb`, `attemptCutoff`, `progressRows`: category-run (writeMap, newPb, attempt cutoff); query.mjs does not call them
  beyond `pbFile` (no change); `brief.mjs` may call pickPb/progressRows: grep before GREEN (default owner keeps them the same).
- `folderReference`: category-run (loadView, processDemos ref); `complevelCheck`: processDemos only.
- `defaultCategory`: loadView only. `viewName`: writeMap, processDemos newPb, loadView.
- `loadView`, `mapGroup().viewOf`: category-run only.
- `buildFightData`: scripts/category.mjs only. `load` (query.mjs): called from one place with options.

## 11. Open points for the user (also in the handback)
1. Test F (clash regression) must be written before the code (orchestrator), if choice 2 stands.
2. The `--check-runs` label of a player's finished run: the test asks for the folder name (`player4/player4_0001.00_…`),
   the attempt for the stem (`player4/strg04m-00005`). Confirm, or the test edits to stems.
3. The fight-data assertion `!includes('strg04m')` cannot pass; proposed `!includes('strg04m-00189')`.
4. The AC8 retrace snapshot (~1714) needs the player's view folders skipped (or the test accepts the change).
5. Map with no user error-free row gets no user fight data (new rule, section 5).
