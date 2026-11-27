# AC7 code plan (fast mode)

Spec: the RED tests in `test/unit/demo-cli.test.mjs` (T3, T7, T8 x2, T13). Only `scripts/demo.mjs` and `CHANGELOG.md` change.

## Changes

### scripts/demo.mjs
1. **Header comment (line 4):** drop `[--min-tics N]` from the `triage` usage line. Lines 5 and 10-11 (playback) stay as they are.
2. **T13, unknown option:** wrap the top-level `parseArgs` call:
   ```js
   let opt, positionals;
   try {
     ({ values: opt, positionals } = parseArgs({ ...same config... }));
   } catch (e) {
     console.error(e.message.split('\n')[0]);   // Node: "Unknown option '--bogus'. To specify ..." (one line)
     process.exit(2);
   }
   ```
   Any parseArgs error (unknown option, or a string option given no value) gets this path. That is fine, because both are usage errors. `process.exit(2)` is safe here because nothing has been written yet.
3. **T3, header-only CSV:** in `writeCsv`, change `if (!opt.csv || !rows.length) return;` to `if (!opt.csv) return;`. `toCsv([], cols)` already returns `header + '\n'`. The `wrote N rows to ...` stderr line stays and prints `wrote 0 rows`.
4. **T7/T8, validation:** at the top of the `playback` branch, after the positionals usage check and **before** `demoPaths`/triage/replay:
   ```js
   const minTics = opt['min-tics'];
   if (minTics !== undefined && !/^\d+$/.test(minTics))
     throw new Error(`--min-tics must be a non-negative integer, got '${minTics}'`);
   if (!/^\d+$/.test(opt.jobs) || Number(opt.jobs) < 1)
     throw new Error(`--jobs must be a positive integer, got '${opt.jobs}'`);
   ```
   The existing `main().catch` already prints `e.message` and sets exit 1. Then change the filter guard from `if (opt['min-tics'])` to `if (minTics !== undefined)` with `Number(minTics)`. `--min-tics 0` is valid and filters nothing. Keep `const jobs = Number(opt.jobs)`.
   The `jobs` default (`String(Math.max(1, cpus-1))`) always passes.

### CHANGELOG.md
Add a `### Fixed` section under `[Unreleased]` (after `### Added`, or merge into it if one already exists):
- `demo.mjs`: `--csv` now always writes the file, header only when no demos match (an old file is replaced). `playback` rejects a `--min-tics` that is not a non-negative integer, and a `--jobs` that is not a positive integer (`0` included), with exit 1 before any replay. An unknown option prints a one-line message and exits 2 instead of a stack trace. The header comment no longer advertises `--min-tics` for triage (B-01 AC7).

## Minimal / deferred
- Triage still ignores `--min-tics`, and it is not validated there either. Only the comment is fixed.
- There is no validation for the `trace` options beyond what exists today.

## Risks
- **Playback tests with valid `--jobs 1` / `--min-tics 100`:** these still pass, because the regex accepts them.
- **The unknown-subcommand test (`frobnicate`, no args):** this does not reach the catch, so usage still prints with exit 2. An unknown subcommand **plus** an unknown option now gets the option message with exit 2. That is still exit 2, and no test covers it.
- **Triage/playback with 0 rows and no `--csv`:** nothing changes, because the early return on `!opt.csv` remains.

## Order
1. Header comment and writeCsv (T3). Run `npm test`.
2. Validation (T7, T8). Run `npm test`.
3. parseArgs try/catch (T13). Run `npm test`. Expect 176/176.
4. Add the CHANGELOG entry.
