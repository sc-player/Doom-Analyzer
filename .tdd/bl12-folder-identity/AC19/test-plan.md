# BL12 batch 6 test plan (AC19-AC21): `update <path>`

Covers AC19 (`update <path>` reads the folder's direct `.lmp` files; `resolveMap`/`mapDemos`/`splitName` removed),
AC20 (path errors) and AC21 (real strg04 subset, integration). Baseline: `npm test` all green after batch 5.
Commit: AC19 together with the integration-test change (`update strg/strg04`); AC20 alone; AC21 is the integration
test itself (written now, goes green with AC19/AC20).

## Interfaces assumed (contract for the code planner)
- `scripts/lib/category.mjs` no longer exports `resolveMap` or `mapDemos` (`splitName` is private; it goes too).
- New pure export `folderDemos(names)`: the names ending in `.lmp` (case-insensitive), as written. Other names
  (`notes.txt`, `x.lmp.bak`) are dropped. Order is not asserted.
- CLI `node scripts/category.mjs update <path> [--jobs N]`:
  - `<path>` is relative to the demo dir (not the cwd). `\` is accepted as a separator, a trailing `/` or `\` is
    accepted.
  - The demo list = `folderDemos` of the regular files directly in `<demoDir>/<path>` (no subfolders), passed to
    `processDemos(paths, { maps: [folderKey(path)], ... })`, so an already indexed map is refreshed (AC18).
  - Usage text names `update <path>`; exactly one path is required (else usage, exit 1).
  - Errors (exit 1, stdout empty, nothing under data/ written, no replay), stderr contains the argument as given:
    - no folder at `<demoDir>/<path>`: `no demo folder <path> under <demoDir> (update takes a path such as
      strg/strg04)` (asserted exactly for `strg04`; `<demoDir>` as configured, i.e. `DRA_DEMO_DIR`);
    - `../x` (escapes the demo dir; a real `x/` folder with a demo exists next to the demo dir);
    - an absolute path (even to the real `strg/strg04` folder in the demo dir);
    - a path to a file (`strg/strg04/strg04m-00189.lmp`).

## Cases

### test/unit/category.test.mjs
- Remove the `resolveMap (BL11 AC12)` and `mapDemos (BL11 AC16)` describes, the `defaultCategory accepts a resolveMap
  result` test and the `regression: resolveMap must lower-case an upper-case name` test; drop them from the
  destructuring and drop the now unused `exists` stub.
- New describe `folderDemos / removed exports (BL12 AC19)`:
  1. `resolveMap and mapDemos are no longer exported` — RED: they are still functions.
  2. `folderDemos keeps .lmp names of any case, as written` — RED: `folderDemos is not a function`.

### test/unit/category-cli.test.mjs
- Remove the `mapFolderSandbox` fixture and the LISTING_* constants (the transient strg04oo / Success-as-map
  expectations), and the BL11 `update <map|category>` describe; replace with `update <path> (BL12 AC19-AC20)`.
- Usage test now expects `update <path>` — RED (stderr says `update <map|category>`).
- AC19:
  3. `update strg/strg04 processes exactly the .lmp files directly in the folder` — folder holds
     `strg04m-00189.lmp`, `STRG04O-00003.LMP`, `notes.txt`, `strg04m-00010.lmp.bak`, `Success/strg04o/strg04o-00009.lmp`,
     `other/strg04m-00011.lmp`; cwd = sandbox root (so the path cannot resolve against the cwd). Exit 0, the two
     report lines, launches = those two, index sources = those two, data has no `success/` or `other/`.
     RED: `strg/strg04` is read as a name → `cannot read a map number` exit 1.
  4. `update accepts backslashes and a trailing slash` (`strg\strg04`, `strg/strg04/`, `strg\strg04\`), fresh sandbox
     each — RED as 3.
  5. `update refreshes an indexed map without replaying (intent.csv)` — unfinished long `mydemo.lmp` (intent `?`);
     first `update strg/strg04`, then intent.csv `mydemo.lmp,m`, second update: stdout `mydemo.lmp  already indexed`,
     index/attempts intended `m`, `strg04m/` view exists, one launch total. RED as 3.
  6. `update of a folder without .lmp files prints nothing, exits 0 and writes nothing` — RED as 3.
  7. Kept and adapted: category.json left untouched by `update strg/strg04` — RED as 3.
- AC20:
  8. `update strg04 (a bare name) exits 1: no demo folder strg04 under <demo dir>` — RED: today it resolves the name
     and processes the folder (exit 0).
  9. `update strg/strg05 (missing folder) exits 1 naming it` — may already pass (resolveMap error mentions it).
  10. `update ../x exits 1 and never reads outside the demo dir` — may already pass (no map number).
  11. `update <absolute path> exits 1` — expected RED or pass depending on the old error text (lower-cased path).
  12. `update <path to a file> exits 1` — may already pass (unsupported category 'lmp').
  The regression test for a missing demo folder with a stale category.json is kept, switched to `update strg/strg05`.

### test/integration/category.test.mjs (AC21)
Sandbox: the five fixed demos in `strg/strg04/` plus a copy of `strg04m-00079.lmp` in `strg/strg04/Success/strg04m/`.
`add <00189>`, then `update strg/strg04` twice (the `update strg04m` run is dropped). Asserts: known answers (6:10.17,
`NEW PB: strg04m, strg04`, `runs/0610.17_strg04m-00189`); index.csv header has no `number`, every row `wad`=`strg`,
`map`=`MAP04`, rows ordered by `recorded` then `file`; no index source contains `Success`, no `success/` data folder;
second update: every line `already indexed`, data tree identical by sha1 + mtime; user folder, source demos and the
repo's data/ untouched.
Expected: fails until AC19 (`update strg/strg04` exits 1 with `cannot read a map number`); the add test still passes.
