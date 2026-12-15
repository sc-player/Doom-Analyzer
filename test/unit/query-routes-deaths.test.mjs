// BL25 AC8: `routes deaths`, finish rate and deaths per catalogue route, from the kept attempt traces.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

import { setup, json } from '../helpers/route-sandbox.mjs';
import { simpleTrace } from '../helpers/others-fixture.mjs';
import { ATTEMPT_COLUMNS } from '../../scripts/lib/category.mjs';
import { toCsv } from '../../scripts/lib/demo.mjs';
import { thingNamer } from '../../scripts/lib/names.mjs';

const POSS = thingNamer({ things: [] }).sprite('POSS');
const HEADER = 'route,id,finished,attempts,finishRate,deaths,resets,topRegion,topRegionName,topKiller';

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
const rowsOf = r => json(r).rows;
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
  // BL24 AC15: topRegion is the region id, topRegionName its display name
  test('routes deaths: topRegion is the id, topRegionName the name', (t) => {
    const s = fixture(t);
    const p = join(s.md, 'map', 'region-map.json');
    const rm = JSON.parse(readFileSync(p, 'utf8'));
    const names = { yard: 'front yard', hall: 'main hall', exit: 'exit room' };
    rm.regions = rm.regions.map(r => ({ ...r, name: names[r.id] ?? r.name }));
    writeFileSync(p, JSON.stringify(rm));
    const rows = rowsOf(s.q('routes', 'deaths', '--cat', 'm', '--json'));
    for (const r of rows) {
      assert.equal(r.topRegion, 'yard', r.id);
      assert.equal(r.topRegionName, 'front yard', r.id);
    }
    const none = rowsOf(s.q('routes', 'deaths', '--owner', 'someplayer', '--cat', 'm', '--json')).find(r => r.id === 'record');
    assert.equal(none.topRegion, null);
    assert.equal(none.topRegionName, null);
    const csv = s.q('routes', 'deaths', '--cat', 'm', '--csv');
    assert.equal(csv.status, 0, csv.stderr);
    assert.equal(csv.stdout.trim().split(/\r?\n/)[0],'route,id,finished,attempts,finishRate,deaths,resets,topRegion,topRegionName,topKiller');
    const text = s.q('routes', 'deaths', '--cat', 'm');
    assert.equal(text.status, 0, text.stderr);
    assert.match(text.stdout, /front yard/);
  });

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
    assert.deepEqual(c.slice(5), ['1', '1', 'yard', 'yard', POSS]);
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
    assert.deepEqual(j.rows, []);
    assert.match(j.note, /no routes catalogue/);
    assert.match(j.note, /routes build/);
  });

  test('no fights.json prints the same note', (t) => {
    const s = setup(t, { fights: null });
    const j = json(s.q('routes', 'deaths', '--cat', 'm', '--json'));
    assert.deepEqual(j.rows, []);
    assert.match(j.note, /routes build/);
  });

  // BL24 AC4: one attempt-counting rule across routes list, routes deaths and stats attempts
  test('routes list, routes deaths and stats attempts give the same attempts per route; an attempt with no completed unit is on no route in all three (BL27)', (t) => {
    const s = fixture(t);
    const l = json(s.q('routes', 'list', '--cat', 'm', '--json'));
    const rec = l.rows.find(r => r.id === 'record'), ao = l.rows.find(r => r.id === 'attempts-only');
    assert.deepEqual([...rec.attempts].sort(), ['st04m611', 'st04m613']);
    assert.deepEqual([...ao.attempts].sort(), ['st04m611', 'st04m612', 'st04m613']);
    assert.ok(l.none.includes('st04m601'), JSON.stringify(l.none));
    const [drec, dao] = rowsOf(s.q('routes', 'deaths', '--cat', 'm', '--json'));
    assert.deepEqual([drec.attempts, dao.attempts], [2, 3]);
    const a = json(s.q('stats', 'attempts', '--cat', 'm', '--json'));
    assert.equal(a.routes.find(r => r.id === 'record').attempts, 2);
    assert.equal(a.routes.find(r => r.id === 'attempts-only').attempts, 3);
    // st04m601 (tag 3 at 25, dies at 45) completed no unit: on no route
    const early = a.attempts.find(x => x.name === 'st04m601');
    assert.deepEqual([early.routes, early.through, early.endedIn], [[], [], null]);
    assert.deepEqual(a.attempts.filter(x => !x.routes.length).map(x => x.name).sort(), [...l.none].sort());
    assert.equal(a.summary.noRoute, l.none.length);
    assert.match(s.q('stats', 'attempts', '--cat', 'm').stdout, /1 fit no route/);
  });

  // BL24 AC5: the de-duplicated total
  const TOTAL = { finished: 1, attempts: 3, deaths: 2, resets: 1 };

  test('--json has a total counting each attempt once', (t) => {
    const s = fixture(t);
    const d = json(s.q('routes', 'deaths', '--cat', 'm', '--json'));
    assert.ok(d.total && typeof d.total === 'object', 'expected a total object');
    for (const k of Object.keys(TOTAL)) assert.equal(d.total[k], TOTAL[k], k);
    assert.ok(near(d.total.finishRate, 0.25), String(d.total.finishRate));
    assert.deepEqual(d.rows.map(r => r.attempts), [2, 3]);
  });

  test('text prints a total row and the not-additive note', (t) => {
    const s = fixture(t);
    const r = s.q('routes', 'deaths', '--cat', 'm');
    assert.equal(r.status, 0, r.stderr);
    const lines = r.stdout.split(/\r?\n/);
    const i = lines.findIndex(l => /^total\s/.test(l));
    assert.ok(i >= 0, r.stdout);
    assert.deepEqual(lines[i].trim().split(/\s+/).slice(0, 6), ['total', '1', '3', '25%', '2', '1']);
    assert.ok(lines.slice(i + 1).some(l => l.includes('not additive')), r.stdout);
    assert.ok(r.stdout.includes('an attempt counts on every route its units so far match'), r.stdout);
  });

  test('--csv has no total row', (t) => {
    const s = fixture(t);
    const r = s.q('routes', 'deaths', '--cat', 'm', '--csv');
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stdout, /total/);
    assert.equal(r.stdout.trim().split(/\r?\n/).length, 3);
  });

  test('--route limits the total to that route', (t) => {
    const s = fixture(t);
    const d = json(s.q('routes', 'deaths', '--cat', 'm', '--route', 'record', '--json'));
    assert.ok(d.total, 'expected a total object');
    assert.deepEqual([d.total.finished, d.total.attempts, d.total.deaths, d.total.resets], [1, 2, 1, 1]);
    assert.ok(near(d.total.finishRate, 1 / 3), String(d.total.finishRate));
  });

  test('--owner total is the player\'s', (t) => {
    const s = fixture(t);
    const d = json(s.q('routes', 'deaths', '--owner', 'someplayer', '--cat', 'm', '--json'));
    assert.ok(d.total, 'expected a total object');
    assert.deepEqual([d.total.finished, d.total.attempts, d.total.deaths, d.total.resets], [1, 1, 1, 0]);
    assert.ok(near(d.total.finishRate, 0.5), String(d.total.finishRate));
  });

  test('no catalogue keeps the note JSON without a total', (t) => {
    const s = fixture(t);
    const j = json(s.q('routes', 'deaths', '--json'));
    assert.equal(j.total, undefined);
    assert.deepEqual(j.rows, []);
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
