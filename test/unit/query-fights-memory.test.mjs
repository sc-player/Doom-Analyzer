// BR10 (user, 2026-12-17): `stats fights --build` on a map with thousands of attempts ran out of memory (Holy Hell MAP01:
// 2,176 demos, a 4 GB heap exhausted). The build reads a small record per run (milestones, units, region visits, kills,
// the state at fight starts), so it loads one attempt at a time and keeps that record, never every attempt's whole
// timeline. The test builds long attempts under a small heap: held in memory together they do not fit.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import { withSandbox } from '../helpers/sandbox.mjs';
import { mapWithOthers, trace } from '../helpers/others-fixture.mjs';

const CLI = fileURLToPath(new URL('../../scripts/query.mjs', import.meta.url));
const ATTEMPTS = 24, TICS = 40000, HEAP_MB = 150;

// a sandbox with ATTEMPTS long attempts, and a query run on it under the small heap
function many(t) {
  const sb = withSandbox(t, {});
  mapWithOthers(sb, { user: true, others: false });
  const md = join(sb.paths.runs, 'strg', 'strg04');
  for (let i = 0; i < ATTEMPTS; i++) {
    // a row and a hit on every tic (a real attempt has thousands of events), tag 3 pressed at tic 20 + i
    const stem = `st04m7${String(i).padStart(2, '0')}`, t3 = 20 + i, rows = [];
    for (let tic = 0; tic <= TICS; tic++) {
      rows.push({ tic, sector: tic < t3 ? 1 : 2 });
      rows.push({ tic, type: 'hit', sector: tic < t3 ? 1 : 2, detail: 'target=Imp;id=5;amount=3;source=player;inflictor=player;target_health=60' });
    }
    rows.push({ tic: t3, type: 'line_use', sector: 1, detail: 'line=10;special=38;tag=3' });
    appendFileSync(join(md, 'attempts.csv'), `${stem}.lmp,m,${TICS},0:05.71,death\n`);
    writeFileSync(join(md, 'attempts', `${stem}.csv.gz`), gzipSync(trace(rows.sort((a, b) => a.tic - b.tic))));
  }
  const q = (...args) => spawnSync(process.execPath, [`--max-old-space-size=${HEAP_MB}`, CLI, 'strg/strg04', ...args],
    { cwd: sb.root, env: { ...process.env, ...sb.env }, encoding: 'utf8', timeout: 120000 });
  return { sb, q };
}

describe('stats fights --build memory (BR10)', () => {
  test('regression: stats attempts and stats fights --describe hold one attempt at a time too', (t) => {
    const { q } = many(t);
    const a = q('stats', 'attempts', '--cat', 'm');
    assert.equal(a.status, 0, (a.stderr || '').slice(0, 600));
    assert.match(a.stdout, new RegExp(`${ATTEMPTS + 1} attempts|attempts`));
    const d = q('stats', 'fights', '--describe', '--cat', 'm');
    assert.equal(d.status, 0, (d.stderr || '').slice(0, 600));
    assert.match(d.stdout, /^milestones\n/);
  });

  test('regression: fights --build holds one attempt at a time, so many long attempts fit a small heap', (t) => {
    const { sb, q } = many(t);
    const r = q('stats', 'fights', '--build', '--cat', 'm');
    assert.equal(r.status, 0, (r.stderr || '').slice(0, 600));
    const data = JSON.parse(readFileSync(join(sb.paths.runs, 'strg', 'strg04', 'strg04m', 'analysis', 'fight-data.json'), 'utf8'));
    assert.equal(data.summary.attempts, ATTEMPTS + 1);   // the fixture's own attempt too
  });
});
