import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { makeSandbox } from '../helpers/sandbox.mjs';

// BL5 AC8: scripts/regions.mjs on the real prepared STRG MAP04 (data/strg/strg04/map, copied into a sandbox data dir so
// the repo's data/ is never written). Known answers (2026-11-29): 1,080 areas from 598 sectors, 30 auto seeds in 27
// regions; with no runs (as before any run) 229 areas are clipped (unreachable from the start on foot or by a jump
// across a lower sector; sector 82, reached by a gap run, is playable), shotgun and backpack 2
// share a room with another seed, chaingun 2 and memories of specter are enclosed: 23 regions; line 5666 (W1, tag 22) releases 47 monsters through monster-only teleports.
const CLI = fileURLToPath(new URL('../../scripts/regions.mjs', import.meta.url));
const SRC = fileURLToPath(new URL('../../data/strg/strg04/map', import.meta.url));
const FILES = ['map.json', 'lines.json', 'things.json', 'sectors.json'];

describe('BL5: regions of the real STRG MAP04', () => {
  const missing = FILES.filter(f => !existsSync(join(SRC, f)));
  const ready = t => { if (missing.length) { t.skip(`missing ${missing.map(f => join(SRC, f)).join(', ')}`); return false; } return true; };
  let sb, r, rm, cfg;
  before(() => {
    if (missing.length) return;
    sb = makeSandbox({});
    const md = join(sb.paths.data, 'strg', 'strg04', 'map');
    mkdirSync(md, { recursive: true });
    for (const f of FILES) copyFileSync(join(SRC, f), join(md, f));
    const p = spawnSync(process.execPath, [CLI, 'strg/strg04'], { env: { ...process.env, ...sb.env }, encoding: 'utf8', timeout: 60000 });
    r = { code: p.status, stdout: p.stdout, stderr: p.stderr };
    if (r.code === 0) {
      rm = JSON.parse(readFileSync(join(md, 'region-map.json'), 'utf8'));
      cfg = JSON.parse(readFileSync(join(sb.paths.data, 'strg', 'strg04', 'regions.json'), 'utf8'));
    }
  });
  after(() => sb?.cleanup());

  test('before any run: 229 areas clipped, 30 auto seeds make 23 regions', (t) => {
    if (!ready(t)) return;
    assert.equal(r.code, 0, r.stderr);
    assert.equal(cfg.seeds.length, 30);
    assert.equal(rm.areaRegion.length, 1080);
    assert.equal(rm.regions.length, 23);
    assert.equal(rm.clipped.length, 229);
    assert.ok(rm.sectorRegions[82]?.length, 'sector 82 (the gap run platform) has no region');
    assert.deepEqual(rm.fromRuns, []);
    assert.deepEqual(rm.absorbed, [{ id: 'weapon:13', into: 'start' }, { id: 'item:508', into: 'weapon:6' }]);
    assert.deepEqual(rm.folded, [{ id: 'weapon:390', into: 's1:2155', reason: 'enclosed' },
      { id: 'item:671', into: 'weapon:845', reason: 'enclosed' }]);
    // the S1 switch at line 5309 sits in an alcove the player never enters: its region is where it is pressed from
    assert.ok(rm.regions.some(x => x.seeds.includes('s1:5309') && x.areas.length > 0));
    for (const id of ['start', 'key:10', 'key:228', 'weapon:7', 'secret:591', 'exit:5874']) {
      assert.ok(rm.regions.some(x => x.seeds.includes(id)), `${id} has no region`);
    }
  });

  test('the super shotgun platform (sector 410) is its own region, apart from the S1 switches', (t) => {
    if (!ready(t)) return;
    const ssg = rm.regions.find(x => x.seeds.includes('weapon:7'));
    assert.ok(ssg.sectors.includes(410));
    assert.ok(!ssg.seeds.some(s => s.startsWith('s1:')));
  });

  test('line 5666 releases 47 monsters through monster-only teleports', (t) => {
    if (!ready(t)) return;
    const tr = rm.triggers.find(x => x.line === 5666);
    assert.equal(tr.monsters.length, 47);
    assert.ok(tr.teleportsTo.length > 0);
  });
});
