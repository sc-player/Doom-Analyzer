import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { makeSandbox } from '../helpers/sandbox.mjs';

// BL5 AC8 (passability rework): scripts/regions.mjs on the real prepared STRG MAP04 (data/runs/strg/strg04/map, copied into a
// sandbox data dir so the repo's data/ is never written). Known answers (2026-11-29), with no runs (as before any run):
// 1,080 areas, 303 clipped (unreachable on foot or by a jump across a lower sector that the jump physics reaches (BL21),
// with moved floors at their end heights; sector 82, reached by a gap run, is playable), 30 auto seeds. With no cuts in
// regions.json (everything two-way starts joined; user, 2026-12-05): 21 regions (9 unnamed; before BL21: 297 clipped, 23 regions, 11 unnamed). The rock ledges and pillars the user flagged as impassable (sectors 228, 233, 221/222, 281 and 519-525) are
// clipped. Checked with the user: the stairs and both rooms below them (switch
// sector 412) are one region (the second room's wall is a door only a walk-over line opens: no cut); the backpack ledge (106) is apart from the secret rocket launcher floor (103); the drop from
// sector 554 to 553 is a border. Line 5666 (W1, tag 22) releases 47 monsters through monster-only teleports.
const CLI = fileURLToPath(new URL('../../scripts/regions.mjs', import.meta.url));
const SRC = fileURLToPath(new URL('../../data/runs/strg/strg04/map', import.meta.url));
const FILES = ['map.json', 'lines.json', 'things.json', 'sectors.json'];

describe('BL5: regions of the real STRG MAP04', () => {
  const missing = FILES.filter(f => !existsSync(join(SRC, f)));
  const ready = t => { if (missing.length) { t.skip(`missing ${missing.map(f => join(SRC, f)).join(', ')}`); return false; } return true; };
  let sb, r, rm, cfg;
  before(() => {
    if (missing.length) return;
    sb = makeSandbox({});
    const md = join(sb.paths.runs, 'strg', 'strg04', 'map');
    mkdirSync(md, { recursive: true });
    for (const f of FILES) copyFileSync(join(SRC, f), join(md, f));
    const p = spawnSync(process.execPath, [CLI, 'strg/strg04'], { env: { ...process.env, ...sb.env }, encoding: 'utf8', timeout: 60000 });
    r = { code: p.status, stdout: p.stdout, stderr: p.stderr };
    if (r.code === 0) {
      rm = JSON.parse(readFileSync(join(md, 'region-map.json'), 'utf8'));
      cfg = JSON.parse(readFileSync(join(sb.paths.runs, 'strg', 'strg04', 'regions.json'), 'utf8'));
    }
  });
  after(() => sb?.cleanup());

  test('before any run: 303 areas clipped, 30 auto seeds, 21 regions (9 unnamed) with no cuts', (t) => {
    if (!ready(t)) return;
    assert.equal(r.code, 0, r.stderr);
    assert.equal(cfg.seeds.length, 30);
    assert.equal(rm.areaRegion.length, 1080);
    assert.equal(rm.regions.length, 21);
    assert.equal(rm.regions.filter(x => !x.seeds.length).length, 9);
    assert.equal(rm.clipped.length, 303);
    for (const s of [228, 233, 221, 222, 281, 519, 520, 521, 522, 523, 524, 525]) assert.equal(rm.sectorRegions[s], undefined, `sector ${s} should be unreachable`);
    assert.equal(rm.fromRuns, undefined);   // regions come from the map alone (2026-12-06)
    assert.ok(rm.sectorRegions[82]?.length, 'sector 82 (the gap run platform) has no region');
    for (const id of ['start', 'key:10', 'key:228', 'weapon:7', 'secret:591', 'exit:5874', 's1:5309']) {
      assert.ok(rm.regions.some(x => x.seeds.includes(id) && x.areas.length), `${id} has no region`);
    }
  });

  test('the cuts checked with the user: stairs and both rooms below are one region; ledge and drop are borders', (t) => {
    if (!ready(t)) return;
    const reg = s => rm.sectorRegions[s][0];
    assert.equal(reg(203), reg(412)); // the stairs and the switch room
    assert.equal(reg(416), reg(412)); // the second room, behind a monster-closet door a walk-over line opens
    assert.notEqual(reg(106), reg(103)); // the backpack ledge above the secret rocket launcher
    assert.notEqual(reg(554), reg(553)); // the drop near the top-left medikit
    const ssg = rm.regions.find(x => x.seeds.includes('weapon:7'));
    assert.ok(ssg.sectors.includes(410));
  });

  test('line 5666 releases 47 monsters through monster-only teleports', (t) => {
    if (!ready(t)) return;
    const tr = rm.triggers.find(x => x.line === 5666);
    assert.equal(tr.monsters.length, 47);
    assert.ok(tr.teleportsTo.length > 0);
  });
});
