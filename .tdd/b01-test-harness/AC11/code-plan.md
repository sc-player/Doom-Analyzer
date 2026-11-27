# AC11 code plan (orchestrator, fast mode)

Only `scripts/lib/wad/dehacked.mjs` changes.
1. Comments: skip a line whose first non-blank character is `#` (engine d_deh.c); stop stripping from any `#`.
2. Block headers: only a line without `=` can be a header, so `Sprite number = 42` stays a Frame field
   while `Sprite 3` still ends a block.
3. Numbers: new `dehInt(text)` mirroring `M_StrToInt` (m_misc.c:971): leading ` 0x`/`0X` hex, `0` octal,
   else decimal; trailing text ignored; unparsable -> 0. Used for every numeric field, numeric Bits
   (as BigInt) and Frame sprite numbers.
