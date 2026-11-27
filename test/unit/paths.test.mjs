import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';

import { withSandbox } from '../helpers/sandbox.mjs';
import { buildDemo } from '../helpers/build-demo.mjs';
import { skipUnless, excludedFooterWad, realPaths } from '../helpers/paths.mjs';

// Pure parts of test/helpers/paths.mjs: no real files are read.
const fakeT = () => {
  const calls = [];
  return { calls, t: { skip: (m) => calls.push(m) } };
};
const demoWith = (files) => buildDemo({ footer: { cmdline: `-iwad "doom2.wad" -file ${files}` } });

test('skipUnless returns true and does not skip when every file exists', (t) => {
  const sb = withSandbox(t, { wads: { 'DOOM2.WAD': 'x' } });
  const { calls, t: ft } = fakeT();
  assert.equal(skipUnless(ft, [{ what: 'IWAD DOOM2.WAD', path: join(sb.paths.wads, 'DOOM2.WAD') }]), true);
  assert.deepEqual(calls, []);
});

test('skipUnless skips with a message naming the missing file and its path', (t) => {
  const sb = withSandbox(t);
  const missing = join(sb.root, 'no-dsda-doom.exe');
  const { calls, t: ft } = fakeT();
  assert.equal(skipUnless(ft, [{ what: 'dsda-doom exe', path: missing }]), false);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].startsWith('missing '), calls[0]);
  assert.ok(calls[0].includes('dsda-doom exe'), calls[0]);
  assert.ok(calls[0].includes(missing), calls[0]);
});

test('skipUnless names every missing file in one skip message', (t) => {
  const sb = withSandbox(t, { wads: { 'DOOM2.WAD': 'x' } });
  const present = join(sb.paths.wads, 'DOOM2.WAD');
  const wad = join(sb.paths.wads, 'STRG.wad');
  const demo = join(sb.paths.demos, 'strg04m-00189.lmp');
  const { calls, t: ft } = fakeT();
  const ok = skipUnless(ft, [
    { what: 'IWAD DOOM2.WAD', path: present },
    { what: 'PWAD STRG.wad', path: wad },
    { what: 'demo strg04m-00189.lmp', path: demo },
  ]);
  assert.equal(ok, false);
  assert.equal(calls.length, 1);
  const m = calls[0];
  for (const s of ['PWAD STRG.wad', wad, 'demo strg04m-00189.lmp', demo]) assert.ok(m.includes(s), `${s} not in: ${m}`);
  assert.ok(!m.includes('IWAD DOOM2.WAD'), m);
});

test('excludedFooterWad names a renamed WAD in the demo footer, ignoring case', () => {
  assert.equal(excludedFooterWad(demoWith('"sod.wad"')), 'sod.wad');
  assert.equal(excludedFooterWad(demoWith('"MSCP.wad"')), 'MSCP.wad');
  assert.equal(excludedFooterWad(demoWith('"x.wad" "Mscp.WAD"')), 'Mscp.WAD');
});

test('excludedFooterWad returns null for other WADs and for demos without a footer', () => {
  for (const f of ['"strg.wad"', '"SODfinal.wad"', '"MSCP_v1a.wad"']) {
    assert.equal(excludedFooterWad(demoWith(f)), null, f);
  }
  assert.equal(excludedFooterWad(buildDemo({})), null);
});

test('realPaths takes the exe, wad and demo dirs from config', (t) => {
  const sb = withSandbox(t);
  // the exe sits under the sandbox root, which is only known after creation; cleanup restores the env
  process.env.DRA_DSDA_EXE = join(sb.root, 'x.exe');
  const p = realPaths();
  assert.equal(p.exe, join(sb.root, 'x.exe'));
  assert.equal(p.wadDir, sb.paths.wads);
  assert.equal(p.strg04Dir, join(sb.paths.demos, 'strg', 'strg04'));
  assert.equal(p.userDsdaDir, dirname(sb.paths.wads));
});

// From the B-01 code review: the user-build guard and the "untouched" snapshot must not depend on
// DRA_WAD_DIR, and the snapshot must also see new files written next to an exe.
test('regression: the user-build guard holds when DRA_WAD_DIR points elsewhere', async (t) => {
  const { insideUserDsda, userDsdaDirs } = await import('../helpers/paths.mjs');
  const { USER_RELEASE } = await import('../../scripts/lib/config.mjs');
  withSandbox(t); // DRA_WAD_DIR now points into the sandbox
  assert.ok(USER_RELEASE, 'config exports USER_RELEASE');
  assert.equal(insideUserDsda(join(USER_RELEASE, 'dsda-doom.exe')), true);
  assert.equal(insideUserDsda(join(USER_RELEASE.toUpperCase(), 'DSDA-DOOM.EXE')), true, 'case-insensitive');
  assert.equal(insideUserDsda(join(USER_RELEASE + '-other', 'dsda-doom.exe')), false, 'prefix of another folder');
  assert.ok(userDsdaDirs().includes(USER_RELEASE), 'snapshot always covers the user folder');
});

test('regression: the untouched snapshot sees a new file written next to the exe', async (t) => {
  const { snapshotUserDsda } = await import('../helpers/paths.mjs');
  const { writeFileSync, mkdirSync } = await import('node:fs');
  const sb = withSandbox(t);
  const dir = join(sb.root, 'release');
  mkdirSync(join(dir, 'dsda_doom_data'), { recursive: true });
  writeFileSync(join(dir, 'dsda-doom.cfg'), 'x');
  const before = snapshotUserDsda([dir]);
  writeFileSync(join(dir, 'levelstat.txt'), 'MAP01 - 0:01.00');
  assert.notDeepEqual(snapshotUserDsda([dir]), before);
});
