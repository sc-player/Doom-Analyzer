// BL25 AC2: `query map pickups`, what a map places per region and kind.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { withSandbox } from '../helpers/sandbox.mjs';
import { mapWithOthers } from '../helpers/others-fixture.mjs';
import { assertShape } from '../helpers/json-shape.mjs';

const CLI = fileURLToPath(new URL('../../scripts/query.mjs', import.meta.url));
const MAP = 'strg/strg04';

function cli(sb, args) {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd: sb.root, env: { ...process.env, ...sb.env }, encoding: 'utf8', timeout: 30000 });
  return { code: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}
const json = r => JSON.parse(r.stdout);

const mapDir = sb => join(sb.paths.runs, 'strg', 'strg04', 'map');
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
function setup(t, opts = {}, mapOpts) {
  const sb = withSandbox(t, {});
  mapWithOthers(sb, mapOpts);
  fixture(sb, opts);
  return sb;
}

const COUNTS = [
  { region: 'exit', regionName: 'exit room', kind: 'ammo', count: 1, secret: 1 },
  { region: 'exit', regionName: 'exit room', kind: 'armor', count: 1, secret: 1 },
  { region: 'hall', regionName: 'hall', kind: 'health', count: 1, secret: 0 },
  { region: 'hall', regionName: 'hall', kind: 'key', count: 1, secret: 0 },
  { region: 'yard', regionName: 'yard', kind: 'weapon', count: 1, secret: 0 },
  { region: 'yard', regionName: 'yard', kind: 'ammo', count: 2, secret: 0 },
];

describe('map pickups (BL25 AC2)', () => {
  test('prints a table of region, kind, count and secret per region and kind', (t) => {
    const sb = setup(t);
    const r = cli(sb, [MAP, 'map', 'pickups']);
    assert.equal(r.code, 0, r.stderr);
    const lines = r.stdout.split(/\r?\n/).filter(l => l.trim());
    assert.equal(lines.length, 7);
    assert.match(lines[0], /region.*kind.*count.*secret/);
    assert.match(lines[1], /^exit room\s+ammo\s+1\s+1$/);
    assert.match(lines[6], /^yard\s+ammo\s+2\s+0$/);
  });

  test('--json carries rows and items', (t) => {
    const sb = setup(t);
    const r = cli(sb, [MAP, 'map', 'pickups', '--json']);
    assert.equal(r.code, 0, r.stderr);
    const out = json(r);
    assert.deepEqual(out.rows, COUNTS);
    assert.equal(out.items.length, 7);
    const armor = out.items.find(i => i.id === 6);
    assert.equal(armor.secret, true);
    assert.equal(armor.region, 'exit');
    assert.equal(armor.regionName, 'exit room');
    for (const id of [8, 9, 10]) assert.ok(!out.items.some(i => i.id === id), `id ${id} is not listed`);
  });

  test('--csv has a header and one row per region and kind', (t) => {
    const sb = setup(t);
    const r = cli(sb, [MAP, 'map', 'pickups', '--csv']);
    assert.equal(r.code, 0, r.stderr);
    const lines = r.stdout.split(/\r?\n/).filter(l => l.trim());
    assert.equal(lines[0], 'region,regionName,kind,count,secret');
    assert.equal(lines.length, 7);
    assert.ok(lines.includes('exit,exit room,ammo,1,1'));
  });

  test('map pickups --json is { rows, items }', (t) => {
    const sb = setup(t);
    assertShape(json(cli(sb, [MAP, 'map', 'pickups', '--json'])), { extras: ['items'], gone: ['regions'] }, 'map pickups');
  });

  test('an item in a sector with no region is listed with region null', (t) => {
    const sb = setup(t, {
      things: [...THINGS, thing(11, 'ammo', 4)],
    });
    const j = cli(sb, [MAP, 'map', 'pickups', '--json']);
    assert.equal(j.code, 0, j.stderr);
    const regions = json(j).rows;
    const last = regions[regions.length - 1];
    assert.equal(last.region, null);
    assert.equal(last.regionName, null);
    assert.equal(last.kind, 'ammo');
    const text = cli(sb, [MAP, 'map', 'pickups']);
    assert.equal(text.code, 0, text.stderr);
    assert.ok(text.stdout.split(/\r?\n/).some(l => /^-\s+ammo\s+1\s+0$/.test(l)), text.stdout);
  });

  test('a sector in two regions names both', (t) => {
    const sb = setup(t, { sectorRegions: { ...SECTOR_REGIONS, 2: ['hall', 'yard'] } });
    const r = cli(sb, [MAP, 'map', 'pickups', '--json']);
    assert.equal(r.code, 0, r.stderr);
    const item = json(r).items.find(i => i.id === 4);
    assert.equal(item.region, null);
    assert.equal(item.regionName, 'hall / yard');
  });

  // BL24 AC22: items carry the ids of their sector's regions; no name -> id lookup
  const setRegions = (sb, regions) => {
    const p = join(mapDir(sb), 'region-map.json');
    writeFileSync(p, JSON.stringify({ ...JSON.parse(readFileSync(p, 'utf8')), regions }));
  };

  test('items carry the ids of every region of their sector', (t) => {
    const sb = setup(t, { sectorRegions: { ...SECTOR_REGIONS, 2: ['hall', 'yard'] } });
    const out = json(cli(sb, [MAP, 'map', 'pickups', '--json']));
    const by = id => out.items.find(i => i.id === id);
    assert.deepEqual([by(4).regions, by(4).region, by(4).regionName], [['hall', 'yard'], null, 'hall / yard']);
    assert.deepEqual([by(1).regions, by(1).region], [['yard'], 'yard']);
    assert.deepEqual(by(6).regions, ['exit']);
    for (const i of out.items) assert.ok(Array.isArray(i.regions), JSON.stringify(i));
    for (const r of out.rows) assert.equal('regions' in r, false);
  });

  test('a sector in no region has an empty regions list', (t) => {
    const sb = setup(t, { things: [...THINGS, thing(11, 'ammo', 4)] });
    const item = json(cli(sb, [MAP, 'map', 'pickups', '--json'])).items.find(i => i.id === 11);
    assert.deepEqual([item.regions, item.region, item.regionName], [[], null, null]);
  });

  test('a region named like two joined regions does not take their items', (t) => {
    const sb = setup(t, { things: [thing(1, 'ammo', 0), thing(2, 'ammo', 1), thing(3, 'ammo', 2)], sectorRegions: { 0: ['a', 'b'], 1: ['c'], 2: ['a'], 3: ['b'] } });
    setRegions(sb, [{ id: 'a', name: 'north' }, { id: 'b', name: 'south' }, { id: 'c', name: 'north / south' }]);
    const items = json(cli(sb, [MAP, 'map', 'pickups', '--json'])).items;
    const by = id => items.find(i => i.id === id);
    assert.deepEqual([by(1).region, by(1).regionName, by(1).regions], [null, 'north / south', ['a', 'b']]);
    assert.deepEqual([by(2).region, by(2).regionName, by(2).regions], ['c', 'north / south', ['c']]);
    assert.equal(by(3).region, 'a');
  });

  test('two regions with one name keep their own ids on the items', (t) => {
    const sb = setup(t, { things: [thing(1, 'ammo', 0), thing(2, 'ammo', 1)], sectorRegions: { 0: ['r1'], 1: ['r2'] } });
    setRegions(sb, [{ id: 'r1', name: 'cave' }, { id: 'r2', name: 'cave' }]);
    const out = json(cli(sb, [MAP, 'map', 'pickups', '--json']));
    const by = id => out.items.find(i => i.id === id);
    assert.deepEqual([by(1).region, by(1).regionName], ['r1', 'cave']);
    assert.deepEqual([by(2).region, by(2).regionName], ['r2', 'cave']);
    assert.deepEqual(out.rows, [{ region: null, regionName: 'cave', kind: 'ammo', count: 2, secret: 0 }]);
    const text = cli(sb, [MAP, 'map', 'pickups']);
    assert.ok(text.stdout.split(/\r?\n/).some(l => /^cave\s+ammo\s+2\s+0$/.test(l)), text.stdout);
  });

  test('works for a map with no runs of the user\'s and no PB', (t) => {
    const sb = setup(t, {}, { user: false });
    const r = cli(sb, [MAP, 'map', 'pickups', '--json']);
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(json(r).rows, COUNTS);
  });

  test('works with only map files, no index or runs', (t) => {
    const sb = withSandbox(t, {});
    fixture(sb);
    const r = cli(sb, [MAP, 'map', 'pickups']);
    assert.equal(r.code, 0, r.stderr);
  });

  test('no region-map.json is the regions.mjs error', (t) => {
    const sb = setup(t);
    rmSync(join(mapDir(sb), 'region-map.json'));
    const r = cli(sb, [MAP, 'map', 'pickups']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /no regions for this map.*scripts\/regions\.mjs/);
    assert.doesNotMatch(r.stderr, /unknown command/);
    assert.equal(r.stdout, '');
  });

  test('no things.json fails clearly', (t) => {
    const sb = setup(t);
    rmSync(join(mapDir(sb), 'things.json'));
    const r = cli(sb, [MAP, 'map', 'pickups']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /no map data/);
  });

  test('sectors.json missing: nothing is secret (no failure)', (t) => {
    const sb = setup(t);
    rmSync(join(mapDir(sb), 'sectors.json'));
    const r = cli(sb, [MAP, 'map', 'pickups', '--json']);
    assert.equal(r.code, 0, r.stderr);
    const out = json(r);
    assert.ok(out.rows.length > 0);
    assert.ok(out.rows.every(c => c.secret === 0));
    assert.ok(out.items.every(i => i.secret === false));
  });

  test('takes no --cat (BL24) and lists the same without it', (t) => {
    const sb = setup(t);
    const r = cli(sb, [MAP, 'map', 'pickups', '--json']);
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(json(r).rows, COUNTS);
  });

  test('--owner is refused with the map-level reason', (t) => {
    const sb = setup(t);
    const r = cli(sb, [MAP, 'map', 'pickups', '--owner', 'someplayer']);
    assert.equal(r.code, 1);
    assert.ok(r.stderr.includes('map pickups takes no --owner: the listing is map-level'), r.stderr);
    assert.equal(r.stdout, '');
  });

  test('usage text lists map pickups', (t) => {
    const sb = setup(t);
    const r = cli(sb, []);
    assert.ok((r.stdout + r.stderr).includes('map pickups'));
  });
});
