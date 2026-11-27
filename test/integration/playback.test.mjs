import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { makeSandbox } from '../helpers/sandbox.mjs';
import { parseCsv } from '../../scripts/lib/demo.mjs';
import { realPaths, realSandboxSpec, skipUnless, need, snapshotUserDsda } from '../helpers/paths.mjs';

// Replays strg04m-00189 and -00002 once with the analyzer's fork (getConfig().dsdaExe), WADs and
// demos read from the user's folder, data dir sandboxed. The user's folder must stay untouched.
const DEMO_CLI = fileURLToPath(new URL('../../scripts/demo.mjs', import.meta.url));

function cli(sb, args) {
  const r = spawnSync(process.execPath, [DEMO_CLI, ...args], {
    cwd: sb.root, env: { ...process.env, ...sb.env }, encoding: 'utf8', timeout: 60000,
  });
  return { code: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

const norm = (p) => (process.platform === 'win32' ? resolve(p).toLowerCase() : resolve(p));
const usesUserBuild = (p) => norm(p.exe).startsWith(norm(p.userDsdaDir));

describe('playback of strg04m with the fork', () => {
  const p = realPaths();
  const p189 = p.demo('strg04m-00189.lmp');
  const p002 = p.demo('strg04m-00002.lmp');
  const needed = need({ exe: p.exe, iwad: p.wad('DOOM2.WAD'), pwad: p.wad('STRG.wad'), demos: [p189, p002] });
  let refused = null; // set when the exe is the user's build (D7): I4-I6 skip instead of replaying
  let sb, res, rows, snapBefore, snapAfter;

  const ready = (t) => {
    if (refused) { t.skip(refused); return false; }
    return skipUnless(t, needed);
  };

  before(() => {
    if (usesUserBuild(p)) { refused = `refusing to replay with the user build: ${p.exe}`; return; }
    if (!skipUnless({ skip() {} }, needed)) return;
    const dirs = [p.userDsdaDir, dirname(p.exe)];
    snapBefore = snapshotUserDsda(dirs);
    sb = makeSandbox(realSandboxSpec());
    const csv = join(sb.root, 'pb.csv');
    res = cli(sb, ['playback', p189, p002, '--jobs', '2', '--csv', csv]);
    snapAfter = snapshotUserDsda(dirs);
    try { rows = Object.fromEntries(parseCsv(readFileSync(csv, 'utf8')).map((r) => [r.file, r])); } catch { rows = {}; }
  });
  after(() => sb?.cleanup());

  test('playback of strg04m-00189 with the fork finishes 6:10.17 with full kills and secrets, UV Max', (t) => {
    if (!ready(t)) return;
    assert.equal(res.code, 0, res.stderr);
    assert.deepEqual(rows['strg04m-00189.lmp'], {
      file: 'strg04m-00189.lmp', finished: 'true', map: 'MAP04', time: '6:10.17', timeTics: '12956',
      kills: '224/224', items: '43/114', secrets: '3/3', category: 'UV Max', message: '',
    });
    assert.ok(res.stdout.includes('2 demos in'), res.stdout);
    assert.ok(res.stdout.includes('1 finished, 0 errors'), res.stdout);
    const line = res.stdout.split(/\r?\n/).find((l) => l.includes('strg04m-00189.lmp'));
    assert.ok(line, `no 189 line in: ${res.stdout}`);
    for (const s of ['6:10.17', 'K 224/224', 'I 43/114', 'S 3/3', 'UV Max']) assert.ok(line.includes(s), `${s} not in: ${line}`);
  });

  test('playback reports a demo that ends before the exit as not finished, without an error', (t) => {
    if (!ready(t)) return;
    const r = rows['strg04m-00002.lmp'];
    assert.ok(r, 'strg04m-00002.lmp missing from CSV');
    assert.equal(r.finished, 'false');
    assert.equal(r.time, '');
    assert.equal(r.message, '');
  });

  test("playback never writes the user's dsda-doom config or data, nor the fork's", (t) => {
    if (!ready(t)) return;
    assert.ok(Object.keys(snapBefore).length > 1, 'snapshot is empty: wrong dirs?');
    assert.deepEqual(snapAfter, snapBefore);
  });

  test("regression: integration playback uses the analyzer's fork, never the user's dsda-doom build", () => {
    assert.ok(!usesUserBuild(p),
      `exe ${resolve(p.exe)} is inside the user's dsda-doom folder ${resolve(p.userDsdaDir)}; unset DRA_DSDA_EXE`);
  });
});
