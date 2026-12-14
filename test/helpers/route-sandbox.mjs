// Shared by the BL23 AC10-AC12 tests: a sandbox with the others fixture, a `q(...)` that runs scripts/query.mjs on
// strg/strg04, helpers for fights.json and a user attempt added on top of the fixture.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import { withSandbox } from './sandbox.mjs';
import { mapWithOthers, simpleTrace } from './others-fixture.mjs';

const CLI = fileURLToPath(new URL('../../scripts/query.mjs', import.meta.url));
const MAP = 'strg/strg04';

// fights: null removes fights.json, an object replaces it, undefined keeps the fixture's own
export function setup(t, { user = true, others = true, record2 = false, fights } = {}) {
  const sb = withSandbox(t, {});
  mapWithOthers(sb, { user, others, record2 });
  const md = join(sb.paths.runs, 'strg', 'strg04');
  const file = join(md, 'fights.json');
  if (fights === null) rmSync(file, { force: true });
  else if (fights !== undefined) writeFileSync(file, typeof fights === 'string' ? fights : JSON.stringify(fights, null, 1) + '\n');
  const q = (...args) => {
    const r = spawnSync(process.execPath, [CLI, MAP, ...args], { cwd: sb.root, env: { ...process.env, ...sb.env }, encoding: 'utf8', timeout: 30000 });
    return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
  };
  const doc = () => JSON.parse(readFileSync(file, 'utf8'));
  const edit = fn => { const d = doc(); fn(d); writeFileSync(file, JSON.stringify(d, null, 1) + '\n'); };
  const bytes = () => readFileSync(file);
  return { sb, md, file, q, doc, edit, bytes };
}

// an attempt of the user's: a row in attempts.csv and the kept trace
export function addAttempt(sb, stem, { t3, t4 = null, end }) {
  const md = join(sb.paths.runs, 'strg', 'strg04');
  appendFileSync(join(md, 'attempts.csv'), `${stem}.lmp,m,${end},0:05.71,death\n`);
  writeFileSync(join(md, 'attempts', `${stem}.csv.gz`), gzipSync(simpleTrace({ t3, t4, end })));
}

export const json = r => { assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };
