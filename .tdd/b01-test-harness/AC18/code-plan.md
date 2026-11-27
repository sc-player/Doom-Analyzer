# AC18 code plan: WAD identity via registry

RED today (`npm test`): `wads-registry.test.mjs` fails to import (no module); 2 parseDemo `pwads`
cases; 5 triage cases (the 3 new ones, plus the header assertion in "triage prints the demo..." and
"regression: triage with no matching demos..." because `TRIAGE_HEADER` now has `wadFlag`).
Already in place (data step, uncommitted): `data/wads.json` seed and `!data/wads.json` in
`.gitignore` (`git check-ignore -q data/wads.json` exits 1). The seed already satisfies case 30
(mscp aliases, sunder_old alias, Evit2_demo cosmetic). No change to either is needed.

## Changes

### 1. New `scripts/lib/wads-registry.mjs` (pure: no fs, no config imports)

```js
// WAD identity from a demo's footer -file list, via the registry in data/wads.json (pure).
const MAP_MARKER = /^(MAP\d\d|E\dM\d)$/;
export const GAMEPLAY_LUMPS = new Set([
  'DEHACKED', 'MAPINFO', 'UMAPINFO', 'ZMAPINFO', 'EMAPINFO', 'DMAPINFO', 'DECORATE', 'ZSCRIPT',
  'OPTIONS', 'COMPLVL', 'GAMECONF',
  'THINGS', 'LINEDEFS', 'SIDEDEFS', 'VERTEXES', 'SECTORS', 'SEGS', 'SSECTORS', 'NODES', 'TEXTMAP', 'BEHAVIOR',
]);
```
- DSDHACKED is dropped (9 chars; a lump name cannot hold it). Add a one-line comment saying so.
- `isGameplayWad(wad)`: `wad.lumps.some(l => { const n = l.name.toUpperCase(); return GAMEPLAY_LUMPS.has(n) || MAP_MARKER.test(n); })`.
  (parseWad already upper-cases names; `.toUpperCase()` keeps the contract "compared
  case-insensitively" independent of that.) MAPTITLE / CWILV00 / INTERPIC fail the anchored regex.
- Private `const base = f => String(f).split(/[\\/]/).pop().replace(/\.[^.]*$/, '').toLowerCase();`
  (same rule as `wadBase` in `scripts/lib/demo.mjs`; dedup is a refactor-step candidate, not now).
- `loadRegistry(input)`:
  - `typeof input === 'string'` -> `JSON.parse` inside try/catch, rethrow as
    `new Error(\`wads registry: invalid JSON (${e.message})\`)`; otherwise use the object as is.
  - `owner = new Map()` (base -> id). For each `[id, e]` of `Object.entries(raw?.wads ?? {})`:
    for each name in `e.files ?? []` and `e.aliases ?? []`: `b = base(name)`; if `owner.has(b)` and
    `owner.get(b) !== id` throw `wads registry: ${name} is listed in both '${owner.get(b)}' and '${id}'`;
    `owner.set(b, id)`. Keep `{ id, files: new Set(files.map(base)), aliases: new Set(aliases.map(base)) }`.
    The id is kept verbatim (decision 2: `AAliens` stays `AAliens`).
  - `cosmetic = new Set()`; for each `c` of `raw?.cosmetic ?? []`: if `owner.has(base(c))` throw
    `wads registry: ${c} is both cosmetic and in '${owner.get(base(c))}'`; add `base(c)`.
  - Return `{ entries, owner, cosmetic }` (opaque to callers). `loadRegistry({})` = empty registry.
- `identifyWad({ iwad, pwads = [] }, registry, { inspect } = {})`:
  ```js
  const cosmetic = [], unknownFiles = [], gameplay = [];   // gameplay = base names, footer order
  for (const f of pwads) {
    const b = base(f);
    if (registry.cosmetic.has(b)) cosmetic.push(f);                 // rule 1, not inspected
    else if (registry.owner.has(b)) gameplay.push(b);               // rule 2, not inspected
    else {
      const w = inspect ? inspect(f) : null;                        // rule 3
      if (!w) { unknownFiles.push(f); gameplay.push(b); }
      else if (isGameplayWad(w)) gameplay.push(b);
      else cosmetic.push(f);
    }
  }
  const out = (id, known) => ({ id, known, cosmetic, unknownFiles });
  if (!gameplay.length) return iwad ? out(base(iwad), true) : out(null, false);   // rule 4
  const set = new Set(gameplay);
  for (const e of registry.entries) {                                               // rule 5
    if (set.size === e.files.size && [...set].every(b => e.files.has(b))) return out(e.id, true);
    if (set.size === 1 && e.aliases.has(gameplay[0])) return out(e.id, true);
  }
  return out(gameplay[0], false);                                                   // rule 6
  ```
  Returned object has exactly the four keys (cases 11, 17, 18, 30 use deepEqual).

### 2. `scripts/lib/demo.mjs` `parseDemo`
- Add `pwads: []` to the initial `r` object (next to `wad: null`), so the unsupported-version early
  return (`{ ...r, error }`) and the no-footer path both give `[]`.
- In the `if (r.cmdline)` block, after `parseCmdline`: `r.pwads = files;` (`files` is a fresh array,
  as written, in order). `wad` logic unchanged (case 27 still asserts `wad === 'sunlust'`).

### 3. `scripts/demo.mjs` triage
- Imports: `parseCmdline` from `./lib/demo.mjs`; `resolveWad` from `./lib/dsda.mjs` (already
  exported; case-insensitive leaf lookup over a dir list, same as playback); `readWad` from
  `./lib/wad/wad.mjs`; `loadRegistry, identifyWad` from `./lib/wads-registry.mjs`.
- `TRIAGE_COLS`: insert `'wadFlag'` right after `'wad'`.
- New thin I/O helpers:
  ```js
  // WAD registry: <dataDir>/wads.json; a missing file is an empty registry.
  function loadWadsRegistry() {
    const p = join(getConfig().dataDir, 'wads.json');
    if (!existsSync(p)) return loadRegistry({});
    try { return loadRegistry(readFileSync(p, 'utf8')); }
    catch (e) { throw new Error(`${p}: ${e.message}`); }
  }
  // inspect for identifyWad: the footer name's leaf, looked up in wadDirs(); null if absent or unreadable.
  function wadInspector(dirs) {
    const cache = new Map();
    return f => {
      const leaf = f.split(/[\\/]/).pop();
      const key = leaf.toLowerCase();
      if (!cache.has(key)) {
        let w = null;
        try { w = readWad(resolveWad(leaf, dirs)); } catch { /* not found or not a WAD */ }
        cache.set(key, w);
      }
      return cache.get(key);
    };
  }
  const wadFlag = w => (w.known && !w.unknownFiles.length) ? ''
    : 'unknown' + (w.unknownFiles.length ? `; not inspected: ${w.unknownFiles.join(' ')}` : '');
  ```
  Passing the leaf (not the footer path) to `resolveWad` means an absolute path in a footer is never
  read directly: only the configured folders are searched (contract).
- `triageOne(path, ctx)`: unchanged when `ctx` is absent (playback `--min-tics` only needs tics and
  must not read WADs). With `ctx = { registry, inspect }`:
  ```js
  const d = parseDemo(readFileSync(path));
  const w = identifyWad({ iwad: parseCmdline(d.cmdline).iwad, pwads: d.pwads }, ctx.registry, { inspect: ctx.inspect });
  // row: ...d, wad: w.id, wadFlag: wadFlag(w)
  ```
  (Spread `d` first, then override `wad`, then add `wadFlag`, keep `category` and `path` as today.)
- In `main()` triage branch: `const ctx = { registry: loadWadsRegistry(), inspect: wadInspector(wadDirs()) };`
  `demoPaths(positionals).map(p => triageOne(p, ctx))`. An invalid `wads.json` makes triage fail
  with `<path>: wads registry: ...` and exit 1 via the existing `main().catch`.

How the tests feed it: the sandbox sets `DRA_DATA_DIR` = `<root>/data` (where `spec.data` writes
`wads.json`) and `DRA_WAD_DIR` = `<root>/wads`; `cli()` passes `sb.env` to the child, so
`getConfig().dataDir` / `wadDirs()` see them. Case 33: STRG.wad is registered (never inspected),
hud.wad is read from the sandbox wads dir, PLAYPAL only -> cosmetic -> wad 'strg', flag ''.
Case 34: no wads.json -> empty registry; mystery.wad not found -> unknownFiles ->
`unknown; not inspected: mystery.wad`. Case 32: `sod.wad` alias -> 'sodfinal', flag ''.
Existing test: `STRG.wad` with no registry and no file -> wad 'strg' (rule 6 fallback, flagged).

### 4. `CHANGELOG.md`, under `[Unreleased]` / `### Added` (top of the list)
```
- WAD identity via a registry (B-01 AC18): new `scripts/lib/wads-registry.mjs` (`GAMEPLAY_LUMPS`,
  `isGameplayWad`, `loadRegistry`, `identifyWad`) and a tracked seed `data/wads.json` mapping
  footer `-file` sets to ids (multi-file sets such as `lor` and `btsx_e1`, aliases for renamed files
  `sod.wad` -> `sodfinal`, `mscp.wad` -> `mscp`, `sunder_old.wad` -> `sunder`, and cosmetic PWADs
  such as `Evit2_demo.wad`). Unlisted PWADs are inspected: one without gameplay lumps (maps,
  DEHACKED, MAPINFO variants, ...) is ignored as cosmetic. `parseDemo` returns `pwads` (every
  `-file` entry as written). `demo.mjs triage`: `wad` is now the registry id (fallback: first
  gameplay PWAD, else the IWAD) and a new `wadFlag` column after it is `unknown` for an
  unregistered set, naming any PWAD it could not find or read in the wads folders.
```

### 5. `CLAUDE.md`
- Layout, `data/` bullet: add a sub-line
  `- data/wads.json — tracked WAD registry: id -> footer -file set (+ aliases for renamed files),
  plus cosmetic PWADs. Add an entry when a new WAD shows up flagged in triage's wadFlag column.
  Ids are returned as written; file names match case-insensitively without extension.`
- Testing, unit-test bullet: add "except the tracked `data/wads.json`" to "They never read ... `data/`".
- Testing, the "Skip demos whose footer names a renamed WAD ... instead of aliasing (backlog B-05)"
  bullet now contradicts the user's decision (aliases in the registry). Planner recommendation:
  reword to "Renamed WADs (`sod.wad`, `MSCP.wad`, `mscp.wad`) are identified through registry
  aliases for triage; playback of those demos still needs the file under its footer name (B-05)."
  The implementer should confirm wording with the user, since it changes a stated rule.

## Minimal / deferred
- No `wadFlag` in playback, no sha1-based identity, no registry editing tool, no `wadBase` dedup
  between `demo.mjs` and `wads-registry.mjs` (refactor step), no change to `resolveWad`.
- `docs/backlog.html` untouched (B-05 resolution, if any, is the user's call).
- Rows with no footer (wad null) get `wadFlag = 'unknown'` per the contract (id null -> known false).
  That is 35k lor demos with no footer; acceptable and honest, but mention it to the user.

## Risks
- Header change breaks two existing triage assertions: intended, already updated in the tests.
- `wadDirs()` iterates `dataDir` entries; `data/wads.json` is a file, so `join(dataDir,'wads.json','wads')`
  just fails `existsSync`. No change needed.
- Sandboxes from `sbWith` contain empty `Map.wad` / `DOOM2.WAD` files; `readWad` throws on them,
  caught -> null -> flagged, never a crash.
- Real use: `readWad` reads and sha1-hashes the whole file; memoized per leaf name, so each
  unlisted WAD is read once per triage run. Registered files are never read.
- playback `--min-tics` keeps calling `triageOne(p)` without ctx: no registry or WAD I/O added there.
- `parseDemo` gains a key only; existing deepEqual-on-parseDemo tests: none found (identity tests use
  field access), so no break.

## Order
1. Create `scripts/lib/wads-registry.mjs`. Run `node --test test/unit/wads-registry.test.mjs`
   (all green, including 29-31 against the existing seed).
2. `parseDemo` `pwads`. Run `node --test test/unit/demo.test.mjs`.
3. `scripts/demo.mjs` triage changes. Run `node --test test/unit/demo-cli.test.mjs`.
4. `npm test` (expect 211 + new tests, 0 failures).
5. CHANGELOG.md and CLAUDE.md edits.

## Tests that look wrong
None. Note: case 9's `/x/i` regex is weak (any message containing an "x", e.g. "exists", passes);
the planned message names the file so it is meaningful anyway.
