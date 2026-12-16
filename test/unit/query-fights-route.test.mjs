// BL23 AC16: `stats fights` (PB view) and `stats fights --describe` on the catalogue's routes: the PB view is limited to the
// category, `--route R` limits both views to one route, a route with no fights says how to propose them.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { setup, addAttempt, json } from '../helpers/route-sandbox.mjs';

const PB = (s, ...a) => s.q('stats', 'fights', '--cat', 'm', ...a);
const D = (s, ...a) => s.q('stats', 'fights', '--describe', '--cat', 'm', ...a);
const withFights = s => s.edit(d => {
  d.fights.push({ id: 'fight-2', name: 'fight 2', from: 'tag:3', to: 'tag:4' });
  d.routes.find(r => r.id === 'attempts-only').fights = ['fight-2'];
});
const NOMO = { id: 'nomo', cat: 'o', units: ['tag:3', 'tag:4'], fights: ['fight-2'] };
const a607 = s => addAttempt(s.sb, 'st04m607', { t3: 20, t4: 95, end: 165 });
const rows = d => d.rows.map(x => `${x.route}/${x.id}`);
const sorted = ms => ms.map(m => m.id).sort();
const rename = s => s.edit(d => { d.routes.find(r => r.id === 'attempts-only').name = 'side branch'; });

describe('stats fights on the catalogue routes (BL23 AC16)', () => {
  test('PB view of the named routes is unchanged', t => {
    const s = setup(t);
    const r = PB(s);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(r.stdout.trimEnd().split('\n').map(l => l.trimEnd()), [
      'route   id       name     from   to     start    time',
      'record  fight-1  fight 1  start  tag:3  0:00.00  0.57',
    ]);
  });

  test('PB view JSON keeps its keys', t => {
    const s = setup(t);
    const d = json(PB(s, '--json'));
    assert.equal(d.rows.length, 1);
    assert.deepEqual(Object.keys(d.rows[0]).sort(), ['endTic', 'from', 'id', 'name', 'route', 'startTic', 'to']);
    assert.equal(d.rows[0].route, 'record');
    assert.equal(d.rows[0].id, 'fight-1');
    assert.equal(d.rows[0].startTic, 0);
    assert.equal(d.rows[0].endTic, 20);
  });

  test('an unfinished route with fights is in the PB view', t => {
    const s = setup(t, { record2: true });
    a607(s); withFights(s);
    const d = json(PB(s, '--json'));
    assert.deepEqual(d.rows.map(x => [x.route, x.id, x.startTic, x.endTic]), [['record', 'fight-1', 0, 20], ['attempts-only', 'fight-2', 20, 95]]);
  });

  test('the PB view lists only the category\'s routes', t => {
    const s = setup(t, { record2: true });
    withFights(s);
    s.edit(d => { d.routes.push({ ...NOMO }); });
    const d = json(PB(s, '--json'));
    assert.deepEqual(d.rows.map(x => x.route), ['record', 'attempts-only']);
  });

  test('the PB view with no routes of the category fails like the other fight commands', t => {
    const s = setup(t, { record2: true });
    s.edit(d => { for (const r of d.routes) r.cat = 'o'; });
    const r = PB(s);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /fights\.json has no routes for category m/);
    assert.equal(r.stdout, '');
  });

  test('a fights.json without routes still has its PB view', t => {
    const s = setup(t);
    s.edit(d => { delete d.routes; });
    const r = PB(s, '--json');
    const d = json(r);
    assert.deepEqual(rows(d), ['route/fight-1']);
  });

  test('--route limits the PB view to one route', t => {
    const s = setup(t, { record2: true });
    a607(s); withFights(s);
    assert.deepEqual(rows(json(PB(s, '--route', 'attempts-only', '--json'))), ['attempts-only/fight-2']);
    assert.deepEqual(rows(json(PB(s, '--route', 'record', '--json'))), ['record/fight-1']);
  });

  test('--route takes a name and a unique id prefix', t => {
    const s = setup(t, { record2: true });
    withFights(s); rename(s);
    for (const route of ['side branch', 'att']) {
      assert.deepEqual(rows(json(PB(s, '--route', route, '--json'))), ['attempts-only/fight-2'], route);
    }
  });

  test('--route reaches a route of another category', t => {
    const s = setup(t, { record2: true });
    withFights(s);
    s.edit(d => { d.routes.push({ ...NOMO }); });
    assert.deepEqual(rows(json(PB(s, '--route', 'nomo', '--json'))), ['nomo/fight-2']);
  });

  test('a run\'s spans on an unfinished route', t => {
    const s = setup(t, { record2: true });
    a607(s); withFights(s);
    const d = json(PB(s, 'st04m607', '--route', 'attempts-only', '--json'));
    assert.equal(d.rows.length, 1);
    assert.equal(d.rows[0].id, 'fight-2');
    assert.equal(d.rows[0].startTic, 20);
    assert.equal(d.rows[0].endTic, 95);
  });

  test('stats fights --route R with no fights is { note, rows: [] } on stdout', t => {
    const s = setup(t);
    const msg = 'no fights on attempts-only: routes fights --propose st04m602 --route attempts-only --write';
    const r = PB(s, '--route', 'attempts-only');
    assert.equal(r.status, 0, r.stderr);
    assert.ok(r.stdout.split('\n').map(l => l.trimEnd()).includes(msg), r.stdout);
    const j = PB(s, '--route', 'attempts-only', '--json');
    assert.equal(j.status, 0, j.stderr);
    assert.deepEqual(JSON.parse(j.stdout), { note: msg, rows: [] });
  });

  test('--route nope fails listing the routes', t => {
    const s = setup(t, { record2: true });
    const r = PB(s, '--route', 'nope');
    assert.equal(r.status, 1);
    assert.match(r.stderr.split('\n')[0], /no route nope in fights\.json \(routes: record, attempts-only, record2\)/);
    assert.doesNotMatch(r.stderr, /PB view/);
    assert.equal(r.stdout, '');
  });

  test('--route with --propose or --write is still a usage error', t => {
    const s = setup(t);
    const before = s.bytes();
    for (const flag of ['--propose', '--write']) {
      const r = PB(s, '--route', 'record', flag);
      assert.equal(r.status, 1, flag);
      assert.ok(r.stderr.includes('routes fights'), r.stderr);
    }
    assert.ok(s.bytes().equals(before), 'fights.json unchanged');
  });

  test('--describe covers an unfinished route that has fights', t => {
    const s = setup(t, { record2: true });
    a607(s); withFights(s);
    const d = json(D(s, '--json'));
    assert.deepEqual(d.fights.map(f => f.id), ['fight-1', 'fight-2']);
    assert.deepEqual(d.fights.find(f => f.id === 'fight-2').routes, ['attempts-only']);
    assert.deepEqual(sorted(d.milestones), ['exit', 'line:12', 'tag:3', 'tag:4']);
  });

  test('--describe leaves out the routes of another category', t => {
    const s = setup(t, { record2: true });
    withFights(s);
    s.edit(d => { d.routes.push({ ...NOMO }); });
    const d = json(D(s, '--json'));
    assert.ok(!d.fights.some(f => f.routes.includes('nomo')));
    assert.deepEqual(d.fights.find(f => f.id === 'fight-2').routes, ['attempts-only']);
  });

  test('--describe --route limits milestones and fights to one route', t => {
    const s = setup(t, { record2: true });
    a607(s); withFights(s);
    const a = json(D(s, '--route', 'attempts-only', '--json'));
    assert.deepEqual(a.fights.map(f => f.id), ['fight-2']);
    assert.deepEqual(sorted(a.milestones), ['tag:3', 'tag:4']);
    const b = json(D(s, '--route', 'record', '--json'));
    assert.deepEqual(b.fights.map(f => f.id), ['fight-1']);
    assert.deepEqual(sorted(b.milestones), ['exit', 'line:12', 'tag:3', 'tag:4']);
  });

  test('--describe --route on a route with no fights gives milestones and no fights', t => {
    const s = setup(t);
    const r = D(s, '--route', 'attempts-only', '--json');
    const d = json(r);
    assert.deepEqual(d.fights, []);
    assert.deepEqual(d.milestones.map(m => m.id), ['tag:3', 'tag:4']);
    const text = D(s, '--route', 'attempts-only');
    assert.equal(text.status, 0, text.stderr);
    assert.ok(text.stdout.startsWith('milestones'), text.stdout);
  });

  test('--describe --route takes a name and a prefix, and nope fails', t => {
    const s = setup(t, { record2: true });
    withFights(s); rename(s);
    for (const route of ['side branch', 'att']) {
      const d = json(D(s, '--route', route, '--json'));
      assert.deepEqual(d.fights.map(f => f.id), ['fight-2'], route);
    }
    const r = D(s, '--route', 'nope');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /no route nope in fights\.json/);
  });

  test('--describe without --route keeps the named routes\' output', t => {
    const s = setup(t);
    const d = json(D(s, '--json'));
    assert.deepEqual(d.fights.map(f => f.id), ['fight-1']);
    assert.deepEqual(sorted(d.milestones), ['exit', 'line:12', 'tag:3', 'tag:4']);
    const text = D(s);
    assert.equal(text.status, 0, text.stderr);
    assert.ok(text.stdout.startsWith('milestones'), text.stdout);
  });

  test('--owner without --build is still a usage error', t => {
    const s = setup(t);
    const r = PB(s, '--owner', 'someplayer');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /--owner/);
  });
});

describe('run outline --route against a fights.json with no routes (BR3 coverage)', () => {
  test('a route name when fights.json has no routes (only the one implied by its fights) is an error naming that route', t => {
    const s = setup(t);
    s.edit(d => { delete d.routes; });
    const r = s.q('run', 'outline', 'pb', '--cat', 'm', '--route', 'nope');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /no route nope in fights\.json \(routes: route\)/);
  });
});
