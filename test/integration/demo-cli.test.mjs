import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseCsv } from '../../scripts/lib/demo.mjs';
import { STRG04M_KNOWN, realPaths, realSandbox, skipUnless, need, excludedFooterWad } from '../helpers/paths.mjs';

// Triage through scripts/demo.mjs against the user's real strg04m demos (read-only).
// Every test skips, naming the files, when the real demos are not on this machine.
const DEMO_CLI = fileURLToPath(new URL('../../scripts/demo.mjs', import.meta.url));

function cli(sb, args) {
  const r = spawnSync(process.execPath, [DEMO_CLI, ...args], {
    cwd: sb.root, env: { ...process.env, ...sb.env }, encoding: 'utf8', timeout: 60000,
  });
  return { code: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}
const byFile = (rows) => Object.fromEntries(rows.map((r) => [r.file, r]));
const knownPaths = () => STRG04M_KNOWN.map((k) => realPaths().demo(k.file));

test('triage of the known strg04m demos gives their tics, category and wad', (t) => {
  if (!skipUnless(t, need({ demos: knownPaths() }))) return;
  const src = knownPaths();
  const sb = realSandbox(t);
  const copy = join(sb.root, 'demos-copy');
  mkdirSync(copy, { recursive: true });
  for (const [i, k] of STRG04M_KNOWN.entries()) copyFileSync(src[i], join(copy, k.file));
  const csv = join(sb.root, 'triage.csv');

  const res = cli(sb, ['triage', copy, '--csv', csv]);
  assert.equal(res.code, 0, res.stderr);
  assert.match(res.stdout, /^6 demos, 0 errors$/m);
  const rows = byFile(parseCsv(readFileSync(csv, 'utf8')));
  for (const k of STRG04M_KNOWN) {
    const r = rows[k.file];
    assert.ok(r, `${k.file} missing from CSV`);
    assert.deepEqual(
      { number: r.number, tics: r.tics, time: r.time, map: r.map, skill: r.skill, category: r.category,
        wad: r.wad, wadFlag: r.wadFlag, error: r.error },
      { number: String(k.number), tics: String(k.tics), time: k.time, map: 'MAP04', skill: 'UV', category: 'm',
        wad: 'strg', wadFlag: '', error: '' },
      k.file,
    );
  }
  assert.equal(rows['strg04m-00189.lmp'].tics, '13331');
  assert.equal(rows['strg04m-00189.lmp'].time, '6:20.89');
});

test("triage of the user's strg04 folder parses every strg04m demo and includes the known ones", (t) => {
  const p = realPaths();
  if (!skipUnless(t, need({ dirs: [p.strg04Dir], demos: [p.demo('strg04m-00189.lmp')] }))) return;
  const sb = realSandbox(t);
  const csv = join(sb.root, 'all.csv');

  const res = cli(sb, ['triage', p.strg04Dir, '--filter', 'strg04m-*.lmp', '--csv', csv, '--quiet']);
  assert.equal(res.code, 0, res.stderr);
  const m = res.stdout.match(/^(\d+) demos, \d+ errors$/m);
  assert.ok(m, `no summary line in: ${res.stdout}`);
  assert.ok(Number(m[1]) >= 6, `only ${m[1]} demos`);
  const rows = byFile(parseCsv(readFileSync(csv, 'utf8')));
  // known demos only: new demos the user records (e.g. a crash mid-recording) must not fail the suite
  for (const k of STRG04M_KNOWN) {
    const r = rows[k.file];
    assert.ok(r, `${k.file} missing from CSV`);
    assert.deepEqual(
      { tics: r.tics, error: r.error, wad: r.wad, category: r.category },
      { tics: String(k.tics), error: '', wad: 'strg', category: 'm' },
      k.file,
    );
  }
});

test('the known strg04m demos do not name a renamed WAD, and a real sod.wad demo is detected', async (t) => {
  if (!skipUnless(t, need({ demos: knownPaths() }))) return;
  for (const p of knownPaths()) assert.equal(excludedFooterWad(readFileSync(p)), null, p);

  await t.test('sod23m-00002 names sod.wad', (st) => {
    const sod = join(realPaths().demoDir, 'sodfinal', 'sod23', 'sod23m-00002.lmp');
    if (!skipUnless(st, need({ demos: [sod] }))) return;
    assert.equal(excludedFooterWad(readFileSync(sod)), 'sod.wad');
  });
});
