# AC6b code plan

scripts/query.mjs, `stats fights --build`:
1. Run fightData once over the category's catalogue routes with the owner's rows; keep the routes with at least one run or attempt.
2. Run it again on that route subset (fights, milestones and totals follow the subset); the catalogue supplies fights as before.
3. Compare the new text with the file on disk; write only when different; print `unchanged <path>: ...` instead of `wrote`.
