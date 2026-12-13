# BL22 AC3 code plan: `routes fights --propose`
- scripts/query.mjs: GROUPS.routes gets `fights: 'fights'` (same internal case as the flat command).
- After group resolution: `routes fights` without --propose is a usage error naming `stats fights`; with --owner a usage error (a run is `<player>/<run>`). --min-kills passes through.
- Flat `fights` with --propose/--write/--route: usage error "moved to ... routes fights --propose ...". Plain `fights`, --describe, --build and their OWNER_COMMANDS handling unchanged.
- "no fights.json" messages (outline etc.) name `routes fights --propose --write`; usage text, workflow.md step 12 and scripts/CLAUDE.md updated.
