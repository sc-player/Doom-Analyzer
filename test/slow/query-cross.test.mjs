import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertNoBareTicNames } from '../helpers/field-names.mjs';

// BL25 AC9: the four cross commands (map pickups, stats pickups, stats ammo, routes deaths) on the real strg04 map data.
// Read only. Skips when the map data or traces are missing. Nothing depends on the number of runs.
const CLI = fileURLToPath(new URL('../../scripts/query.mjs', import.meta.url));
const MAP = fileURLToPath(new URL('../../data/runs/strg/strg04', import.meta.url));
const THINGS = join(MAP, 'map', 'things.json');
const KINDS = ['weapon', 'ammo', 'health', 'armor', 'powerup', 'key'];

const env = { ...process.env };
delete env.DRA_DATA_DIR;
const q = args => {
  const r = spawnSync(process.execPath, [CLI, 'strg/strg04', ...args, '--json'], { env, encoding: 'utf8', timeout: 120000, maxBuffer: 256 * 1024 * 1024 });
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

// BL24 AC20: the JSON contract of the query commands on the real strg04 data (the commands of output/bl24-baseline/after.sh).
// `<run>` is the first finished run of `map runs --cat m`, never a fixed name.
const COMMANDS = [
  'map runs --cat m', 'map pickups', 'map weapons', 'map regions', 'map deaths --cat m', 'map attempts --cat m',
  'routes list --cat m', 'routes regions --cat m', 'routes list --match <run> --cat m', 'routes deaths --cat m',
  'stats sections --cat m', 'stats bursts --cat m', 'stats regions --cat m', 'stats groups --cat m',
  'stats herding --cat m', 'stats weapons --cat m', 'stats fights --cat m', 'stats attempts --cat m',
  'stats brief --cat m', 'stats brief', 'stats pickups --cat m', 'stats ammo --cat m',
  'run milestones <run> --cat m', 'run compare <run> --cat m', 'run compare <run> --by regions --cat m',
  'run pickups <run> --cat m', 'run sectors <run> --cat m', 'run route <run> --cat m', 'run groups <run> --cat m',
  'run ammo <run> --cat m', 'run herding <run> --cat m', 'run weapons <run> --cat m', 'run outline <run> --cat m',
];
const REGION_COMMANDS = ['map pickups', 'stats pickups --cat m', 'stats regions --cat m', 'stats ammo --cat m',
  'map deaths --cat m', 'run milestones <run> --cat m', 'run sectors <run> --cat m', 'run route <run> --cat m',
  'run ammo <run> --cat m', 'stats bursts --cat m'];

// every object at any depth that has a `region` key
const withRegion = (v, out = []) => {
  if (Array.isArray(v)) v.forEach(x => withRegion(x, out));
  else if (v && typeof v === 'object') {
    if ('region' in v) out.push(v);
    Object.values(v).forEach(x => withRegion(x, out));
  }
  return out;
};

describe('BL24: the JSON contract on the real strg04 data', () => {
  let cache = null;
  const outputs = () => {
    if (cache) return cache;
    const run = q(['map', 'runs', '--cat', 'm']).rows.find(r => r.end === 'exit')?.name;
    assert.ok(run, 'no finished run in map runs --cat m');
    cache = { run, out: new Map() };
    return cache;
  };
  const get = cmd => {
    const c = outputs();
    if (!c.out.has(cmd)) c.out.set(cmd, q(cmd.replace('<run>', c.run).split(' ')));
    return c.out.get(cmd);
  };
  const ok = t => ready(t, join(MAP, 'map', 'region-map.json'), join(MAP, 'fights.json'));

  test('every command exits 0 and its JSON is an object with a rows array', (t) => {
    if (!ok(t)) return;
    for (const cmd of COMMANDS) {
      const out = get(cmd);
      assert.ok(out && typeof out === 'object' && !Array.isArray(out), `${cmd}: not an object`);
      assert.ok(Array.isArray(out.rows), `${cmd}: rows is not an array`);
    }
  });

  test('every region is null or a region id of map regions, and regionName is that region\'s name', (t) => {
    if (!ok(t)) return;
    const names = new Map(get('map regions').rows.map(r => [r.id, r.name]));
    let seen = 0;
    for (const cmd of REGION_COMMANDS) {
      const found = withRegion(get(cmd));
      for (const o of found) {
        if (o.region === null) continue;
        seen++;
        assert.ok(names.has(o.region), `${cmd}: region ${JSON.stringify(o.region)} is not in map regions`);
        assert.equal(o.regionName, names.get(o.region), `${cmd}: regionName of ${o.region}`);
      }
    }
    assert.ok(seen > 0, 'no region value found at all');
  });

  test('routes list attempts equal routes deaths attempts per route, and the deaths total ties to the rows', (t) => {
    if (!ok(t)) return;
    const list = get('routes list --cat m').rows;
    const deaths = get('routes deaths --cat m');
    assert.equal(deaths.rows.length, list.length);
    for (const r of list) {
      const d = deaths.rows.find(x => x.id === r.id);
      assert.ok(d, `route ${r.id} missing from routes deaths`);
      assert.equal(d.attempts, r.attempts.length, `attempts on ${r.id}`);
    }
    const sum = k => deaths.rows.reduce((n, r) => n + r[k], 0);
    assert.equal(deaths.total.finished, sum('finished'));
    assert.ok(deaths.total.deaths + deaths.total.resets <= deaths.total.attempts);
    assert.ok(deaths.total.attempts <= sum('attempts'), 'an attempt is counted once in the total');
  });

  // BL27: an attempt with no completed unit is on no route, in routes list and in stats attempts alike
  test('stats attempts and routes list agree per route and on the attempts on no route, for every category and owner', (t) => {
    if (!ok(t)) return;
    const check = (extra, label) => {
      const list = get(`routes list ${extra}`), sa = get(`stats attempts ${extra}`);
      assert.deepEqual(sa.routes.map(r => r.id).sort(), list.rows.map(r => r.id).sort(), `${label}: route ids`);
      for (const r of list.rows) {
        const names = sa.attempts.filter(a => a.routes.includes(r.id)).map(a => a.name).sort();
        assert.deepEqual(names, [...r.attempts].sort(), `${label}: attempts on ${r.id}`);
        assert.equal(sa.routes.find(x => x.id === r.id).attempts, r.attempts.length, `${label}: count on ${r.id}`);
      }
      assert.deepEqual(sa.attempts.filter(a => !a.routes.length).map(a => a.name).sort(), [...list.none].sort(), `${label}: on no route`);
      assert.equal(sa.summary.noRoute, list.none.length, `${label}: noRoute`);
      return list;
    };
    for (const cat of ['m', 'o', 'os']) {
      const list = check(`--cat ${cat}`, cat);
      const owners = new Set(list.rows.flatMap(r => r.owners || []).filter(Boolean));
      for (const p of owners) check(`--cat ${cat} --owner ${p}`, `${cat} owner ${p}`);
    }
  });

  test('no row of any command has a number under a bare tic name', (t) => {
    if (!ok(t)) return;
    for (const cmd of COMMANDS) assertNoBareTicNames(get(cmd), cmd);
  });
});
