# AC4 code plan

RED baseline: 120 tests, 114 pass, 6 fail. All fixes go in `scripts/lib/demo.mjs`. No signature changes.
(P7 `parseAnalysis ignores a leading BOM` already passes: `String.prototype.trim` strips U+FEFF.
Leave `parseAnalysis` alone.)

## Changes

### scripts/lib/demo.mjs
1. **parseLevelstat** (L11, L13)
   - First line: `text = text.replace(/^﻿/, '');`
   - Regex: change the kills group to `K: *(-?\d+\/\d+)`. Items and secrets stay as they are.
2. **toCsv** (W6, W7)
   - `esc`: write an invalid Date as empty. `v instanceof Date ? (isNaN(v) ? '' : v.toISOString()) : ...`
   - Header: `columns.map(esc).join(',')` instead of `columns.join(',')`.
     (`esc` on a string column name gives the same text unless it holds `,` `"` CR or LF.)
3. **parseCsv** (C9, C10)
   - First line: `text = text.replace(/^﻿/, '');`
   - Track whether the current row contained a quoted field: `let sawQuote = false;` set it to
     `true` where the parser enters a quote (`else if (ch === '"') { q = true; sawQuote = true; }`).
   - At each row end (the newline branch): `if (sawQuote) row.quoted = true; rows.push(row); ... sawQuote = false;`
   - Final flush: `if (field || row.length || sawQuote) { row.push(field); if (sawQuote) row.quoted = true; rows.push(row); }`
   - Body filter: `r.length > 1 || r[0] || r.quoted`. Blank lines (no quote) are still dropped.

### CHANGELOG.md
Under `## [Unreleased]` / `### Fixed`, add a new top bullet above the AC3 one:
"Levelstat and CSV parsing (B-01 AC4, found by `test/unit/demo.test.mjs`): `scripts/lib/demo.mjs`.
(1) `parseLevelstat` returned null for a negative kill count (`K: -1/224`, possible when
resurrections are discounted). (2) `parseLevelstat` and `parseCsv` misread text starting with a
UTF-8 BOM. (3) `toCsv` did not quote column names containing `,` or `"`. (4) `toCsv` threw a
`RangeError` on an invalid Date; it now writes an empty field. (5) `parseCsv` dropped a
single-column row whose value was a quoted empty string (`""`)."

## Minimal
No negative items/secrets, no change to "last line" semantics (B-03), no change to blank-line skipping
or `parseAnalysis`.

## Risks
- Header escaping: existing column names are plain identifiers, so output is byte-identical.
- C10 flag: only rows with a quote char are kept when they are a single empty field; the
  "skips blank lines" and header-only tests keep passing because those rows have no quote.
- BOM strip only removes one leading U+FEFF; no effect on normal input.

## Order
1. parseLevelstat (L11, L13) -> `npm test`
2. toCsv (W6, W7) -> `npm test`
3. parseCsv (C9, C10) -> `npm test` (expect 120/120)
4. CHANGELOG entry.
