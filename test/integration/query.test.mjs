import { describe, test, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// BL6 AC8: the query CLI on the real strg04 map data (data/runs/strg/strg04, built by category.mjs; traces are not tracked,
// so this skips when they are missing). Read only: data/ must be unchanged. Known answers (fixed runs; the folder grows,
// so nothing here depends on the number of runs): 189 finishes at tic 12,955; between secret 2 (secret:103) and the
// blue key 239 is 471 tics (13.46 s) faster than 189.
const CLI = fileURLToPath(new URL('../../scripts/query.mjs', import.meta.url));
const MAP = fileURLToPath(new URL('../../data/runs/strg/strg04', import.meta.url));
const T189 = join(MAP, 'runs', '0610.17_strg04m-00189', 'trace.csv');
const T239 = join(MAP, 'runs', '0612.11_strg04m-00239', 'trace.csv');

const env = { ...process.env };
delete env.DRA_DATA_DIR;
const q = args => {
  const r = spawnSync(process.execPath, [CLI, 'strg/strg04', ...args, '--json'], { env, encoding: 'utf8', timeout: 60000 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};
function mtimes(dir, out = new Map()) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) mtimes(p, out); else out.set(p, statSync(p).mtimeMs);
  }
  return out;
}

describe('BL6: query CLI on the real strg04 runs', () => {
  const missing = [T189, T239].filter(p => !existsSync(p));
  const ready = t => { if (missing.length) { t.skip(`missing ${missing.join(', ')}`); return false; } return true; };
  let before189;
  before(() => { if (!missing.length) before189 = mtimes(MAP); });

  // the PB moved from 189 (6:10.17) to 01114 (6:02.94, a record) on 2026-12-01, on a new route
  test('01114 is the strg04m PB; 189 milestones end with the exit at tic 12,955', (t) => {
    if (!ready(t)) return;
    const runs = q(['map', 'runs', '--cat', 'm']);
    assert.deepEqual(runs.rows.filter(r => r.pb).map(r => r.name), ['strg04m-01114']);
    const ms = q(['run', 'milestones', '189', '--cat', 'm']);
    // (with region-map.json present each milestone also names its region)
    const { id, tic, kind, label } = ms.rows.at(-1);
    assert.deepEqual({ id, tic, kind, label }, { id: 'exit', tic: 12955, kind: 'exit', label: 'exit' });
    for (const id of ['secret:73', 'secret:103', 'secret:591', 'key:blue-card', 'key:red-card']) {
      assert.ok(ms.rows.some(m => m.id === id), `${id} missing`);
    }
  });

  test('compare: 239 is 13.46 s faster than 189 from secret 2 to the blue key', (t) => {
    if (!ready(t)) return;
    const c = q(['run', 'compare', '189', '239', '--cat', 'm']);
    const s = c.rows.find(x => x.from === 'secret:103' && x.to === 'key:blue-card');
    assert.ok(s, 'no secret:103 -> key:blue-card segment');
    assert.deepEqual([s.kind, s.a.tics, s.b.tics, s.deltaTics], ['same', 3376, 2905, -471]);
    assert.deepEqual(c.total, { aTics: 12955, bTics: 13023, deltaTics: 68 });
  });

  test('sections and routes include the PB route; data/ is unchanged', (t) => {
    if (!ready(t)) return;
    const s = q(['stats', 'sections', '--cat', 'm']);
    assert.equal(s.pbRoute.pbTics, 12702);
    const sec = s.rows.find(x => x.from === 'secret:103' && x.to === 'key:blue-card');
    assert.deepEqual([sec.pbTics, sec.onPbRoute], [3377, true]);     // no switch between them since repeatable lifts left the milestones
    assert.ok(sec.bestTics <= 2905, `best ${sec.bestTics}`);
    const r = q(['routes', 'list', '--cat', 'm']);
    assert.ok(r.rows.some(x => x.runs.includes('strg04m-00189')));
    assert.deepEqual(mtimes(MAP), before189);
  });
});

// BL7+BL8 AC6: routes by region and deaths per region on the real strg04 data (needs map/region-map.json from
// scripts/regions.mjs and the retraced attempts.csv). Fixed facts only: strg04m-00004 dies at tic 937 to an imp's fireball
// (TROO / BAL1) at (148.41, 303.94); 189 starts in the start region and ends in the exit region.
const RM = join(MAP, 'map', 'region-map.json');
const ATT = join(MAP, 'attempts.csv');

describe('BL7+BL8: routes and deaths by region on the real strg04 data', () => {
  const missing = [T189, RM, ATT].filter(p => !existsSync(p));
  const ready = t => { if (missing.length) { t.skip(`missing ${missing.join(', ')}`); return false; } return true; };

  test('attempts.csv records where strg04m-00004 died', (t) => {
    if (!ready(t)) return;
    const row = readFileSync(ATT, 'utf8').split(/\r?\n/).find(l => l.startsWith('strg04m-00004.lmp,'));
    assert.ok(row, 'no strg04m-00004 row');
    const f = row.split(',');
    assert.deepEqual(f.slice(11, 15), ['937', 'TROO', 'BAL1', '9']);
    assert.deepEqual(f.slice(17, 19), ['148.41', '303.94']);
  });

  test('route 189 starts in the start region and ends in the exit region; its route group includes it at 12,955', (t) => {
    if (!ready(t)) return;
    const r = q(['run', 'route', '189', '--cat', 'm']);
    assert.equal(r.rows[0].region, 'start');
    assert.equal(r.rows.at(-1).region, 'exit:5874');
    const g = q(['routes', 'regions', '--cat', 'm']);
    const mine = g.rows.find(x => x.runs.includes('strg04m-00189'));
    assert.equal(mine.bestTics, 12955);
    assert.ok(mine.sumOfBestTics <= mine.bestTics);
  });

  // user, 2026-12-06: regions come from the map alone; time outside them points at the side check
  test('attempts that entered areas outside every region get a note pointing at regions.mjs --check-runs', (t) => {
    if (!ready(t)) return;
    const r = spawnSync(process.execPath, [CLI, 'strg/strg04', 'stats', 'regions', '--cat', 'm', '--json'], { env, encoding: 'utf8', timeout: 120000 });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /note: \d+ runs entered areas outside every region .*regions\.mjs strg\/strg04 --check-runs/);
    const f = spawnSync(process.execPath, [CLI, 'strg/strg04', 'stats', 'regions', '--cat', 'm', '--finished', '--json'], { env, encoding: 'utf8', timeout: 60000 });
    assert.doesNotMatch(f.stderr, /note:/);
  });

  test('deaths: every region row names its region and adds up', (t) => {
    if (!ready(t)) return;
    const rows = q(['map', 'deaths', '--cat', 'm']).rows;
    assert.ok(rows.length > 5);
    for (const r of rows) {
      assert.equal(r.attempts, r.deaths + r.resets, JSON.stringify(r));
      if (r.region != null) assert.ok(r.regionName, JSON.stringify(r));
    }
  });
});

// BL16 step 2: ammo across the route on the real 189 trace. Only checks that hold whichever ammo column holds what (the
// misl/cell columns are fixed in the fork and retraced separately): visits chain, every type balances, the 737 fire
// rows and 12,956 tic rows are all counted once.
describe('BL16: ammo on the real strg04 runs', () => {
  const missing = [T189, T239].filter(p => !existsSync(p));
  const ready = t => { if (missing.length) { t.skip(`missing ${missing.join(', ')}`); return false; } return true; };
  const sum = o => Object.values(o).reduce((s, n) => s + n, 0);

  test('ammo 189: visits chain, ammo balances per type, every fire and tic row counted once', (t) => {
    if (!ready(t)) return;
    const a = q(['run', 'ammo', '189', '--cat', 'm']);
    assert.equal(a.rows[0].enterTic, 0);
    for (let i = 1; i < a.rows.length; i++) {
      assert.deepEqual(a.rows[i - 1].heldExit, a.rows[i].heldEntry, `visit ${i}`);
      assert.equal(a.rows[i - 1].endTic, a.rows[i].enterTic);
    }
    for (const k of ['clip', 'shell', 'misl', 'cell']) {
      assert.equal(a.total.heldEntry[k] + a.total.pickedUp[k] - a.total.spent[k], a.total.heldExit[k], k);
      assert.equal(a.rows.reduce((s, v) => s + v.spent[k], 0), a.total.spent[k], `${k} spent per visit adds up`);
    }
    assert.equal(a.total.heldEntry.clip, 42);
    assert.equal(sum(a.total.fires), 737);
    assert.equal(sum(a.total.weaponTics), 12956);
    assert.equal(a.rows.reduce((s, v) => s + sum(v.fires), 0), 737);
  });

  test('compare 189 239 --by regions: ammo spent on both sides of every stretch', (t) => {
    if (!ready(t)) return;
    const c = q(['run', 'compare', '189', '239', '--by', 'regions', '--cat', 'm']);
    for (const s of c.rows) for (const side of [s.a, s.b]) assert.deepEqual(Object.keys(side.ammoSpent), ['clip', 'shell', 'misl', 'cell']);
    assert.ok(c.rows.some(s => s.a.ammoSpent.clip > 100), 'no stretch where 189 spends 100+ bullets');
  });
});

// BL14: herding on the real strg04 runs (region names from the 2026-12-05 redo). The two cacodemons that start in the
// north-east water trench (things 710, 711):
// 189 (the PB) rockets 711 on the way to the blue key (3:18.43) and herds 710 into the final fight (5:38.94); 239
// kills both in the trench about a second apart (3:09.63, 3:10.69), so neither is a stray there.
describe('BL14: herding on the real strg04 runs', () => {
  const missing = [T189, T239].filter(p => !existsSync(p));
  const ready = t => { if (missing.length) { t.skip(`missing ${missing.join(', ')}`); return false; } return true; };

  test('189: both trench cacos are herded strays, killed by splash; closet monsters never are', (t) => {
    if (!ready(t)) return;
    const h = q(['run', 'herding', '189', '--cat', 'm']);
    assert.equal(h.summary.kills, 224);
    const strays = h.strayKills.map(s => ({ ...s, fight: h.rows[s.fight - 1].regionName }));
    const caco = id => strays.find(s => s.id === id);
    assert.deepEqual([caco(711).tic, caco(711).fromRegionName, caco(711).fight, caco(711).blow.kind],
      [6945, 'north-east water trench', 'north gorge', 'projectile']);
    assert.deepEqual([caco(710).tic, caco(710).fromRegionName, caco(710).fight, caco(710).blow.inflictor], [11863, 'north-east water trench', 'final arena', 'MISL']);
    for (const s of strays) assert.ok(s.fromRegion && s.toRegion && s.fromRegion !== s.toRegion && s.moved >= 256 && s.share.direct < 0.5, JSON.stringify(s));
    assert.equal(h.summary.strays, strays.length);
  });

  test('herding --all --things 710,711: 239 kills both in the trench within 2 s; the text shows at most 6 regions + other', (t) => {
    if (!ready(t)) return;
    // finished runs only: with attempts as runs, 927 more (and over the time limit while the suite runs in parallel)
    const x = q(['stats', 'herding', '--things', '710,711', '--cat', 'm', '--finished']);
    const r239 = x.things.filter(k => k.run === 'strg04m-00239');
    assert.deepEqual(r239.map(k => [k.id, k.toRegionName, k.stray]), [[710, 'north-east water trench', false], [711, 'north-east water trench', false]]);
    assert.ok(Math.abs(r239[0].tic - r239[1].tic) <= 70);
    assert.equal(x.runs[0].run, 'strg04m-01114');   // fastest first: the record since 2026-12-01
    const r = spawnSync(process.execPath, [CLI, 'strg/strg04', 'stats', 'herding', '--cat', 'm', '--finished'], { env, encoding: 'utf8', timeout: 60000 });
    assert.equal(r.status, 0, r.stderr);
    const header = r.stdout.split(/\r?\n/).find(l => l.startsWith('run '));
    assert.ok(x.regions.length > 6);
    assert.match(header, /^run\s+time\s+strays\s+.*\s+other$/);
    assert.equal(header.split(/\s{2,}/).length, 3 + 6 + 1, header);
  });
});
