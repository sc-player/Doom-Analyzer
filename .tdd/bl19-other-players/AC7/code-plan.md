# AC7 code plan: a retrace or an intent change touches only the owner's own folders

Scope: `scripts/lib/category.mjs` (`applyIntent`) and `scripts/lib/category-run.mjs` (`processDemos` step 6 attempt
rows, `writeMap` attempts round trip). Approved: (1) the attempts row collision is fixed now, keyed by `identityOf`;
(2) an owner-qualified intent line warns and is skipped for user rows (AC11 applies it later). Out of scope: the
`attempts-<owner>.csv` split (AC8), applying owner-qualified lines (AC11).

## Findings from reading the code

- `removeStaleRuns`, `syncRunIntents`, `writeRun`, `attTrace`/`attDetail` (owner-named), `fresh` and `byKey` in
  `processDemos` step 6 already key by `identityOf` or the owner. No change there. Retrace folder removal is already
  owner-scoped; AC7 R1-R3 are guards.
- `applyIntent` already leaves player rows alone for a plain line (`overridden = user(r) && override.has(k)`, so a
  player row gets `intendedCode(file)`). The implementer's note is right, and the plain-line case (R5, P3) stays green
  without change. The only failure is an owner-qualified line: `demoKey('someplayer/strg04m-00189')` is
  `strg04m-00189.lmp` (basename), so the line matches the user's key and sets the user's row (P1, R6).
- `writeMap` keys `attempts.csv` by `demoKey(file)` (name only). A player's same-named demo deletes the user's row
  (`byFile.delete`) and the user's trace is then orphaned in place (R4).
- `attempts.csv` has no `owner` column (`ATTEMPT_COLUMNS`), and `attemptRow` drops the owner. So a player's attempt row
  written to `attempts.csv` reads back as a user row (owner `''`), and identity keying cannot keep it apart. This is why
  the player's unfinished demos must stop going into the user's `attempts.csv` in this AC (see Changes 2 and Choice 1).

## Changes

### 1. `scripts/lib/category.mjs`: `applyIntent` (line ~282)

In the loop over `intentRows`, after `file` and `code` are read and before the key lookup, add:

```js
// an owner-qualified line ('someplayer/strg04m-00189') names a player's demo: not applied yet (BL19 AC11)
if (file.includes('/')) { warnings.push(`owner-qualified intent line not applied yet: ${file}`); continue; }
```

Nothing else in `applyIntent` changes. `user(r)` already keeps plain lines off player rows. The warning goes through
`processDemos` as `${g.dir}/intent.csv: owner-qualified intent line not applied yet: someplayer/strg04m-00189`.

Signature, `demoKey`, `identityOf`, `intendedCode` unchanged.

### 2. `scripts/lib/category-run.mjs`: `processDemos` step 6, unfinished loop (line ~368)

Gate the attempts.csv row to the user's demos:

```js
for (const job of g.unfinished) {
  const { row, summary, base, item } = job;
  // attempts.csv is the user's (no owner column): a player's attempt keeps its trace under its owner's name only,
  // until BL19 AC8 writes attempts-<owner>.csv
  if (isUserRun(row)) g.attempts.push(attemptRow(row, summary));
  ...
```

Everything after it (`attempt`, `job.keepTrace`, outcomes) unchanged, so the player's `status: 'attempt'` outcome stays.

### 3. `scripts/lib/category-run.mjs`: `writeMap` attempts block (lines ~224-232)

Replace the `demoKey` keys with `identityOf`:

```js
// g.attempts holds the user's attempts only (see processDemos); a retraced or replayed demo of any owner drops its own
// row (identity), never a row of another owner with the same file name
const byFile = new Map(readCsvFile(attPath).map(r => [identityOf(r), r]));
for (const r of g.newRows) byFile.delete(identityOf(r));
for (const r of g.attempts) byFile.set(identityOf(r), r);
const rows = new Map(g.merged.map(r => [identityOf(r), r]));
const keyed = [...byFile.values()].map(r => {
  const m = rows.get(identityOf(r));
  return { r: m ? { ...r, intended: m.intended } : r, recorded: m?.recorded ?? '', file: r.file };
});
```

`identityOf` of a row read from `attempts.csv` or an `attemptRow` is `'/' + demoKey(file)` (owner `''`), so for the
user's rows the keys are the same partition as before. `identityOf` and `isUserRun` are already imported in this file
(line 16). `demoKey` is still used elsewhere in the file (`newPb`, `pbs`), so the import stays.

Not changed: `newPb` and `pbs` keep `demoKey`. `pickPb` only names user runs (comment at line ~386), so no player row can
take a user's PB there. Left as is.

## Which RED tests turn green

- `test/unit/category.test.mjs` P1 (`regression: an owner-qualified intent line does not change the user's row ...`):
  green by Change 1 (user intended stays `'m'`).
- `test/unit/category-run.test.mjs` R6 (`regression: an owner-qualified intent line for a player's file changes neither
  the user's intended nor run.json`): green by Change 1. R6 asserts no warnings, so the new warning does not affect it.
- `test/unit/category-run.test.mjs` R4 (`regression: a retrace of a player's demo removes the user's attempts row and
  trace of the same file name`): green by Changes 2 and 3. The byte-equal check on `attempts.csv` relies on the
  read-then-write round trip being byte-identical (the file was just written by the same `toCsv`); if not, R4 is the
  failing check, and that is a finding to report, not something to paper over.

Guards that must stay green: R1, R2, R3, R5 (category-run) and P2, P3 (category). R5 asserts `warnings` `[]` for a
plain line: unchanged, no warning.

## Risks (pinned tests and real data)

1. A player's unfinished demo no longer adds a row to the user's `attempts.csv` (behaviour change, AC8 restores it in
   its own file). No test pins a player's attempt row in `attempts.csv`: the AC5 test
   (`keeps a player's attempt trace under the owner's name`) checks trace files only. The player's `status: 'attempt'`
   outcome and its trace are unchanged.
2. Player attempt rows already written to `attempts.csv` by the old code would read back as user rows. Real data check:
   no owner-named attempt traces (`<owner>_*.csv.gz`) were found under `data/runs/strg/strg04/map/attempts/` (the
   implementer re-checks before GREEN; the check is that folder, since every player attempt wrote one).
3. User-only behaviour: identity keys for owner `''` equal the old `demoKey` partition, so user-only `attempts.csv`
   output (and the integration fixtures) is byte-identical. Pinned user tests: `processDemos retrace (BL1 AC5)`,
   `retrace regressions (BL1 review)`, `applyIntent (BL12 AC16)`, the attempts ordering tests (line ~1076).
4. An intent line with a `/` used to match by base name (`sub/x.lmp` matched `x.lmp`). Now it warns and is skipped.
   No test pins that (grep of the tests for `/` in intent file names: only the AC7 P1 and R6 lines). Real data check:
   grep `intent.csv` files under `data/runs` for `/` in the `file` column before GREEN; a hit is a finding.
5. The new warning text appears in CLI output for an owner-qualified line. Intended (approved).

## Callers

- `applyIntent`: only `processDemos` (`category-run.mjs` line ~359) and the unit tests. Signature unchanged.
- `writeMap`: only `processDemos` (step 6). Unchanged signature.
- `g.attempts`: written in `processDemos` step 6, read in `writeMap`. Now user-only by construction.
- `attemptRow`: `processDemos` only; unchanged.

## Order

1. Edit `applyIntent` (Change 1). Run `node --test test/unit/category.test.mjs`: expect P1, P2, P3 to pass; the file
   otherwise unchanged.
2. Edit the unfinished loop gate (Change 2) and `writeMap` keys (Change 3). Run `node --test test/unit/category-run.test.mjs`:
   expect R4 and R6 to pass; R1, R2, R3, R5 still pass.
3. Run the real-data checks (Risks 2 and 4): the `attempts/` owner-prefix grep and the `intent.csv` `/` grep under
   `data/runs`. Report hits, do not change data.
4. `npm test`, then `npm run test:integration`. Expect no change in integration outputs (user-only data).
5. Only then CHANGELOG (under `[Unreleased]`, with the BL19 AC7 reference) at the end of BL19, per the workflow.

## Choices for the user

1. Player unfinished demos get no `attempts.csv` row until AC8 (Change 2, the plan's default). Alternative: keep writing
   them to `attempts.csv`, keyed by identity in memory, which still loses the owner on the next read and so keeps the
   collision until AC8. The plan does the first.
2. The owner-qualified intent warning text (`owner-qualified intent line not applied yet: ...`). Alternative: skip
   silently until AC11, which hides a line the user typed. The plan warns.
