// BL25 AC8: `routes deaths`, finish rate and deaths per catalogue route, from the kept attempt traces.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

import { setup, json } from '../helpers/route-sandbox.mjs';
import { simpleTrace } from '../helpers/others-fixture.mjs';
import { ATTEMPT_COLUMNS } from '../../scripts/lib/category.mjs';
import { toCsv } from '../../scripts/lib/demo.mjs';
import { thingNamer } from '../../scripts/lib/names.mjs';

const POSS = thingNamer({ things: [] }).sprite('POSS');
const HEADER = 'route,id,finished,attempts,finishRate,deaths,resets,topRegion,topKiller';

// the user's attempts.csv with sector, killer and position columns (addAttempt writes only five columns); a row with
// `trace` also gets its kept trace. The positions lie inside the sector's 128-wide square.
function putAttempts(s, rows) {
  const full = rows.map(r => ({
    ...Object.fromEntries(ATTEMPT_COLUMNS.map(c => [c, ''])),
    file: r.file, intended: 'm', endTic: String(r.endTic), endSector: String(r.endSector), cause: r.cause, killer: r.killer ?? '',
    endX: String(128 * r.endSector + 64), endY: '64',
  }));
  writeFileSync(join(s.md, 'attempts.csv'), toCsv(full, ATTEMPT_COLUMNS));
  mkdirSync(join(s.md, 'attempts'), { recursive: true });
  for (const r of rows) {
    if (r.trace) writeFileSync(join(s.md, 'attempts', `${r.file.replace(/\.lmp$/, '')}.csv.gz`), gzipSync(simpleTrace(r.trace)));
  }
}

function fixture(t, opts) {
  const s = setup(t, opts);
  putAttempts(s, [
    { file: 'st04m601.lmp', endTic: 45, endSector: 1, cause: 'death', killer: '', trace: { t3: 25, end: 45 } },
    { file: 'st04m611.lmp', endTic: 100, endSector: 1, cause: 'death', killer: 'POSS', trace: { t3: 20, end: 100 } },
    { file: 'st04m612.lmp', endTic: 165, endSector: 1, cause: 'death', killer: 'POSS', trace: { t3: 20, t4: 95, end: 165 } },
    { file: 'st04m613.lmp', endTic: 100, endSector: 2, cause: 'reset', killer: '', trace: { t3: 20, end: 100 } },
    { file: 'st04m614.lmp', endTic: 100, endSector: 1, cause: 'death', killer: 'POSS' },
  ]);
  return s;
}
const rowsOf = r => json(r).routes;
const near = (x, y) => Math.abs(x - y) < 1e-9;

function expectUser(rows) {
  assert.deepEqual(rows.map(r => r.id), ['record', 'attempts-only']);
  const [rec, ao] = rows;
  assert.equal(rec.route, 'record');
  assert.equal(rec.finished, 1);
  assert.equal(rec.attempts, 2);
  assert.ok(near(rec.finishRate, 1 / 3), `finishRate ${rec.finishRate}`);
  assert.equal(rec.deaths, 1);
  assert.equal(rec.resets, 1);
  assert.equal(rec.topRegion, 'yard');
  assert.equal(rec.topKiller, POSS);
  assert.equal(ao.finished, 0);
  assert.equal(ao.attempts, 3);
  assert.equal(ao.finishRate, 0);
  assert.equal(ao.deaths, 2);
  assert.equal(ao.resets, 1);
  assert.equal(ao.topRegion, 'yard');
  assert.equal(ao.topKiller, POSS);
}

function expectPlayer(rows) {
  const rec = rows.find(r => r.id === 'record'), ao = rows.find(r => r.id === 'attempts-only');
  assert.equal(rec.finished, 1);
  assert.equal(rec.attempts, 0);
  assert.equal(rec.finishRate, 1);
  assert.equal(rec.deaths, 0);
  assert.equal(rec.topRegion, null);
  assert.equal(rec.topKiller, null);
  assert.equal(ao.finished, 0);
  assert.equal(ao.attempts, 1);
  assert.equal(ao.finishRate, 0);
  assert.equal(ao.deaths, 1);
}

describe('routes deaths (BL25 AC8)', () => {
  test('prints one row per route of the category with finished, attempts, finish rate, deaths, top region and killer', (t) => {
    const s = fixture(t);
    expectUser(rowsOf(s.q('routes', 'deaths', '--cat', 'm', '--json')));
  });

  test('text table shows the columns and a rounded rate', (t) => {
    const s = fixture(t);
    const r = s.q('routes', 'deaths', '--cat', 'm');
    assert.equal(r.status, 0, r.stderr);
    const text = r.stdout.replace(/[ \t]+/g, ' ');
    assert.ok(text.includes('route id finished attempts finishRate deaths resets topRegion topKiller'), text);
    assert.match(r.stdout, /33%/);
    assert.match(r.stdout, /\b0%/);
    assert.ok(r.stdout.includes('an attempt counts on every route its units so far match'), r.stdout);
  });

  test('--csv has the header and one row per route', (t) => {
    const s = fixture(t);
    const r = s.q('routes', 'deaths', '--cat', 'm', '--csv');
    assert.equal(r.status, 0, r.stderr);
    const lines = r.stdout.trim().split(/\r?\n/);
    assert.equal(lines[0], HEADER);
    assert.equal(lines.length, 3);
    const c = lines[1].split(',');
    assert.deepEqual([c[0], c[1], c[2], c[3]], ['record', 'record', '1', '2']);
    assert.ok(near(Number(c[4]), 1 / 3), c[4]);
    assert.deepEqual(c.slice(5), ['1', '1', 'yard', POSS]);
  });

  test('attempts without a kept trace and early resets count nowhere', (t) => {
    const s = fixture(t);
    const [rec, ao] = rowsOf(s.q('routes', 'deaths', '--cat', 'm', '--json'));
    assert.equal(rec.attempts + ao.attempts, 5);
    assert.equal(rec.deaths + ao.deaths, 3);
  });

  test('an attempt on several routes counts on each', (t) => {
    const s = fixture(t);
    const [rec, ao] = rowsOf(s.q('routes', 'deaths', '--cat', 'm', '--json'));
    assert.equal(rec.attempts, 2);
    assert.equal(ao.attempts, 3);
    assert.equal(rec.attempts + ao.attempts - 3, 2, 'two of the three kept attempts sit on both routes');
  });

  test('--route limits to one route', (t) => {
    const s = fixture(t);
    const one = rowsOf(s.q('routes', 'deaths', '--cat', 'm', '--route', 'attempts-only', '--json'));
    assert.deepEqual(one.map(r => r.id), ['attempts-only']);
    const pre = rowsOf(s.q('routes', 'deaths', '--cat', 'm', '--route', 'rec', '--json'));
    assert.deepEqual(pre.map(r => r.id), ['record']);
  });

  test('an unknown --route is an error from pickRoute', (t) => {
    const s = fixture(t);
    const r = s.q('routes', 'deaths', '--cat', 'm', '--route', 'nope');
    assert.equal(r.status, 1);
    assert.doesNotMatch(r.stderr, /unknown command/);
    assert.ok(r.stderr.includes('no route nope in fights.json'), r.stderr);
  });

  test('--owner counts only that player\'s rows and leaves the user\'s alone', (t) => {
    const s = fixture(t);
    const before = s.q('routes', 'deaths', '--cat', 'm', '--json');
    expectUser(rowsOf(before));
    expectPlayer(rowsOf(s.q('routes', 'deaths', '--owner', 'someplayer', '--cat', 'm', '--json')));
    const after = s.q('routes', 'deaths', '--cat', 'm', '--json');
    assert.equal(after.stdout, before.stdout);
  });

  test('a map with only the player\'s runs works from --owner', (t) => {
    const s = setup(t, { user: false });
    expectPlayer(rowsOf(s.q('routes', 'deaths', '--owner', 'someplayer', '--cat', 'm', '--json')));
  });

  test('a category with no catalogue routes prints the note naming routes build', (t) => {
    const s = fixture(t);
    const text = s.q('routes', 'deaths');
    assert.equal(text.status, 0, text.stderr);
    assert.match(text.stdout, /no routes catalogue/);
    assert.match(text.stdout, /routes build/);
    const j = json(s.q('routes', 'deaths', '--json'));
    assert.deepEqual(j.routes, []);
    assert.match(j.note, /no routes catalogue/);
    assert.match(j.note, /routes build/);
  });

  test('no fights.json prints the same note', (t) => {
    const s = setup(t, { fights: null });
    const j = json(s.q('routes', 'deaths', '--cat', 'm', '--json'));
    assert.deepEqual(j.routes, []);
    assert.match(j.note, /routes build/);
  });

  test('no regions fails with the usual message', (t) => {
    const s = fixture(t);
    rmSync(join(s.md, 'map', 'region-map.json'));
    const r = s.q('routes', 'deaths', '--cat', 'm');
    assert.equal(r.status, 1);
    assert.doesNotMatch(r.stderr, /unknown command/);
    assert.ok(r.stderr.includes('no regions for this map'), r.stderr);
    assert.equal(r.stdout, '');
  });
});
