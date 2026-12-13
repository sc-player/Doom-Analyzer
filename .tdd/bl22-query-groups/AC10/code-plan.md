# BL22 AC10 code plan: stats fights

1. scripts/query.mjs GROUPS.stats gets `fights: 'fights'` (same internal case as routes fights).
2. Group checks: `stats fights` with --propose/--write/--route is a usage error naming `routes fights`; --build a usage error
   (AC11 moves it); --owner a usage error mentioning --owner.
3. Flat `fights` stays in LEGACY_FLAT only for --build; without it: usage 'fights moved: query.mjs <map> stats fights ...'
   (propose forms keep the routes fights message).
4. USAGE text, header comment, scripts/CLAUDE.md (`stats fights --describe`).
