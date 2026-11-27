# AC16 code plan (orchestrator, fast mode)
- package.json: `test:slow` = node --test "test/slow/**/*.test.mjs"; `coverage` = node --test
  --experimental-test-coverage --test-coverage-include="scripts/**" "test/unit/**/*.test.mjs".
- CLAUDE.md Testing section: harness built; commands incl. test:slow/coverage; fork-only replays; fixed demo
  lists instead of the old "708 demos"; cached map regeneration note.
- CHANGELOG entry.
