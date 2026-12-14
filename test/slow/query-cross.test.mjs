import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// BL25 AC9: the four cross commands (map pickups, stats pickups, stats ammo, routes deaths) on the real strg04 map data.
// Read only. Skips when the map data or traces are missing. Nothing depends on the number of runs.
const CLI = fileURLToPath(new URL('../../scripts/query.mjs', import.meta.url));
const MAP = fileURLToPath(new URL('../../data/runs/strg/strg04', import.meta.url));
const THINGS = join(MAP, 'map', 'things.json');
const KINDS = ['weapon', 'ammo', 'health', 'armor', 'powerup', 'key'];

const env = { ...process.env };
delete env.DRA_DATA_DIR;
const q = args => {
  const r = spawnSync(process.execPath, [CLI, 'strg/strg04', ...args, '--json'], { env, encoding: 'utf8', timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};
const ready = (t, ...files) => {
  const missing = files.filter(p => !existsSync(p));
  if (missing.length) { t.skip(`missing ${missing.join(', ')}`); return false; }
  return true;
};

describe('BL25: the cross commands on the real strg04 data', () => {
  test('map pickups: the counts add up to the placed items of things.json', (t) => {
    if (!ready(t, THINGS, join(MAP, 'map', 'region-map.json'))) return;
    const placed = JSON.parse(readFileSync(THINGS, 'utf8')).filter(x => KINDS.includes(x.category) && x.spawns !== false);
    const out = q(['map', 'pickups']);
    assert.equal(out.items.length, placed.length);
    assert.equal(out.rows.reduce((n, r) => n + r.count, 0), placed.length);
    assert.equal(out.rows.reduce((n, r) => n + r.secret, 0), out.items.filter(i => i.secret).length);
  });

  test('stats pickups: a row per placed pickup, none taken by more runs than there are', (t) => {
    if (!ready(t, THINGS, join(MAP, 'map', 'region-map.json'))) return;
    const out = q(['stats', 'pickups', '--cat', 'm']);
    const placed = q(['map', 'pickups']).items;
    assert.equal(out.rows.length, placed.length);
    assert.ok(out.runs > 0, 'no finished runs');
    for (const i of out.rows) {
      assert.ok(i.took >= 0 && i.took <= out.runs, `${i.name} ${i.id}: took ${i.took} of ${out.runs}`);
      assert.equal(i.medianTic === null, i.took === 0);
    }
  });

  test('stats ammo: every row is ordered and consistent (best <= median, runs <= finished runs)', (t) => {
    if (!ready(t, join(MAP, 'map', 'region-map.json'))) return;
    const out = q(['stats', 'ammo', '--cat', 'm']);
    assert.ok(out.rows.length > 0);
    let last = Infinity;
    for (const r of out.rows) {
      assert.ok(r.bestSpent <= r.medianSpent, `${r.name} ${r.ammo}: best ${r.bestSpent} > median ${r.medianSpent}`);
      assert.ok(r.runs <= out.runs);
      assert.ok(r.medianSpent <= last, 'rows run from the most spent down');
      last = r.medianSpent;
    }
  });

  test('routes deaths: finished counts match routes list, and an attempt count never exceeds the attempts of the map', (t) => {
    if (!ready(t, join(MAP, 'map', 'region-map.json'), join(MAP, 'fights.json'))) return;
    const deaths = q(['routes', 'deaths', '--cat', 'm']).rows;
    const list = q(['routes', 'list', '--cat', 'm']).rows;
    assert.equal(deaths.length, list.length);
    for (const r of list) {
      const d = deaths.find(x => x.id === r.id);
      assert.ok(d, `route ${r.id} missing`);
      assert.equal(d.finished, r.finished ? r.runs.length : 0, `finished on ${r.id}`);
      assert.ok(d.deaths + d.resets <= d.attempts, `deaths + resets over attempts on ${r.id}`);
    }
  });
});
