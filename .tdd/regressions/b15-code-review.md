# R4: B-15 code review fixes (user-approved subset, 2026-11-27)

User decisions: 1 → backlog B-20 (locking for concurrent runs); 2 fix now; 3 "work all on the lowercase of any names";
4 → backlog (run.json backup); 5 leave; 6 fix; 7 leave (other setups); 8 → backlog (warn to close files); 9 fix; 10 fix.

## Test plan (RED first)
1. **Incomplete demos are never indexed** (`test/unit/category-run.test.mjs`): a demo with a valid header but no end marker,
   last modified long ago (older than the 60 s grace), is reported with status `incomplete`, `failed: false`, and gets no
   index row, run folder or attempts row; once the file is completed it is processed normally (one index row).
   This replaces the AC17 expectation "old truncated file indexed with an error". An unsupported-version demo (v255) is
   still indexed with its error via the file-name fallback (unchanged).
   `reportLine({ file, status: 'incomplete' })` → `<file>  incomplete (no end marker yet; picked up on a later run)`.
2. **Names are lower case** (`category.test.mjs`, `category-run.test.mjs`):
   - `defaultCategory('STRG04M', { folderExists })` gives name `strg04m`, wad `strg`, mapFolder `strg04`, pattern
     `strg04m-*.lmp`, source `strg/strg04` (folderExists called with lower-case paths).
   - `demoTarget` returns lower-case `wad`, `mapFolder`, `name`, `dir` even when the registry id has capitals
     (registry entry id `STRG`).
   - routine: `STRG04M-00750.lmp` (unplaceable, falls back to its file name) and `strg04m-00751.lmp` (placed from its
     footer) in one list land in one group: one `index.csv` with both rows.
   - `prepare-map` files data under the lower-cased registry id (unit test in `prepare-map.test.mjs` with a registry id
     `MySet` → `data/myset/`).
3. **No category for unfinished replays** (`category.test.mjs`): `withReplay(row, { finished: false, category: 'Pacifist', ... })`
   leaves `category` ''; finished replays keep it.
4. **update with a missing source folder** (`category-cli.test.mjs`): a category.json whose source folder does not exist
   → exit 1, stderr names the folder, nothing replayed, nothing written besides what existed.
5. **Paths starting with '..'** (`category-run.test.mjs`): a demo directly in the demo dir named `..strg04m-00001.lmp`…
   use `strg/strg04/..strg04m-00760.lmp`-style name is awkward on Windows; test the pure helper instead: export
   `sourceOf(abs, demoDir)` from category-run.mjs (or category.mjs) and check `sourceOf(join(demoDir,'..x.lmp'), demoDir)`
   is `..x.lmp` (relative) while `sourceOf(join(demoDir,'..','x.lmp'), demoDir)` is absolute.
