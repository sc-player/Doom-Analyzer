// BL24 AC18 + AC19: tic columns end in Tic / Tics and ammo columns in Spent / PickedUp / Held, in --json and --csv.
// The table of renames is test/helpers/field-names.mjs; text output keeps its display names.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { setup, addAttempt, json } from '../helpers/route-sandbox.mjs';
import { withSandbox } from '../helpers/sandbox.mjs';
import { mapWithOthers, runTrace, trace } from '../helpers/others-fixture.mjs';
import { RENAMES, AMMO_RENAMES, assertRenamed, assertNoBareTicNames, assertNoBareAmmoNames } from '../helpers/field-names.mjs';

const CLI = fileURLToPath(new URL('../../scripts/query.mjs', import.meta.url));

// the route sandbox with the user's record run (a medikit, kills, damage), the player's run and one more attempt
function fixture(t) {
  const s = setup(t, { record2: true });
  addAttempt(s.sb, 'st04m607', { t3: 20, t4: 95, end: 165 });
  addAttempt(s.sb, 'st04m608', { t3: 20, end: 120 });
  writeFileSync(join(s.md, 'runs', '0002.86_st04m602', 'trace.csv'),
    runTrace({ t3: 20, t4: 95, end: 100, medi: true, kills: [10, 12, 14, 16, 18], damage: [[30, 5]] }));
  writeFileSync(join(s.md, 'runs', 'someplayer_0002.00_st04m602', 'trace.csv'),
    runTrace({ t3: 20, t4: 95, end: 160, kills: [10, 11, 12, 13, 14] }));
  return s;
}

// the route sandbox where the player's st04m602 skips the hall (sector 1 -> 3): routes regions then has a block with two variants
function blocksFixture(t) {
  const s = fixture(t);
  const rows = [];
  for (let tic = 0; tic <= 160; tic++) rows.push({ tic, sector: tic < 20 ? 1 : 3 });
  rows.push({ tic: 160, type: 'line_use', sector: 3, detail: 'line=12;special=11;tag=0' });
  rows.push({ tic: 160, type: 'exit', sector: 3, detail: 'secret=0' });
  writeFileSync(join(s.md, 'runs', 'someplayer_0002.00_st04m602', 'trace.csv'), trace(rows));
  // the player's faster run takes the whole route (yard, hall, exit): the PB the other run is compared with
  writeFileSync(join(s.md, 'runs', 'someplayer_0002.50_st04m603', 'trace.csv'), runTrace({ t3: 20, t4: 50, end: 88 }));
  return s;
}

// the same map with the player's st04m603 trace carrying ammo columns
function ammoFixture(t) {
  const sb = withSandbox(t, {});
  mapWithOthers(sb, { ammo: true });
  const q = (...args) => {
    const r = spawnSync(process.execPath, [CLI, 'strg/strg04', ...args], { cwd: sb.root, env: { ...process.env, ...sb.env }, encoding: 'utf8', timeout: 30000 });
    return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
  };
  return { sb, q };
}

// command key -> arguments (before --json); where: which fixture runs it
const SANDBOX = {
  'map deaths': ['map', 'deaths'],
  'routes list': ['routes', 'list'],
  'stats regions': ['stats', 'regions'],
  'stats sections': ['stats', 'sections'],
  'stats sections --route': ['stats', 'sections', '--route', 'record'],
  'stats fights': ['stats', 'fights'],
  'stats attempts': ['stats', 'attempts'],
  'run compare': ['run', 'compare', '602', 'someplayer/st04m602'],
  'run compare --by regions': ['run', 'compare', '602', 'someplayer/st04m602', '--by', 'regions'],
  'run sectors': ['run', 'sectors', '602', 'someplayer/st04m602'],
  'run route': ['run', 'route', '602'],
  'run outline': ['run', 'outline', '602'],
};
// commands checked by the walker only (already final or no tic field)
const WALK_ONLY = {
  'map runs': ['map', 'runs'],
  'map attempts': ['map', 'attempts'],
  'routes deaths': ['routes', 'deaths'],
  'stats groups': ['stats', 'groups'],
  'run groups': ['run', 'groups', '602'],
  'run milestones': ['run', 'milestones', '602'],
};
// run on blocksFixture: the player's routes differ, so there are blocks with variants
const BLOCKS = { 'routes regions': ['routes', 'regions', '--owner', 'someplayer'] };
const AMMO_ARGS = ['run', 'ammo', 'someplayer/st04m603'];

const J = (s, args) => json(s.q(...args, '--cat', 'm', '--json'));
const firstLine = r => { assert.equal(r.status, 0, r.stderr); return r.stdout.split(/\r?\n/)[0]; };

describe('tic columns end in Tic or Tics (BL24 AC18)', () => {
  test('every renamed tic field appears under its new name and the old name is gone', async (t) => {
    const s = fixture(t);
    const a = ammoFixture(t);
    const b = blocksFixture(t);
    for (const [key, entry] of Object.entries(RENAMES)) {
      if (!['sandbox', 'sandbox-blocks', 'sandbox-ammo'].includes(entry.where)) continue;
      await t.test(key, () => {
        const out = entry.where === 'sandbox' ? J(s, SANDBOX[key]) : entry.where === 'sandbox-blocks' ? J(b, BLOCKS[key]) : json(a.q(...AMMO_ARGS, '--cat', 'm', '--json'));
        assertRenamed(out, key, entry);
        for (const r of entry.renames) assert.match(r.to, /(Tic|Tics)$/, `${key}: ${r.to}`);
      });
    }
  });

  test('no field with a tic-like bare name holds a number in any command\'s JSON', async (t) => {
    const s = fixture(t);
    const a = ammoFixture(t);
    for (const [key, args] of Object.entries({ ...SANDBOX, ...WALK_ONLY })) {
      await t.test(key, () => assertNoBareTicNames(J(s, args), key));
    }
    const b = blocksFixture(t);
    for (const [key, args] of Object.entries(BLOCKS)) await t.test(key, () => assertNoBareTicNames(J(b, args), key));
    await t.test('run ammo', () => assertNoBareTicNames(json(a.q(...AMMO_ARGS, '--cat', 'm', '--json')), 'run ammo'));
  });

  test('the run compare totals are aTics, bTics and deltaTics', (t) => {
    const s = fixture(t);
    const out = J(s, SANDBOX['run compare']);
    assert.deepEqual(out.total, { aTics: 100, bTics: 160, deltaTics: 60 });
    assert.deepEqual(Object.keys(out.rows[0].a).sort(), ['endTic', 'ids', 'startTic', 'tics']);
    assert.deepEqual({ startTic: out.rows[0].a.startTic, endTic: out.rows[0].a.endTic, tics: out.rows[0].a.tics }, { startTic: 0, endTic: 20, tics: 20 });
    assert.ok('deltaTics' in out.rows[0], 'rows[0].deltaTics');
    assert.ok('cumulativeTics' in out.rows[0], 'rows[0].cumulativeTics');
    assert.ok(!('delta' in out.rows[0]), 'rows[0].delta is gone');
  });

  test('stats sections pbRoute is pbTics, sumOfBestTics, lossTics', (t) => {
    const s = fixture(t);
    assert.deepEqual(J(s, SANDBOX['stats sections']).pbRoute, { pbTics: 100, sumOfBestTics: 100, lossTics: 0 });
  });

  test('csv columns holding raw tics use the new names', (t) => {
    const s = fixture(t);
    const head = args => firstLine(s.q(...args, '--cat', 'm', '--csv'));
    assert.equal(head(SANDBOX['map deaths']), 'region,regionName,attempts,deaths,resets,medianEndTic');
    assert.equal(head(SANDBOX['stats regions']), 'region,regionName,pbFirstTic,pbTics,bestTics,bestRun,pbKills,bestKills,medianTics,runs,lossTics,deaths,resets,context');
    assert.equal(head(SANDBOX['run sectors']), 'sector,region,regionName,aTic,bTic,deltaTics');
  });

  test('csv columns holding seconds keep their names', (t) => {
    const s = fixture(t);
    const a = ammoFixture(t);
    const head = args => firstLine(s.q(...args, '--cat', 'm', '--csv'));
    assert.equal(head(SANDBOX['routes list']), 'route,id,finished,attempts,best,furthest,fastest,owners,units');
    assert.equal(head(['routes', 'regions']), 'route,runs,best,sumOfBest,fastest,members');
    assert.equal(head(SANDBOX['stats sections']), 'from,to,runs,pbS,bestS,bestRun,kills pb/best,medianS,lossS,deaths,resets');
    assert.equal(head(SANDBOX['stats fights']), 'route,id,name,from,to,start,time');
    assert.equal(head(SANDBOX['stats attempts']), 'route,fight,entered,through,died,reset,best,median');
    assert.equal(head(SANDBOX['run compare']), 'kind,from,to,fromName,toName,st04m602,someplayer/st04m602,delta,cumulative,route,routeNames');
    assert.equal(head(SANDBOX['run route']), 'at,region,regionName,step,time');
    assert.equal(firstLine(a.q(...AMMO_ARGS, '--cat', 'm', '--csv')), 'at,region,regionName,time,bullets,shells,40mm,.223,weapons');
  });

  test('text output headers still use the old display names', (t) => {
    const s = fixture(t);
    const header = (args, first) => {
      const r = s.q(...args, '--cat', 'm');
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.split(/\r?\n/).find(l => l.startsWith(first)).trim().split(/\s{2,}/);
    };
    assert.deepEqual(header(SANDBOX['stats regions'], 'name'),
      ['name', 'pbFirstT', 'pbS', 'bestS', 'bestRun', 'kills pb/best', 'medianS', 'runs', 'lossS', 'deaths', 'resets', 'context']);
    assert.deepEqual(header(SANDBOX['map deaths'], 'name'), ['name', 'attempts', 'deaths', 'resets', 'killers', 'medianEndT']);
    assert.deepEqual(header(SANDBOX['stats attempts'], 'fight'), ['fight', 'entered', 'through', 'died', 'reset', 'best', 'median']);
  });
});

describe('ammo columns end in Spent, PickedUp or Held (BL24 AC19)', () => {
  test('run ammo holds heldEntry and heldExit per type, rows and total', (t) => {
    const a = ammoFixture(t);
    const out = json(a.q(...AMMO_ARGS, '--cat', 'm', '--json'));
    assertRenamed(out, 'run ammo', AMMO_RENAMES['run ammo']);
    const held = { clip: 50, shell: 0, misl: 0, cell: 0 };
    const zero = { clip: 0, shell: 0, misl: 0, cell: 0 };
    assert.deepEqual(out.rows[0].heldEntry, held);
    assert.deepEqual(out.rows[0].heldExit, held);
    assert.deepEqual(out.rows[0].spent, zero);
    assert.deepEqual(out.rows[0].pickedUp, zero);
    assert.ok(!('entry' in out.rows[0]) && !('exit' in out.rows[0]), 'rows[0] has no entry/exit');
    assert.deepEqual(out.total.heldEntry, held);
    assert.ok('heldExit' in out.total, 'total.heldExit');
    assert.ok(!('entry' in out.total), 'total.entry is gone');
  });

  test('run compare --by regions names the spent ammo ammoSpent', (t) => {
    const a = ammoFixture(t);
    const out = json(a.q('run', 'compare', 'someplayer/st04m603', 'someplayer/st04m602', '--by', 'regions', '--cat', 'm', '--json'));
    assertRenamed(out, 'run compare --by regions', AMMO_RENAMES['run compare --by regions']);
    assert.deepEqual(out.rows[0].a.ammoSpent, { clip: 0, shell: 0, misl: 0, cell: 0 });
    assert.equal(out.rows[0].b.ammoSpent, null);
    assert.ok(!('ammo' in out.rows[0].a) && !('ammo' in out.rows[0].b), 'no ammo key');
    assert.equal(out.rows[0].a.kills, 0);
    assert.equal(out.rows[0].a.damage, 0);
  });

  test('no ammo count carries a bare pb, best or median name', async (t) => {
    const a = ammoFixture(t);
    await t.test('run ammo', () => assertNoBareAmmoNames(json(a.q(...AMMO_ARGS, '--cat', 'm', '--json')), 'run ammo'));
    await t.test('run compare --by regions', () => {
      assertNoBareAmmoNames(json(a.q('run', 'compare', 'someplayer/st04m603', 'someplayer/st04m602', '--by', 'regions', '--cat', 'm', '--json')), 'run compare --by regions');
    });
  });
});
