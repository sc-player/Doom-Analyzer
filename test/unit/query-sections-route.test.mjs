// BL23 AC14: `stats sections --route <id|name|prefix>` measures the stretches between a catalogue route's units against the
// route's reference run (referenceFor), finished or not. Without --route the output stays as it was (cases 1, 2).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';

import { setup, addAttempt, json } from '../helpers/route-sandbox.mjs';
import { sectionTable } from '../../scripts/lib/timeline.mjs';

const SEC = (s, ...a) => s.q('stats', 'sections', '--cat', 'm', ...a);
const lines = r => r.stdout.trimEnd().split('\n').map(l => l.trimEnd());
const fixture = t => {
  const s = setup(t, { record2: true });
  addAttempt(s.sb, 'st04m607', { t3: 20, t4: 95, end: 165 });
  return s;
};
const pair = x => `${x.from}>${x.to}`;
const sec = (d, p) => d.rows.find(x => pair(x) === p);

describe('stats sections --route (BL23 AC14)', () => {
  test('without --route the PB route output is unchanged', t => {
    const s = fixture(t);
    const r = SEC(s);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(lines(r), [
      'from     to       runs  pbS   bestS  bestRun   kills pb/best  medianS  lossS  deaths  resets',
      'start    tag:3    3     0.57  0.57   st04m602  0/0            0.57     0.00   0       0',
      'tag:3    tag:4    2     2.14  2.14   st04m602  0/0            2.14     0.00   1       0',
      'tag:4    line:12  1     0.14  0.14   st04m602  0/0            0.14     0.00   1       0',
      'line:12  exit     1     0.00  0.00   st04m602  0/0            0.00     0.00   0       0',
      'PB 2.86  sum of best 2.86  loss 0.00',
      'runs include attempts (--finished: finished runs only); a best may do less work than the PB (see the kills): judge comparability case by case',
    ]);
  });

  test('without --route the JSON keeps rows and pbRoute and has no route keys', t => {
    const s = fixture(t);
    const d = json(SEC(s, '--json'));
    assert.deepEqual(d.pbRoute, { pbTics: 100, sumOfBestTics: 100, lossTics: 0 });
    assert.deepEqual(d.rows.map(pair), ['start>tag:3', 'tag:3>tag:4', 'tag:4>line:12', 'line:12>exit']);
    for (const k of ['route', 'reference', 'total']) assert.ok(!(k in d), k);
  });

  test('an unfinished route is measured against the attempt that got furthest and says it is not a PB', t => {
    const s = fixture(t);
    const r = SEC(s, '--route', 'attempts-only');
    assert.equal(r.status, 0, r.stderr);
    const L = lines(r);
    assert.equal(L[0], 'route attempts-only (unfinished): reference st04m607 (attempt, not a PB)');
    const head = L[1];
    assert.match(head, /refS/);
    assert.match(head, /kills ref\/best/);
    assert.doesNotMatch(head, /lossS/);
    assert.doesNotMatch(head, /pbS/);
    assert.ok(L.includes('reference 2.71  sum of best 2.71  (no loss: the reference is not a PB)'), r.stdout);
    assert.ok(!L.some(l => l.startsWith('PB ')), r.stdout);
  });

  test('an unfinished route has the stretches between its units and no exit stretch', t => {
    const s = fixture(t);
    const d = json(SEC(s, '--route', 'attempts-only', '--json'));
    assert.deepEqual(d.rows.map(pair), ['start>tag:3', 'tag:3>tag:4']);
    for (const x of d.rows) assert.ok(!x.from.includes('exit') && !x.to.includes('exit'));
  });

  test('the unfinished route\'s section numbers come from every run that hit the two units in a row', t => {
    const s = fixture(t);
    const d = json(SEC(s, '--route', 'attempts-only', '--json'));
    const a = sec(d, 'start>tag:3');
    assert.equal(a.runs, 2);
    assert.equal(a.pbTics, 20);
    assert.equal(a.bestTics, 20);
    assert.equal(a.bestRun, 'st04m602');
    assert.equal(a.medianTics, 20);
    assert.equal(a.pbLossTics, null);
    assert.equal(a.deaths, 1);
    assert.equal(a.resets, 0);
    const b = sec(d, 'tag:3>tag:4');
    assert.equal(b.runs, 1);
    assert.equal(b.pbTics, 75);
    assert.equal(b.bestTics, 75);
    assert.equal(b.bestRun, 'st04m607');
    assert.equal(b.medianTics, 75);
    assert.equal(b.pbLossTics, null);
    assert.equal(b.deaths, 0);
  });

  test('--route JSON names the route, the reference and the totals', t => {
    const s = fixture(t);
    const d = json(SEC(s, '--route', 'attempts-only', '--json'));
    assert.deepEqual(d.route, { id: 'attempts-only', name: 'attempts-only', finished: false, furthest: 'tag:4' });
    assert.deepEqual(d.reference, { name: 'st04m607', kind: 'attempt', pb: false, tics: 95 });
    assert.deepEqual(d.total, { referenceTics: 95, sumOfBestTics: 95, lossTics: null });
  });

  test('a finished route is measured against the user\'s PB and keeps the PB columns and loss line', t => {
    const s = fixture(t);
    const r = SEC(s, '--route', 'record');
    assert.equal(r.status, 0, r.stderr);
    const L = lines(r);
    assert.equal(L[0], 'route record (finished): reference st04m602 (PB)');
    assert.match(L[1], /pbS/);
    assert.match(L[1], /lossS/);
    assert.match(L[1], /kills pb\/best/);
    assert.ok(L.includes('PB 2.86  sum of best 2.86  loss 0.00'), r.stdout);
    const d = json(SEC(s, '--route', 'record', '--json'));
    const a = sec(d, 'start>tag:3');
    assert.equal(a.runs, 2);
    assert.equal(a.pbTics, 20);
    const b = sec(d, 'tag:3>exit+line:12+tag:4');
    assert.equal(b.runs, 1);
    assert.equal(b.pbTics, 80);
    assert.equal(b.bestTics, 80);
    assert.equal(b.bestRun, 'st04m602');
    assert.equal(b.pbLossTics, 0);
    assert.deepEqual(d.reference, { name: 'st04m602', kind: 'run', pb: true, tics: 100 });
    assert.deepEqual(d.total, { referenceTics: 100, sumOfBestTics: 100, lossTics: 0 });
    assert.equal(d.rows[d.rows.length - 1].to, 'exit+line:12+tag:4');
  });

  test('with no PB of the user\'s --route still works and says the reference is not a PB', t => {
    const s = fixture(t);
    rmSync(join(s.md, 'strg04m', 'analysis', 'pb.json'));
    const r = SEC(s, '--route', 'record');
    assert.equal(r.status, 0, r.stderr);
    const L = lines(r);
    assert.equal(L[0], 'route record (finished): reference st04m602 (finished run, not a PB)');
    assert.doesNotMatch(L[1], /lossS/);
    const d = json(SEC(s, '--route', 'record', '--json'));
    assert.equal(d.reference.pb, false);
    assert.equal(d.total.lossTics, null);
    for (const x of d.rows) assert.equal(x.pbLossTics, null, pair(x));
    // guard: without --route the PB note stays
    const n = SEC(s);
    assert.equal(n.status, 0, n.stderr);
    assert.match(n.stdout, /no PB of yours in this category/);
  });

  test('--route takes a route\'s name and a unique id prefix', t => {
    const s = fixture(t);
    s.edit(d => { d.routes.find(r => r.id === 'attempts-only').name = 'side branch'; });
    for (const route of ['side branch', 'att']) {
      const r = SEC(s, '--route', route);
      assert.equal(r.status, 0, r.stderr);
      assert.ok(lines(r)[0].startsWith('route attempts-only "side branch" (unfinished): reference st04m607'), lines(r)[0]);
    }
  });

  test('--route nope fails listing the route ids', t => {
    const s = fixture(t);
    const r = SEC(s, '--route', 'nope');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /no route nope in fights\.json \(routes: record, attempts-only, record2\)/);
    assert.equal(r.stdout, '');
  });

  test('a route the owner never ran says so and exits 0', t => {
    const s = fixture(t);
    const note = 'no run of yours on route record2: sections has nothing to show';
    const r = SEC(s, '--route', 'record2');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trimEnd(), note);
    assert.deepEqual(json(SEC(s, '--route', 'record2', '--json')), { note, rows: [] });
  });

  test('--finished leaves an unfinished route without a reference', t => {
    const s = fixture(t);
    const r = SEC(s, '--route', 'attempts-only', '--finished');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trimEnd(), 'no run of yours on route attempts-only: sections has nothing to show');
  });

  test('a map with no runs of the user\'s says there is no run of yours on the route', t => {
    const s = setup(t, { user: false });
    const r = SEC(s, '--route', 'attempts-only');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /no run of yours on route attempts-only: /);
    assert.doesNotMatch(r.stdout, /no PB of yours/);
  });

  test('--owner someplayer --route measures that player\'s runs, names qualified', t => {
    const s = setup(t, { record2: true });
    const r = SEC(s, '--owner', 'someplayer', '--route', 'attempts-only', '--json');
    const d = json(r);
    assert.equal(d.reference.name, 'someplayer/st04m604');
    assert.equal(d.reference.kind, 'attempt');
    assert.equal(d.reference.pb, false);
    const a = sec(d, 'start>tag:3');
    assert.equal(a.runs, 2); // st04m603 joins tag:3 into the unit exit+line:12+tag:3 (under 2 s apart), so it has no boundary at tag:3
    assert.equal(a.pbTics, 20);
    assert.equal(a.bestTics, 20);
    assert.equal(a.bestRun, 'someplayer/st04m602');
    const b = sec(d, 'tag:3>tag:4');
    assert.equal(b.runs, 1);
    assert.equal(b.pbTics, 75);
    assert.equal(b.bestRun, 'someplayer/st04m604');
    assert.doesNotMatch(r.stdout, /"st04m60[0-9]"/);
  });

  test('of two attempts that both reach the last unit the faster is the reference', t => {
    const s = fixture(t);
    addAttempt(s.sb, 'st04m608', { t3: 20, t4: 100, end: 170 });
    const d = json(SEC(s, '--route', 'attempts-only', '--json'));
    assert.equal(d.reference.name, 'st04m607');
    assert.equal(d.reference.tics, 95);
    const b = sec(d, 'tag:3>tag:4');
    assert.equal(b.runs, 2);
    assert.equal(b.bestTics, 75);
    assert.equal(b.bestRun, 'st04m607');
  });

  test('--route reaches a route of another category', t => {
    const s = fixture(t);
    s.edit(d => { d.routes.push({ id: 'nomo', cat: 'o', units: ['tag:3', 'tag:4'], fights: [] }); });
    const r = SEC(s, '--route', 'nomo');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(lines(r)[0], 'route nomo (unfinished): reference st04m607 (attempt, not a PB)');
  });

  test('--all adds the sections off the route after the route\'s', t => {
    const s = fixture(t);
    const all = json(SEC(s, '--route', 'attempts-only', '--all', '--json'));
    assert.deepEqual(all.rows.slice(0, 2).map(pair), ['start>tag:3', 'tag:3>tag:4']);
    assert.ok(all.rows.slice(2).some(x => pair(x) === 'tag:3>exit+line:12+tag:4'), all.rows.map(pair).join(' '));
    const plain = json(SEC(s, '--route', 'attempts-only', '--json'));
    assert.ok(!plain.rows.some(x => pair(x) === 'tag:3>exit+line:12+tag:4'));
  });

  test('sectionTable accepts an attempt as the reference', () => {
    const runs = [
      { name: 'a', milestones: [{ id: 'x', tic: 10 }, { id: 'y', tic: 30 }] },
      { name: 'b', milestones: [{ id: 'x', tic: 12 }] },
    ];
    let t;
    assert.doesNotThrow(() => { t = sectionTable(runs, 'b'); });
    assert.deepEqual(t.pbRoute, { pbTics: 12, sumOfBestTics: 10, lossTics: 2 });
    const s1 = t.sections.find(x => x.from === 'start' && x.to === 'x');
    assert.equal(s1.pbTics, 12);
    assert.equal(s1.bestTics, 10);
    assert.equal(s1.bestRun, 'a');
    assert.equal(s1.pbLossTics, 2);
    const s2 = t.sections.find(x => x.from === 'x' && x.to === 'y');
    assert.equal(s2.onPbRoute, false);
    assert.equal(s2.pbTics, null);
  });
});
