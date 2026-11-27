# AC12 code plan (orchestrator, fast mode)
`describeSpecial` in `scripts/lib/wad/linespecials.mjs`:
1. Generalized range is [0x2f80, 0x8000) (GenEnd); higher values fall through to unknown.
2. Generalized locked door key = LOCK_KEYS[(s & 0x1c0) >> 6] (keykind_e), colour only.
