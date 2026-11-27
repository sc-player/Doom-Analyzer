# AC1 + AC2 test plan: optional complevel on registry entries, IWAD-only ids as plain entries

Covers AC1 (registry entries accept an optional complevel) and AC2 (IWAD-only ids carry a complevel
through plain entries keyed by id). Both live in `scripts/lib/wads-registry.mjs`.

Baseline: `npm test` = 360 passing (wads-registry.test.mjs is part of it). This plan adds 9 tests
(one of them with 3 subtests). No existing test changes.

## Probe of current code (scratchpad, 2026-11-27)
- `wadComplevel` is not exported.
- `loadRegistry` silently accepts `complevel: "2"`, `2.5` and `-1` (the key is ignored).
- `{ doom: { files: [] } }` already loads; `identifyWad` already returns `doom`/`plutonia` (known) for an
  IWAD-only footer, `plutonia` (known) for `-file plutonia.wad`, and a files-less entry never matches a
  PWAD set (`set.size === 0` is never reached: an empty gameplay set returns the IWAD earlier).
  So AC2 needs no identity change; its tests are RED only through `wadComplevel`. Each AC2 test therefore
  asserts both the identity (guard against regressions) and the complevel lookup.

## Interfaces assumed (contract for the code planner)

```js
// scripts/lib/wads-registry.mjs
export function loadRegistry(textOrObject)   // unchanged signature
//   Entry format gains an optional key:
//     "<id>": { "files": [...], "aliases": [...]?, "complevel": <integer >= 0>? }
//   "files": [] is a valid IWAD-only entry (id = the IWAD base name identifyWad returns, e.g. "doom").
//   Absent complevel = none. A present complevel that is not an integer >= 0 (a string such as "2",
//   2.5, -1) throws an Error whose message contains the id and the word "complevel".
//   Several files-less entries may coexist (no owner conflict).

export function wadComplevel(registry, id)   // -> number | null
//   registry = result of loadRegistry. Exact id match (ids are returned as written by identifyWad).
//   Returns the entry's complevel (0 is a valid value, returned as 0), or null when the entry has
//   none, the id is not in the registry, or id is null/undefined.

identifyWad(...)                             // unchanged
```

Where the complevel is stored inside the registry object is up to the code planner (e.g. on each entry);
tests only read it through `wadComplevel`.

## Files
- Extend `test/unit/wads-registry.test.mjs`:
  - Add `import * as registryLib from '../../scripts/lib/wads-registry.mjs';` and
    `const wadComplevel = (...a) => registryLib.wadComplevel(...a);` so that before GREEN the missing export
    fails each new test with a TypeError instead of breaking module linking for the whole file (same
    namespace-import pattern as `test/unit/demo.test.mjs`). After GREEN the refactor step may switch to a
    plain named import.
  - New fixture next to `REG_OBJ`:
    ```js
    const CL_OBJ = {
      wads: {
        strg: { files: ['strg.wad'], complevel: 2 },
        sunlust: { files: ['sunlust.wad'] },
        doom: { files: [], complevel: 3 },
        doom2: { files: [], complevel: 2 },
        plutonia: { files: ['plutonia.wad'], complevel: 4 },
      },
      cosmetic: ['Evit2_demo.wad'],
    };
    const CL_REG = loadRegistry(JSON.stringify(CL_OBJ));
    ```
    Note: `CL_REG` is built at module top level, after GREEN only. Before GREEN `loadRegistry` ignores
    complevel, so building it does not throw; it must stay valid under the new rules too (it is).
  - New `describe('wadComplevel', ...)` (AC1) and `describe('IWAD-only registry entries', ...)` (AC2),
    placed after `describe('identifyWad')`, before `describe('committed data/wads.json')`.
  - Reuse existing `noInspect`, `stubInspect`, `wad` helpers. No new helper files.

## Cases

### AC1: `describe('wadComplevel')`

| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| 1 | `wadComplevel returns the complevel of an entry that has one` | `CL_REG` (loaded from JSON text) | `wadComplevel(CL_REG, 'strg')` | `=== 2` |
| 2 | `wadComplevel is null for an entry without a complevel` | `CL_REG`, and the existing `REG` (no complevels anywhere) | `wadComplevel(CL_REG, 'sunlust')`, `wadComplevel(REG, 'lor')`, `wadComplevel(REG, 'sodfinal')` | each `strictEqual null` (existing registries load unchanged and yield no complevel) |
| 3 | `wadComplevel is null for an unknown or missing id` | `CL_REG` | `wadComplevel(CL_REG, 'haste')`, `wadComplevel(CL_REG, null)`, `wadComplevel(CL_REG, 'STRG')` | each `strictEqual null` (exact id match, like identifyWad's "ids as written") |
| 4 | `wadComplevel returns complevel 0 as 0, not null` | `loadRegistry({ wads: { old: { files: ['old.wad'], complevel: 0 } } })` (object input) | `wadComplevel(reg, 'old')` | `strictEqual 0` |
| 5 | `loadRegistry rejects a complevel that is not a non-negative integer, naming the id` | subtests for `'2'` (string), `2.5`, `-1`; registry `{ wads: { myid: { files: ['x.wad'], complevel: <bad> } } }` as JSON text | `loadRegistry(JSON.stringify(reg))` | `assert.throws(..., (e) => /myid/.test(e.message) && /complevel/i.test(e.message))`. The id `myid` differs from the file name so the match proves the id is named. |

### AC2: `describe('IWAD-only registry entries')`

| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| 6 | `an IWAD-only demo gets the complevel of the plain entry keyed by its IWAD` | `CL_REG` | `identifyWad({ iwad: 'C:\\iwads\\DOOM.WAD', pwads: [] }, CL_REG, { inspect: noInspect })` | `deepEqual { id: 'doom', known: true, cosmetic: [], unknownFiles: [] }`; `wadComplevel(CL_REG, r.id) === 3` |
| 7 | `the plutonia entry serves both -iwad and -file use` | `CL_REG` | (a) `identifyWad({ iwad: 'plutonia.wad', pwads: [] }, ...)` (b) `identifyWad({ iwad: 'doom2.wad', pwads: ['PLUTONIA.WAD'] }, ...)`, both `noInspect` | both `id === 'plutonia'`, `known === true`, `unknownFiles` `[]`; `wadComplevel(CL_REG, id) === 4` for both |
| 8 | `an entry without files never matches a PWAD set` | `CL_REG`; `inspect = stubInspect({ doom: wad(['E1M1']), x: wad(['E1M1']) })` | (a) `identifyWad({ iwad: 'doom.wad', pwads: ['x.wad'] }, CL_REG, { inspect })` (b) `identifyWad({ iwad: 'doom.wad', pwads: ['doom.wad'] }, CL_REG, { inspect })` | (a) `id === 'x'`, `known === false`, `wadComplevel(CL_REG, 'x') === null`; (b) `id === 'doom'`, `known === false` (a PWAD named doom.wad is not owned by the files-less `doom` entry); plus `wadComplevel(CL_REG, 'doom') === 3` to show the entry exists |
| 9 | `files-less entries load side by side and keep their own complevels` | `CL_REG` (has `doom` and `doom2`, both `files: []`) | `identifyWad({ iwad: 'DOOM2.WAD', pwads: ['Evit2_demo.wad'] }, CL_REG, { inspect: noInspect })` (every PWAD cosmetic falls back to the IWAD) | `deepEqual { id: 'doom2', known: true, cosmetic: ['Evit2_demo.wad'], unknownFiles: [] }`; `wadComplevel(CL_REG, 'doom2') === 2`, `wadComplevel(CL_REG, 'doom') === 3` |

Out of this plan (other ACs): the committed `data/wads.json` values (AC3), triage `wadFlag`/summary (AC4, AC5).

## Expected RED

| # | Expected failure before the code exists |
|---|---|
| 1–4 | `TypeError: registryLib.wadComplevel is not a function` |
| 5 | each subtest: `AssertionError: Missing expected exception.` (loadRegistry ignores complevel today) |
| 6, 7, 9 | identity assertions pass, then `TypeError: registryLib.wadComplevel is not a function` |
| 8 | identity assertions for (a) and (b) pass, then `TypeError: registryLib.wadComplevel is not a function` |

All 360 existing tests keep passing during RED (the namespace import does not break module linking, and
`CL_REG` loads under the current code). Test 4 must use `strictEqual 0`, so an implementation using
`|| null` fails it.

## Decisions / ambiguities
- `complevel: null` in JSON is not covered by the AC; the plan neither requires accepting nor rejecting it.
  (Suggestion for the code planner: treat only an absent key as none and reject null like any other
  non-integer, but no test pins it.)
- No upper bound on complevel (the AC sets none; dsda-doom's highest is 21). Not tested.
- `wadComplevel` lookup is exact-case on the id (test 3, `'STRG'` → null), matching "ids are returned as
  written" in CLAUDE.md. identifyWad lower-cases IWAD/PWAD base names, so registry ids for IWAD-only
  entries must be lower case (`doom`, `doom2`); AC3 owns that data.
- Errors are thrown at load time by `loadRegistry` (and therefore by `readRegistryFile`, which prefixes
  the path); `wadComplevel` itself never throws.
