# AC3: Code plan

RED confirmed: `node --test test/unit/demo.test.mjs` shows 61 tests, 57 pass, 4 fail. The 4 failures
are exactly the ones the test plan expects (gaps 1-3). The test file and `test/helpers/build-demo.mjs`
stay as they are.

## Changes

### `scripts/lib/demo.mjs`

#### `parseFooter(buf, start)`: signature and return shape unchanged
Rewrite the bounds checks so that no offset can leave `[start, buf.length)`:

```js
// dsda-doom appends a small PWAD after the end marker with PORTNAME / CMDLINE / FEATURES lumps.
// Corrupt offsets are tolerated: entries or lumps outside [start, buf.length) are ignored.
export function parseFooter(buf, start) {
  const info = { port: '', cmdline: '', features: '' };
  if (!(start >= 0) || start + 12 > buf.length || buf.toString('latin1', start, start + 4) !== 'PWAD') return info;
  const num = buf.readInt32LE(start + 4);
  const dir = buf.readInt32LE(start + 8);
  if (dir < 0) return info;
  for (let i = 0; i < num; i++) {
    const e = start + dir + 16 * i;
    if (e + 16 > buf.length) break;
    const pos = buf.readInt32LE(e), size = buf.readInt32LE(e + 4);
    if (pos < 0 || size < 0 || start + pos + size > buf.length) continue;
    const name = buf.toString('latin1', e + 8, e + 16).replace(/\0.*$/s, '');
    const text = buf.toString('latin1', start + pos, start + pos + size).replace(/^[\0\s]+|[\0\s]+$/g, '');
    if (name === 'PORTNAME') info.port = text;
    else if (name === 'CMDLINE') info.cmdline = text;
    else if (name === 'FEATURES') info.features = text.split('\n')[0];
  }
  return info;
}
```

What changes:
- `dir < 0` returns all fields empty. That fixes gap 1 (the `RangeError` from `readInt32LE` on a
  negative `e`) and meets "all fields empty for a negative directory offset". Since `dir >= 0` and
  `i >= 0`, every `e` is `>= start`. With the existing `e + 16 > buf.length` break, every entry is
  inside `[start, buf.length)`.
- `pos < 0` skips the entry. That fixes gap 2: a lump can no longer be read from the demo body or
  header before the footer. With `pos >= 0`, `size >= 0` and the existing end check, the lump range
  is inside `[start, buf.length)`.
- `size < 0` is skipped too. Before this, a negative size gave `toString(a, b)` with `b < a`, which
  returns `''` and so silently cleared a field an earlier entry had set. Now it is ignored, like any
  other corrupt entry. No test pins this; it costs nothing and fits "ignored".
- `!(start >= 0)` guards a negative or NaN `start`. Callers always pass `marker + 1 >= 1`, so this is
  defensive only. It costs one comparison and makes "never throws" true for every argument.
- `num` stays as it is. A huge `num` ends at the `e + 16 > buf.length` break, and a negative `num`
  never enters the loop. Both are already tested and passing. JS numbers do not overflow here
  (`start + dir + 16*i` is at most about 2^31 + 2^35).

Room for AC17: the loop maps lump names to fields in one `if/else` chain. AC17 reads WAD and map
identity from the CMDLINE text (through `parseCmdline`), not from new lumps. So it needs no change
to `parseFooter`. If a later AC adds a lump, it is one more `else if`. Keep the structure flat. Do
not add a name table or new fields now.

#### `parseDemo(buf)`: tic count clamped
Change line 94 so that tics can never be negative:

```js
r.tics = Math.max(0, Math.floor((p - h.headerSize) / stride));
```

Why this is enough for gap 3: when `buf.length < headerSize`, the `while` loop does not run
(`p = headerSize >= buf.length`). So `error = 'no end marker (truncated?)'` is set (matches
`/truncated/`), and `p = buf.length < headerSize` made the count negative. With the clamp,
`tics = 0` and `formatTics(0) = '0:00.00'`. The footer call is already guarded by
`p < buf.length`, so it is not reached. `parseHeader` on a short buffer reads `undefined` or short
`players` arrays without throwing. The `players` count can come out as 0, and the stride already
uses `Math.max(1, …)`. The test checks only error, tics and time, so leave the other fields as
they are.

I chose the clamp instead of an early return for `buf.length < h.headerSize`. It is one token, it
covers any other path that could produce a negative count, and it gives "tics never negative" as
an invariant.

### `scripts/lib/dsda.mjs`: `footerWads`, no change needed
`footerWads` repeats the marker scan and then calls `parseFooter(demoBuf, p + 1)`, which now never
throws. It returns `null` when the cmdline is empty, so a corrupt footer gives `null` (the same as
"no footer"). A file cut inside its header hits `p >= demoBuf.length` and returns `null`, so it has
no negative-count problem. `footerWads` is used by `scripts/lib/dsda.mjs:81` on real demo files,
and it stops throwing on corrupt footers with no edit. The marker scan is duplicated in
`parseDemo`. Leave it as it is: `footerWads` and its tests belong to AC5. (A follow-up could share
a `findMarker(buf, h)` helper. Not now.)

### `CHANGELOG.md`
Under `## [Unreleased]` → `### Fixed`, add this as the first bullet (above the R1 entry, newest
first):

```md
- Demo parsing (B-01 AC3, found by the new unit tests in `test/unit/demo.test.mjs`): three bugs in
  `scripts/lib/demo.mjs`. (1) A dsda footer with a negative directory offset threw a `RangeError`
  out of `parseFooter`, and with it out of `parseDemo` and `footerWads`, which aborted a whole
  `demo.mjs triage` run. (2) A footer lump with a negative position was read from the demo bytes
  before the footer, so PORTNAME, CMDLINE or FEATURES could come back as garbage. (3) A file cut
  inside its header reported a negative tic count and time (e.g. `-2`, `-1:59.94`). It now reports
  0 tics. `parseFooter` now ignores any directory entry or lump outside the footer.
```

Do not touch the B-01 "Added" entry. AC closure and backlog edits are the orchestrator's job at
the end of B-01.

## Minimal: deliberately not done here
- No WAD or map identity from the footer, and no IWAD-based map names (AC17).
- No changes to `footerWads` or to the duplicated marker scan (AC5).
- No support for v200 options size, LxDoom-203, MBF21 (221) or PrBoom+ (210-214) (out of scope in
  the test plan).
- Marker check stays per tic, not per player cmd (test plan, Ambiguities).
- The footer must still start at `marker + 1`. No scan for `"PWAD"`.

## Risks
- **Valid footers must still parse.** The new checks reject only `dir < 0`, `pos < 0`, `size < 0`
  and `start < 0`. None of these occurs in a real dsda footer (all offsets are positive and counted
  from the footer start). The default-footer, any-order, NUL-trimming, numlumps-too-large and
  lump-past-end tests all keep passing.
- **Zero-size lumps** (`size === 0`) are still accepted and give `''`. That is the same as before.
- **Valid demos still count the same tics.** The clamp only changes results that were negative.
  Every characterisation test has `p >= headerSize`, so its count is unchanged.
- **Triage output** (`scripts/demo.mjs`): header-truncated demos now show `0` / `0:00.00` instead
  of negative values. The error text stays the same, so any filtering on `error` still works.
- **Other suites:** `test/unit/dsda.test.mjs` and the harness tests do not exercise these paths
  with corrupt data. `npm test` should go from 4 failures to 0.

## Order
1. `parseFooter`: add the `dir < 0` early return. Run `node --test test/unit/demo.test.mjs`. Both
   negative-directory tests should pass (2 failures left).
2. `parseFooter`: add the `pos < 0 || size < 0` skip (and the `start >= 0` guard). Run again. The
   "position before the footer" test should pass (1 failure left).
3. `parseDemo`: add the `Math.max(0, …)` clamp. Run again: 61/61.
4. Add the CHANGELOG entry.
5. `npm test`: all unit files green (expect the 4 former failures to pass and nothing else to
   change).
