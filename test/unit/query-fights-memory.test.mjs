// BR10 (user, 2026-12-17): `stats fights --build` on a map with thousands of attempts ran out of memory (Holy Hell MAP01:
// 2,176 demos, a 4 GB heap exhausted). The build reads a small record per run (milestones, units, region visits, kills,
// the state at fight starts), so it loads one attempt at a time and keeps that record, never every attempt's whole
// timeline. The test builds long attempts under a small heap: held in memory together they do not fit.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { withSandbox } from '../helpers/sandbox.mjs';
import { mapWithOthers } from '../helpers/others-fixture.mjs';
import { addAttempt } from '../helpers/route-sandbox.mjs';

const CLI = fileURLToPath(new URL('../../scripts/query.mjs', import.meta.url));
const ATTEMPTS = 24, TICS = 40000, HEAP_MB = 150;

describe('stats fights --build memory (BR10)', () => {
  test('regression: fights --build holds one attempt at a time, so many long attempts fit a small heap', (t) => {
    const sb = withSandbox(t, {});
    mapWithOthers(sb, { user: true, others: false });
    for (let i = 0; i < ATTEMPTS; i++) addAttempt(sb, `st04m7${String(i).padStart(2, '0')}`, { t3: 20 + i, end: TICS });
    const r = spawnSync(process.execPath, [`--max-old-space-size=${HEAP_MB}`, CLI, 'strg/strg04', 'stats', 'fights', '--build', '--cat', 'm'],
      { cwd: sb.root, env: { ...process.env, ...sb.env }, encoding: 'utf8', timeout: 120000 });
    assert.equal(r.status, 0, (r.stderr || '').slice(0, 600));
    const data = JSON.parse(readFileSync(join(sb.paths.runs, 'strg', 'strg04', 'strg04m', 'analysis', 'fight-data.json'), 'utf8'));
    assert.equal(data.summary.attempts, ATTEMPTS + 1);   // the fixture's own attempt too
  });
});
