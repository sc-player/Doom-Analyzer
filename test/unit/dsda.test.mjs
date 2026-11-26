import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, normalize, relative, isAbsolute } from 'node:path';
import { tmpdir } from 'node:os';

// Imported inside each test so a missing export fails each test on its own.
// This file never launches dsda-doom: it only calls the pure argument builder.
const loadDsda = () => import('../../scripts/lib/dsda.mjs');

const inside = (dir, p) => {
  const rel = relative(normalize(dir), normalize(p));
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
};
const valueAfter = (args, flag) => {
  const i = args.indexOf(flag);
  return i === -1 ? undefined : args[i + 1];
};

let tmp, wads;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'dra-dsda-test-'));
  wads = {};
  for (const f of ['doom2.wad', 'map.wad', 'extra.wad', 'patch.deh']) {
    wads[f] = join(tmp, f);
    writeFileSync(wads[f], '');
  }
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

describe('replayArgs', () => {
  test("regression: replays wrote the user's dsda-doom config", async () => {
    const { replayArgs } = await loadDsda();
    assert.equal(typeof replayArgs, 'function', 'replayArgs should be exported from scripts/lib/dsda.mjs');

    const workDir = join(tmp, 'work');
    const demo = join(tmp, 'run.lmp');
    const base = { demo, iwad: wads['doom2.wad'], pwads: [wads['map.wad'], wads['extra.wad']], workDir };

    // Without trace / deh
    const a = replayArgs({ ...base, deh: [], trace: false });
    assert.ok(Array.isArray(a), 'replayArgs returns an array');

    // Isolation: config, data and save all point inside the replay's work folder.
    for (const [flag, leaf] of [['-config', 'dsda-doom.cfg'], ['-data', 'data'], ['-save', 'save']]) {
      const v = valueAfter(a, flag);
      assert.ok(v, `${flag} missing: ${JSON.stringify(a)}`);
      assert.equal(normalize(v), normalize(join(workDir, leaf)), `${flag} value`);
      assert.ok(inside(workDir, v), `${flag} must be inside workDir: ${v}`);
    }

    // Existing arguments are kept.
    assert.equal(normalize(valueAfter(a, '-iwad')), normalize(wads['doom2.wad']));
    const fi = a.indexOf('-file');
    assert.notEqual(fi, -1, '-file missing');
    assert.deepEqual(a.slice(fi + 1, fi + 3).map(normalize), [wads['map.wad'], wads['extra.wad']].map(normalize));
    assert.equal(a.includes('-deh'), false, '-deh only when deh is given');
    assert.equal(normalize(valueAfter(a, '-fastdemo')), normalize(demo));
    for (const f of ['-nodraw', '-nosound', '-nomusic', '-levelstat', '-analysis']) {
      assert.ok(a.includes(f), `${f} missing: ${JSON.stringify(a)}`);
    }
    assert.equal(a.includes('-trace'), false, '-trace only when trace is set');

    // With trace and deh
    const b = replayArgs({ ...base, deh: [wads['patch.deh']], trace: true });
    assert.equal(normalize(valueAfter(b, '-deh')), normalize(wads['patch.deh']));
    assert.equal(valueAfter(b, '-trace'), 'trace.csv');
    for (const flag of ['-config', '-data', '-save']) {
      assert.ok(inside(workDir, valueAfter(b, flag)), `${flag} must be inside workDir with trace on`);
    }
  });
});
