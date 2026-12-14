// BL25 AC5: ammoStats, the per-region ammo statistics over runs (scripts/lib/ammostats.mjs). Pure: visits as ammoByVisit gives them.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

const load = () => import('../../scripts/lib/ammostats.mjs');

const A = (clip = 0, shell = 0, misl = 0, cell = 0) => ({ clip, shell, misl, cell });
const visit = (region, entry, spent, pickedUp) => ({ region, entry, spent, pickedUp });
const run = (name, visits) => ({ run: name, visits });

// run a (the PB): yard 12 spent, hall 5, attic 6 shells; run b visits the yard twice (4 + 6 spent, 10 picked up in the
// second visit, held 40 at its first entry); run c: yard 24 clip and 2 shells, hall 7 spent and 3 picked up
const fixture = () => [
  run('a', [
    visit('yard', A(50), A(12), A(0)),
    visit('hall', A(30), A(5), A(0)),
    visit('attic', A(0, 10), A(0, 6), A(0)),
  ]),
  run('b', [
    visit('yard', A(40), A(4), A(0)),
    visit('yard', A(36), A(6), A(10)),
  ]),
  run('c', [
    visit('yard', A(50, 8), A(24, 2), A(0)),
    visit('hall', A(25), A(7), A(3)),
  ]),
];
const row = (rows, region, key) => rows.find(r => r.region === region && r.key === key);

describe('ammoStats (BL25 AC5)', () => {
  test('ammoStats gives one row per region and ammo key that saw any spending or pickup', async () => {
    const { ammoStats } = await load();
    const rows = ammoStats(fixture(), 'a');
    assert.deepEqual(rows.map(r => [r.region, r.key]), [['yard', 'clip'], ['attic', 'shell'], ['hall', 'clip'], ['yard', 'shell']]);
  });

  test('ammoStats adds a region visited twice in a run into one run', async () => {
    const { ammoStats } = await load();
    const r = row(ammoStats(fixture(), 'a'), 'yard', 'clip');
    assert.equal(r.runs, 3);
    assert.equal(r.bestSpent, 10);
    assert.equal(r.medianPickedUp, 0);
  });

  test('ammoStats takes bestSpent as lowest spent and medianSpent as the median of spent', async () => {
    const { ammoStats } = await load();
    const rows = ammoStats(fixture(), 'a');
    const yard = row(rows, 'yard', 'clip'), hall = row(rows, 'hall', 'clip');
    assert.equal(yard.bestSpent, 10);
    assert.equal(yard.medianSpent, 12);
    assert.equal(hall.bestSpent, 5);
    assert.equal(hall.medianSpent, 6);
  });

  test('ammoStats takes medianPickedUp as the median of per-run picked up, mean of two in an even count', async () => {
    const { ammoStats } = await load();
    const hall = row(ammoStats(fixture(), 'a'), 'hall', 'clip');
    assert.equal(hall.medianPickedUp, 1.5);
    assert.equal(hall.runs, 2);
  });

  test('ammoStats gives the PB run\'s spent, picked up and held at entry', async () => {
    const { ammoStats } = await load();
    const rows = ammoStats(fixture(), 'a');
    const pbOf = r => ({ spent: r.pbSpent, pickedUp: r.pbPickedUp, held: r.pbHeld });
    assert.deepEqual(pbOf(row(rows, 'yard', 'clip')), { spent: 12, pickedUp: 0, held: 50 });
    assert.deepEqual(pbOf(row(rows, 'attic', 'shell')), { spent: 6, pickedUp: 0, held: 10 });
    const b = ammoStats(fixture(), 'b');
    assert.deepEqual(pbOf(row(b, 'yard', 'clip')), { spent: 10, pickedUp: 10, held: 40 });
  });

  test('ammoStats gives null pb fields where the PB run did not visit the region', async () => {
    const { ammoStats } = await load();
    const rows = ammoStats(fixture(), 'b');
    const hall = row(rows, 'hall', 'clip'), attic = row(rows, 'attic', 'shell');
    for (const r of [hall, attic]) assert.deepEqual([r.pbSpent, r.pbPickedUp, r.pbHeld], [null, null, null]);
    assert.equal(hall.bestSpent, 5);
    assert.equal(hall.medianSpent, 6);
    assert.equal(hall.runs, 2);
    assert.equal(attic.bestSpent, 6);
  });

  test('ammoStats gives null pb fields for every row when the PB name is unknown or missing', async () => {
    const { ammoStats } = await load();
    for (const name of ['zzz', undefined]) {
      const rows = ammoStats(fixture(), name);
      assert.equal(rows.length, 4);
      assert.ok(rows.every(r => r.pbSpent === null && r.pbPickedUp === null && r.pbHeld === null), String(name));
    }
  });

  test('ammoStats leaves out a region no run visited and all-zero ammo types', async () => {
    const { ammoStats } = await load();
    const rows = ammoStats(fixture(), 'a');
    assert.deepEqual([...new Set(rows.map(r => r.region))].sort(), ['attic', 'hall', 'yard']);
    assert.ok(!rows.some(r => r.key === 'misl' || r.key === 'cell'));
    assert.equal(row(rows, 'hall', 'shell'), undefined);
    assert.equal(row(rows, 'attic', 'clip'), undefined);
  });

  test('ammoStats with no runs gives an empty list', async () => {
    const { ammoStats } = await load();
    assert.deepEqual(ammoStats([], 'a'), []);
  });

  test('ammoStats does not change its input', async () => {
    const { ammoStats } = await load();
    const input = fixture();
    const before = structuredClone(input);
    ammoStats(input, 'a');
    assert.deepEqual(input, before);
  });

  test('ammoStats with one run gives bestSpent and medianSpent equal', async () => {
    const { ammoStats } = await load();
    const r = row(ammoStats([fixture()[0]], 'a'), 'yard', 'clip');
    assert.equal(r.bestSpent, 12);
    assert.equal(r.medianSpent, 12);
    assert.equal(r.runs, 1);
  });

  test('ammoStats rows have exactly the keys region, key, pbSpent, pbPickedUp, pbHeld, bestSpent, medianSpent, medianPickedUp, runs', async () => {
    const { ammoStats } = await load();
    const r = ammoStats(fixture(), 'a')[0];
    assert.deepEqual(Object.keys(r).sort(), ['bestSpent', 'key', 'medianPickedUp', 'medianSpent', 'pbHeld', 'pbPickedUp', 'pbSpent', 'region', 'runs']);
    for (const old of ['pb', 'best', 'median', 'pickedUp']) assert.ok(!(old in r), old);
  });
});
