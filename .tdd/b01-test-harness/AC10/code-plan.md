# AC10 code plan (orchestrator, fast mode)

Split I/O from parsing in `scripts/lib/wad/engine-info.mjs`; behaviour unchanged.
- `parseMobjFlags(text)`, `parseSpriteNames(text)`, `parseMobjInfo(infoText, flags)`: take text, strip `\r`
  themselves, contain today's logic.
- `readMobjFlags(srcDir)`, `readSpriteNames(srcDir)`, `readMobjInfo(srcDir)`: thin wrappers that read the
  files (latin1) and call the parse functions. Signatures unchanged; prepare-map untouched.
- Remove the unused `text`/`void text` leftover.
