// BL16 step 2 AC1: ammo across a run (scripts/lib/ammo.mjs). Rows are parseTrace rows: { tic, type, weapon, ammo, detail }.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

const load = () => import('../../scripts/lib/ammo.mjs');

const A = (clip, shell = 0, misl = 0, cell = 0) => ({ clip, shell, misl, cell });
const tic = (t, weapon, ammo) => ({ tic: t, type: 'tic', weapon, ammo, detail: {} });
const fire = (t, weapon, ammo) => ({ tic: t, type: 'fire', weapon, ammo, detail: { weapon: String(weapon), refire: '0' } });
const pickup = (t, weapon, ammo, thing = 'CLIP') => ({ tic: t, type: 'pickup', weapon, ammo, detail: { thing } });

// tic 0-1 pistol with 50 bullets; tic 2 fires (ammo before the shot), 49 after; tic 3 picks up shells (and
// switches to the shotgun on tic 4); tic 4-5 shotgun fires twice; tic 6 a clip and a shot in the same tic
const ROWS = [
  tic(0, 1, A(50)), tic(1, 1, A(50)),
  fire(2, 1, A(50)), tic(2, 1, A(49)),
  pickup(3, 1, A(49, 8), 'SHEL'), tic(3, 1, A(49, 8)),
  fire(4, 2, A(49, 8)), tic(4, 2, A(49, 7)),
  fire(5, 2, A(49, 7)), tic(5, 2, A(49, 6)),
  pickup(6, 2, A(59, 6)), fire(6, 2, A(59, 6)), tic(6, 2, A(59, 5)),
];

describe('ammoStretch (BL16 step 2)', () => {
  test('held at entry and exit, spent and picked up per type, from start (inclusive) to end (exclusive)', async () => {
    const { ammoStretch } = await load();
    const s = ammoStretch(ROWS, 2, 5);
    assert.deepEqual(s.entry, A(50));
    assert.deepEqual(s.exit, A(49, 7));
    assert.deepEqual(s.spent, A(1, 1));
    assert.deepEqual(s.pickedUp, A(0, 8));
  });

  test('fires per weapon (fire rows) and tics per weapon (tic rows)', async () => {
    const { ammoStretch } = await load();
    const s = ammoStretch(ROWS, 2, 5);
    assert.deepEqual(s.fires, { 1: 1, 2: 1 });
    assert.deepEqual(s.weaponTics, { 1: 2, 2: 1 });
  });

  test('a pickup and a shot in the same tic both count (event rows are steps of their own)', async () => {
    const { ammoStretch } = await load();
    const s = ammoStretch(ROWS, 6, 7);
    assert.deepEqual(s.pickedUp, A(10));
    assert.deepEqual(s.spent, A(0, 1));
  });

  test('from the first row the entry is the start ammo; entry + picked up - spent = exit', async () => {
    const { ammoStretch, AMMO_TYPES } = await load();
    const s = ammoStretch(ROWS, 0, Infinity);
    assert.deepEqual(s.entry, A(50));
    assert.deepEqual(s.exit, A(59, 5));
    for (const k of AMMO_TYPES) assert.equal(s.entry[k] + s.pickedUp[k] - s.spent[k], s.exit[k], k);
    assert.deepEqual(s.fires, { 1: 1, 2: 3 });
    assert.deepEqual(s.weaponTics, { 1: 4, 2: 3 });
  });

  test('an empty stretch holds the ammo of the row before it; rows without ammo (old traces) are skipped', async () => {
    const { ammoStretch } = await load();
    const s = ammoStretch(ROWS, 20, 30);
    assert.deepEqual([s.entry, s.exit, s.spent, s.pickedUp, s.fires, s.weaponTics],
      [A(59, 5), A(59, 5), A(0), A(0), {}, {}]);
    const old = ammoStretch([{ tic: 0, type: 'tic', weapon: 1, ammo: null, detail: {} }], 0, 5);
    assert.deepEqual([old.entry, old.exit, old.spent], [null, null, A(0)]);
    assert.deepEqual(old.weaponTics, { 1: 1 });
  });
});

describe('ammoByVisit (BL16 step 2)', () => {
  test('each visit covers its entry to the next visit\'s entry (the last one to the end); exit = the next entry', async () => {
    const { ammoByVisit } = await load();
    const r = ammoByVisit(ROWS, [{ region: 'yard', enter: 0, tics: 2 }, { region: 'hall', enter: 3, tics: 4 }]);
    assert.deepEqual(r.visits.map(v => [v.region, v.enter, v.tics, v.end]), [['yard', 0, 2, 3], ['hall', 3, 4, null]]);
    assert.deepEqual(r.visits[0].exit, r.visits[1].entry);
    assert.deepEqual(r.visits[0].spent, A(1));
    assert.deepEqual(r.visits[1].pickedUp, A(10, 8));
    assert.deepEqual(r.visits[1].fires, { 2: 3 });
  });

  test('total covers the whole run, also the rows before the first visit', async () => {
    const { ammoByVisit, ammoStretch } = await load();
    const r = ammoByVisit(ROWS, [{ region: 'hall', enter: 3, tics: 4 }]);
    assert.deepEqual(r.total, ammoStretch(ROWS, 0, Infinity));
    assert.deepEqual(r.visits[0].entry, A(49));
  });
});

describe('ammo and weapon labels (BL16 step 2)', () => {
  test('vanilla ammo names by default; STRG renames the rocket and cell slots', async () => {
    const { ammoLabels } = await load();
    assert.deepEqual(ammoLabels('doom2').long, { clip: 'bullets', shell: 'shells', misl: 'rockets', cell: 'cells' });
    assert.deepEqual(ammoLabels(undefined).long, ammoLabels('doom2').long);
    assert.deepEqual(ammoLabels('strg').long, { clip: 'bullets', shell: 'shells', misl: '40mm', cell: '.223' });
    assert.deepEqual(ammoLabels('STRG').short, { clip: 'bul', shell: 'sh', misl: '40mm', cell: '.223' });
  });

  test('weapon numbers name the vanilla weapons', async () => {
    const { WEAPON_NAMES } = await load();
    assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 8].map(n => WEAPON_NAMES[n]), ['fist', 'pistol', 'shotgun', 'chaingun',
      'rocket launcher', 'plasma rifle', 'bfg9000', 'chainsaw', 'super shotgun']);
  });
});
