# BL19 AC9: update reads one level of others/ (code plan)

Given: `update <map>` reads the map's own .lmp files and each direct player folder's .lmp files under `others/`
(one level). `update <map>/others/<player>` reads that player's .lmp files only. The refresh key is always the map key.
A stray .lmp directly in `others/` and a player folder whose name fails `[a-z0-9-]+` are errors (exit 1), with no row.

RED tests: `test/unit/category.test.mjs` `mapDemoFiles (BL19 AC9)` (7 tests); `test/unit/category-cli.test.mjs`
`update strg/strg04 ... (BL19 AC9)` (7 tests).

## Changes

### 1. `scripts/lib/category.mjs`: add and export `mapDemoFiles(list, rel = '')`

Pure. `list(rel)` returns `[{ name, file }]` for the folder at `rel` ('' = map folder, `'others/alpha'` = a player
folder, as given, case kept); a missing folder returns `[]`. Returns paths relative to the map folder, '/' separators.

```js
// The demo files update reads (BL19 AC9): the map folder's own .lmp files, then the .lmp files directly in the
// others/ folder (strays, reported for processDemos to refuse), then each direct child folder's .lmp files (one
// level). With rel (a player folder, e.g. 'others/alpha') only that folder's files.
export function mapDemoFiles(list, rel = '') {
  const join2 = (a, b) => (a ? `${a}/${b}` : b);
  const lmps = folder => folderDemos(list(folder).filter(e => e.file).map(e => e.name)).map(n => join2(folder, n));
  if (rel) return lmps(rel);
  const out = lmps('');
  for (const o of list('').filter(e => !e.file && e.name.toLowerCase() === 'others').map(e => e.name)) {
    out.push(...lmps(o));
    for (const c of list(o).filter(e => !e.file)) out.push(...lmps(join2(o, c.name)));
  }
  return out;
}
```

Notes:
- `folderDemos` already exists (case-insensitive `.lmp`, no sort), so `['a.lmp','B.LMP']` keeps readdir order.
- Never lists `others/<p>/sub` (only direct children of `others`). Never lists a non-`others` folder.
- Invalid player names are NOT filtered here: they are returned so the CLI can refuse them with splitOwner's message
  (`owner folder some player is not [a-z0-9-]+`). The helper stays free of name rules.
- Player mode (`rel` given) lists only `rel`; it never touches `''`.

### 2. `scripts/category.mjs`: CLI

Imports: replace `folderDemos` with `mapDemoFiles`; add `splitOwner`. Remove the `files` helper (its only use is the
update branch). Add `entriesOf`:

```js
const entriesOf = dir => (isDir(dir) ? readdirSync(dir).map(name => ({ name, file: statSync(join(dir, name)).isFile() })) : []);
```

Top of `main`: `let paths, maps = [], refused = [];`

`update` branch, after the existing `isAbsolute` / `..` checks and before the existence checks:

```js
const at = parts.findLastIndex(p => p.toLowerCase() === 'others');
if (at >= 0 && (at === 0 || parts.length !== at + 2)) fail(`${arg} is not a map folder or a player folder (<map>/others/<player>)`);
if (at >= 0 && !/^[a-z0-9-]+$/.test(parts[at + 1].toLowerCase())) fail(`owner folder ${parts[at + 1]} is not [a-z0-9-]+`);
const mapParts = at >= 0 ? parts.slice(0, at) : parts;
const rel = at >= 0 ? parts.slice(at).join('/') : '';   // 'others/alpha', as given
const dir = join(demoDir, ...parts);
// existing checks on dir (exists, isDir) unchanged
const mapDir = join(demoDir, ...mapParts);
const found = mapDemoFiles(r => entriesOf(r ? join(mapDir, ...r.split('/')) : mapDir), rel);
paths = [];
for (const f of found) {
  const full = [...mapParts, ...f.split('/')];
  const split = splitOwner(full.join('/'));
  if (split.error) refused.push({ file: full.at(-1), owner: '', status: 'error', failed: true, message: split.error });
  else paths.push(join(demoDir, ...full));
}
maps = [folderKey(mapParts.join('/'))];
```

Hmm: `dir` existence check uses `parts` (the path as given), so `update <map>/others/<missing>` still gets "no demo folder". Keep that check.

Output and exit code, in `main` after processDemos:

```js
const outcomes = [...result.outcomes, ...refused];
for (const o of outcomes) console.log(reportLine(o));
...
process.exit(result.failed || refused.length ? 1 : 0);
```

`buildFightData(result.maps ?? [])` unchanged. Header comment (lines 3-7) updated: update reads the map's .lmp files
and its players' (`others/<player>`) one level down; `update <map>/others/<player>` reads one player.

### 3. Exit code decision: CLI-side outcomes with failed:true

`processDemos` stays unchanged. Its AC6 test (`category-run.test.mjs` ~1434) pins `failed: false` for splitOwner errors
(a bad owner folder and a nested demo), so changing `inspect()` would break a pinned test. The refusals happen in the
CLI before processDemos, so they never reach its outcome list: no row, no replay, no group. The report line still comes
from reportLine (status error), and the exit code is `result.failed || refused.length`.

Consequence: `add` of a demo inside a bad owner folder still exits 0 (same as today). Flagged as a choice below.

## Which RED tests turn green

category.test.mjs (`mapDemoFiles`):
- lists own + one level: sampleTree, expected 3 paths.
- never lists nested `sub`: `calls` excludes `others/alpha/sub`.
- no others folder: `Success` not listed; equals folderDemos.
- `Others` case: finds `Others/alpha/a.lmp`.
- stray in others: `others/stray.lmp` returned.
- player folder: `others/alpha/b.lmp`, no call to `''`.
- player folder with no .lmp: `[]`.

category-cli.test.mjs (update of strg/strg04, `others/alpha`, `others/beta`):
- one-level launches `[A100, F189, S002]` (F200 under `sub` not listed).
- same-named player demo: two F189 rows, owners `''` and `alpha`.
- `update strg/strg04/others/alpha` launches only A100; one stdout line.
- alpha refresh: the map's strg04m view rebuilt (refresh key = map key); no `others/` or `alpha/` folder under the map.
- beta (no .lmp): no output, exit 0, nothing written (no index, so refresh skipped).
- stray `others/stray.lmp`: exit 1, F189 only launched, error line with `stray.lmp`, index holds only F189.
- invalid name `some player`: exit 1, F189 only launched, error line containing `some player`.

Already passing and must stay passing: `update strg/strg04 with no others folder works as before` (`other/` singular is
not `others`).

## Risks

- Pinned processDemos AC6 tests: untouched (no change to `inspect`/`processDemos`). Mitigation: the refusal is CLI-only.
- User's own outcomes and exit codes: `mapDemoFiles` for a folder with no `others` returns the same list as
  `folderDemos(files(dir))` (same filter, same readdir order). A map with `others/` now reads player demos, which is the
  feature. `add` path is untouched.
- `update <map>/others/<player>` with no index and no files: writes nothing (refresh skipped, no outcomes). Verified by
  the beta test.
- Existing path-error tests (BL12 AC20: `strg04`, missing folder, etc.): the new `at`-checks only fire when an `others`
  segment is present, so they are unaffected.
- Case: `Others` (any case) is matched by `toLowerCase()`. The player folder's `rel` keeps the case the user typed; on
  Windows the lookup is case-insensitive, so `join` works. The owner (`splitOwner`) is lower-cased as before.
- A player folder with a bad name and no .lmp files is silently not reported (nothing to refuse). Acceptable: no demo.
- Refresh with `update <map>/others/<player>` when the map has an index: rebuilds the map's views (intended, tested).

## Callers

- `scripts/category.mjs` only (update branch). `folderDemos` is still used by `category.test.mjs` and by
  `mapDemoFiles`. `files()` is removed from the CLI (no other caller in the file; grep before deleting).
- `processDemos` callers (`add`, `update`) keep their behaviour.

## Docs (same commit, implementer)

- `CHANGELOG.md` under `[Unreleased]`: "update reads one level of others/ (BL19 AC9)".
- `scripts/CLAUDE.md` category.mjs section: the line "`update strg/strg04` = the .lmp files directly in that folder"
  becomes the map's own files plus each player's direct .lmp files under others/ (one level); `update <map>/others/<player>`
  reads that player; stray .lmp in others/ or a bad player folder name is an error (exit 1).
- `scripts/category.mjs` header comment (lines 3-7).

## Order

1. Add `mapDemoFiles` to `scripts/lib/category.mjs` and export it. Run
   `node --test test/unit/category.test.mjs`: the 7 `mapDemoFiles` tests pass; the rest of the file is unchanged.
2. Replace the update branch and the imports in `scripts/category.mjs` (`entriesOf`, `refused`, the exit code, the
   outcome list). Remove `files()` after grepping for other uses. Run
   `node --test test/unit/category-cli.test.mjs`: the 7 AC9 tests pass; the AC20 path-error tests still pass.
3. Run `node --test test/unit/category-run.test.mjs` (unchanged, must stay green: AC6 `failed: false` pin).
4. Run `npm test`.
5. Docs: CHANGELOG, scripts/CLAUDE.md, CLI header comment.

## Choices for the user

- Exit code: the refusals are CLI-side outcomes with failed true (chosen, because processDemos' AC6 tests pin
  failed false). `add` of a demo inside a bad owner folder still exits 0. Changing that would mean changing a pinned AC6
  test; say if you want it.
- Bad player folder given directly (`update <map>/others/some player`) is a usage-style error (exit 1 with the owner
  folder message) rather than an empty run. Say if you want it to read as an error line instead.
