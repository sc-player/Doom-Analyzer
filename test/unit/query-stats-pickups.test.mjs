// BL25 AC4: `query stats pickups`, how many of the owner's finished runs took each placed pickup, and when.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import { assertShape } from '../helpers/json-shape.mjs';
import { withSandbox } from '../helpers/sandbox.mjs';
import { mapWithOthers, trace } from '../helpers/others-fixture.mjs';
import { INDEX_COLUMNS, runFolderName } from '../../scripts/lib/category.mjs';
import { parseCsv, toCsv, formatTics } from '../../scripts/lib/demo.mjs';

const CLI = fileURLToPath(new URL('../../scripts/query.mjs', import.meta.url));
const MAP = 'strg/strg04';

function cli(sb, args) {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd: sb.root, env: { ...process.env, ...sb.env }, encoding: 'utf8', timeout: 30000 });
  return { code: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}
const json = r => JSON.parse(r.stdout);
const lines = r => r.stdout.split(/\r?\n/).filter(l => l.trim()).map(l => l.trim());

const baseDir = sb => join(sb.paths.runs, 'strg', 'strg04');
const mapDir = sb => join(baseDir(sb), 'map');
const thing = (id, category, sector, extra = {}) => ({ id, x: id * 10, y: id * 20, type: 2000 + id, name: `thing ${id}`, category, sector, spawns: true, ...extra });
const SECTOR_REGIONS = { 0: ['yard'], 1: ['yard'], 2: ['hall'], 3: ['exit'] };
const regionMapOf = (sb, sectorRegions = SECTOR_REGIONS) => {
  const p = join(mapDir(sb), 'region-map.json');
  let base = {};
  try { base = JSON.parse(readFileSync(p, 'utf8')); } catch { /* a bare sandbox */ }
  if (!base.regions) base.regions = [{ id: 'yard', name: 'yard' }, { id: 'hall', name: 'hall' }, { id: 'exit', name: 'exit room' }];
  return { ...base, sectorRegions };
};
const THINGS = [
  thing(1, 'weapon', 0), thing(2, 'ammo', 0), thing(3, 'ammo', 1), thing(4, 'health', 2), thing(5, 'key', 2),
  thing(6, 'armor', 3), thing(7, 'ammo', 3), thing(8, 'monster', 0), thing(9, 'marker', 0), thing(10, 'health', 2, { spawns: false }),
];
const SECTORS = [0, 1, 2, 3].map(id => ({ id, floor: 0, ceiling: 128, light: 160, special: id === 3 ? 9 : 0, tag: 0, secret: id === 3 }));

function fixture(sb, { things = THINGS, sectorRegions = SECTOR_REGIONS } = {}) {
  const md = mapDir(sb);
  mkdirSync(md, { recursive: true });
  const rm = regionMapOf(sb, sectorRegions);
  writeFileSync(join(md, 'things.json'), JSON.stringify(things));
  writeFileSync(join(md, 'sectors.json'), JSON.stringify(SECTORS));
  writeFileSync(join(md, 'region-map.json'), JSON.stringify(rm));
}

// a trace of tics 0..end in sector 1 with a pickup row per [tic, tx, ty]; finished: the exit switch and the exit at end
function pickTrace(end, picks, finished = true) {
  const rows = [];
  for (let t = 0; t <= end; t++) rows.push({ tic: t, sector: 1 });
  for (const [tic, tx, ty] of picks) rows.push({ tic, type: 'pickup', sector: 1, detail: `thing=SHOT;type=27;counted=1;tx=${tx};ty=${ty}` });
  if (finished) {
    rows.push({ tic: end, type: 'line_use', sector: 1, detail: 'line=12;special=11;tag=0' });
    rows.push({ tic: end, type: 'exit', sector: 1, detail: 'secret=0' });
  }
  return trace(rows.map((r, i) => ({ r, i })).sort((a, b) => a.r.tic - b.r.tic || a.i - b.i).map(x => x.r));
}

// a finished run of the user's: a clone of the first user row with a new file, time and tics, and its trace
function addUserRun(sb, file, time, timeTics, picks) {
  const bd = baseDir(sb);
  const rows = parseCsv(readFileSync(join(bd, 'index.csv'), 'utf8'));
  const user = rows.find(r => r.owner === '' && r.finished === 'true');
  rows.push({ ...user, file, time, timeTics: String(timeTics), tics: String(timeTics + 10), source: `strg/strg04/${file}` });
  writeFileSync(join(bd, 'index.csv'), toCsv(rows, INDEX_COLUMNS));
  const dir = join(bd, 'runs', runFolderName(time, file));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'trace.csv'), pickTrace(timeTics, picks));
}

const P = (id, tic) => [tic, id * 10, id * 20];
const DROP = [50, 999, 999];

// the user: R1 (st04m602, end 100), R2 (105), R3 (123); the player: st04m602 (160) and st04m603 (88)
function prep(sb, { user = true, others = true } = {}) {
  const bd = baseDir(sb);
  if (user) {
    writeFileSync(join(bd, 'runs', '0002.86_st04m602', 'trace.csv'),
      pickTrace(100, [P(1, 10), P(2, 12), P(4, 40), P(4, 60), DROP]));
    addUserRun(sb, 'st04m606.lmp', '0:03.00', 105, [P(1, 20), P(2, 18), P(4, 50)]);
    addUserRun(sb, 'st04m607.lmp', '0:03.50', 123, [P(1, 30), P(6, 90)]);
    // the user's attempt takes item 3: attempts never count
    writeFileSync(join(bd, 'attempts', 'st04m601.csv.gz'), gzipSync(pickTrace(45, [P(3, 30)], false)));
  }
  if (others) {
    writeFileSync(join(bd, 'runs', 'someplayer_0002.00_st04m602', 'trace.csv'), pickTrace(160, [P(1, 30), P(3, 50)]));
    writeFileSync(join(bd, 'runs', 'someplayer_0002.50_st04m603', 'trace.csv'), pickTrace(88, [P(3, 40)]));
  }
}

function setup(t, opts = {}, mapOpts = {}) {
  const sb = withSandbox(t, {});
  mapWithOthers(sb, mapOpts);
  fixture(sb, opts);
  prep(sb, mapOpts);
  return sb;
}
const run = (sb, ...args) => cli(sb, [MAP, 'stats', 'pickups', '--cat', 'm', ...args]);
const rowOf = (r, id) => lines(r).find(l => new RegExp(`^${id}\\s+thing ${id}\\s`).test(l));

const ORDER = [7, 6, 4, 5, 1, 2, 3];

describe('stats pickups (BL25 AC4)', () => {
  test('the table has one row per placed pickup with took/runs and median time', (t) => {
    const sb = setup(t);
    const r = run(sb);
    assert.equal(r.code, 0, r.stderr);
    const ls = lines(r);
    assert.match(ls[0], /^id\s+name\s+kind\s+region\s+secret\s+took\s+median$/);
    assert.equal(ls.length, 8);
    assert.deepEqual(ls.slice(1).map(l => Number(l.split(/\s+/)[0])), ORDER);
    assert.match(rowOf(r, 1), new RegExp(`^1\\s+thing 1\\s+weapon\\s+yard\\s+3/3\\s+${formatTics(20).replace('.', '\\.')}$`));
    assert.match(rowOf(r, 3), /^3\s+thing 3\s+ammo\s+yard\s+0\/3\s+-$/);
    assert.match(rowOf(r, 4), new RegExp(`^4\\s+thing 4\\s+health\\s+hall\\s+2/3\\s+${formatTics(45).replace('.', '\\.')}$`));
    assert.match(rowOf(r, 6), /^6\s+thing 6\s+armor\s+exit room\s+yes\s+1\/3\s+/);
  });

  test('skipped pickups show as took 0 and are not hidden', (t) => {
    const sb = setup(t);
    const r = run(sb);
    for (const id of [3, 5, 7]) assert.match(rowOf(r, id), /\s0\/3\s/, `item ${id}`);
  });

  test('--json carries runs and the full item rows', (t) => {
    const sb = setup(t);
    const r = run(sb, '--json');
    assert.equal(r.code, 0, r.stderr);
    const out = json(r);
    assertShape(out, { extras: ['runs'], gone: ['items'], min: 7 });
    assert.equal(out.runs, 3);
    assert.equal(out.rows.length, 7);
    const by = id => out.rows.find(i => i.id === id);
    assert.deepEqual(by(4), { id: 4, name: 'thing 4', kind: 'health', x: 40, y: 80, region: 'hall', regionName: 'hall', regions: ['hall'], secret: false, took: 2, runs: 3, medianTic: 45, firstTic: 40, lastTic: 50 });
    assert.equal(by(3).medianTic, null);
    assert.equal(by(6).secret, true);
  });

  test('--csv has the header and one row per item', (t) => {
    const sb = setup(t);
    const r = run(sb, '--csv');
    assert.equal(r.code, 0, r.stderr);
    const ls = r.stdout.split(/\r?\n/).filter(l => l.trim());
    assert.equal(ls[0], 'id,name,kind,region,regionName,secret,took,runs,medianTic,firstTic,lastTic');
    assert.equal(ls.length, 8);
    assert.ok(ls.includes('3,thing 3,ammo,yard,yard,false,0,3,,,'), r.stdout);
    assert.ok(ls.includes('4,thing 4,health,hall,hall,false,2,3,45,40,50'), r.stdout);
  });

  test('a drop at an unplaced position is not listed and does not change counts', (t) => {
    const sb = setup(t);
    const out = json(run(sb, '--json'));
    assert.ok(!out.rows.some(i => i.x === 999));
    assert.equal(out.rows.length, 7);
    assert.equal(out.rows.find(i => i.id === 2).took, 2);
  });

  test('attempts do not count', (t) => {
    const sb = setup(t);
    const out = json(run(sb, '--json'));
    assert.equal(out.rows.find(i => i.id === 3).took, 0);
  });

  test('a player\'s runs never change the user\'s rows', (t) => {
    const withPlayer = json(run(setup(t), '--json')).rows;
    const without = json(run(setup(t, {}, { others: false }), '--json')).rows;
    assert.deepEqual(withPlayer, without);
  });

  test('--owner counts only that player\'s finished runs', (t) => {
    const sb = setup(t);
    const r = run(sb, '--owner', 'someplayer', '--json');
    assert.equal(r.code, 0, r.stderr);
    const out = json(r);
    assert.equal(out.runs, 2);
    const by = id => out.rows.find(i => i.id === id);
    assert.equal(by(3).took, 2);
    assert.equal(by(3).runs, 2);
    assert.equal(by(1).took, 1);
    assert.equal(by(2).took, 0);
  });

  test('--owner player table shows the player\'s denominators', (t) => {
    const sb = setup(t);
    const r = run(sb, '--owner', 'someplayer');
    assert.equal(r.code, 0, r.stderr);
    assert.match(rowOf(r, 3), /\s2\/2\s/);
  });

  test('no finished run of the user prints the note and exits 0', (t) => {
    const sb = setup(t, {}, { user: false });
    const r = run(sb);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /no PB of yours.*pickups has nothing to show/);
    assert.doesNotMatch(r.stdout, /^id\s+name\s+kind/m);
  });

  test('no finished run, --json carries the note', (t) => {
    const sb = setup(t, {}, { user: false });
    const r = run(sb, '--json');
    assert.equal(r.code, 0, r.stderr);
    const out = json(r);
    assertShape(out, { min: 0, extras: ['note', 'runs'] });
    assert.equal(typeof out.note, 'string');
    assert.equal(out.runs, 0);
    assert.deepEqual(out.rows, []);
  });

  test('a player with no finished run: the owner note', (t) => {
    const sb = setup(t, {}, { others: false });
    const r = run(sb, '--owner', 'someplayer');
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /no finished run of someplayer in this category/);
  });

  test('a category with no runs prints the note', (t) => {
    const sb = setup(t);
    const r = cli(sb, [MAP, 'stats', 'pickups', '--cat', 'o']);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /no PB of yours.*pickups has nothing to show/);
  });

  test('no region-map is the regions.mjs error', (t) => {
    const sb = setup(t);
    rmSync(join(mapDir(sb), 'region-map.json'));
    const r = run(sb);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /no regions for this map.*scripts\/regions\.mjs/);
    assert.equal(r.stdout, '');
  });

  test('a sector in no region lists region null', (t) => {
    const sb = setup(t, { things: [...THINGS, thing(11, 'ammo', 4)] });
    const j = run(sb, '--json');
    assert.equal(j.code, 0, j.stderr);
    const items = json(j).rows;
    assert.equal(items[items.length - 1].id, 11);
    assert.equal(items[items.length - 1].region, null);
    assert.equal(items[items.length - 1].regionName, null);
    const text = run(sb);
    assert.equal(text.code, 0, text.stderr);
    assert.match(rowOf(text, 11), /^11\s+thing 11\s+ammo\s+-\s+0\/3\s+-$/);
    const ls = lines(text);
    assert.ok(/^11\s/.test(ls[ls.length - 1]), 'sorted last');
  });

  // BL24 AC22: rows carry the ids of their sector's regions; no name -> id lookup
  const setRegions = (sb, regions) => {
    const p = join(mapDir(sb), 'region-map.json');
    writeFileSync(p, JSON.stringify({ ...JSON.parse(readFileSync(p, 'utf8')), regions }));
  };

  test('rows carry regions: the ids of the sector\'s regions', (t) => {
    const two = json(run(setup(t, { sectorRegions: { ...SECTOR_REGIONS, 2: ['hall', 'yard'] } }), '--json')).rows.find(i => i.id === 4);
    assert.deepEqual([two.region, two.regionName, two.regions], [null, 'hall / yard', ['hall', 'yard']]);
    const none = json(run(setup(t, { things: [...THINGS, thing(11, 'ammo', 4)] }), '--json')).rows.find(i => i.id === 11);
    assert.deepEqual(none.regions, []);
  });

  test('a region named like two joined regions does not take their items', (t) => {
    const sb = setup(t, { things: [thing(1, 'ammo', 0), thing(2, 'ammo', 1), thing(3, 'ammo', 2)], sectorRegions: { 0: ['a', 'b'], 1: ['c'], 2: ['a'], 3: ['b'] } });
    setRegions(sb, [{ id: 'a', name: 'north' }, { id: 'b', name: 'south' }, { id: 'c', name: 'north / south' }]);
    const rows = json(run(sb, '--json')).rows;
    const by = id => rows.find(i => i.id === id);
    assert.deepEqual([by(1).region, by(1).regionName, by(1).regions], [null, 'north / south', ['a', 'b']]);
    assert.deepEqual([by(2).region, by(2).regionName, by(2).regions], ['c', 'north / south', ['c']]);
    assert.equal(by(3).region, 'a');
  });

  test('usage text lists stats pickups', (t) => {
    const sb = setup(t);
    const r = cli(sb, []);
    assert.ok((r.stdout + r.stderr).includes('stats pickups'));
  });

  test('--owner accepts a player name and refuses a bad one', (t) => {
    const sb = setup(t);
    const r = run(sb, '--owner', 'Bad_Name');
    assert.equal(r.code, 1);
    assert.match(r.stderr, /--owner: a player name/);
    assert.equal(r.stdout, '');
  });
});
