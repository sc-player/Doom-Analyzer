// BL23 AC15: `run outline <run> [--route R]` on the catalogue routes: the default fit looks at the run's units first,
// a route accepts an id, a name or an id prefix, an unfinished route cuts the steps after its last unit, and a route
// with no fights says how to propose them.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { setup, addAttempt, json } from '../helpers/route-sandbox.mjs';

const O = (s, ...a) => s.q('run', 'outline', ...a, '--cat', 'm');
const withFights = s => s.edit(d => {
  d.fights.push({ id: 'fight-2', name: 'fight 2', from: 'tag:3', to: 'tag:4' });
  d.routes.find(r => r.id === 'attempts-only').fights = ['fight-2'];
});
const lines = r => r.stdout.trimEnd().split('\n');
// a step line without its leading time
const texts = r => lines(r).map(l => l.trim().replace(/^\d+:\d\d\.\d\d\s+/, ''));
const NOMO = { id: 'nomo', cat: 'o', units: ['tag:3', 'tag:4'], fights: [] };
const a607 = s => addAttempt(s.sb, 'st04m607', { t3: 20, t4: 95, end: 165 });
const a609 = s => addAttempt(s.sb, 'st04m609', { t3: 20, end: 90 });
const R602 = ['start', '[fight 1]  0.57 s, 0 kills, 0 damage taken', 'tag:3', 'tag:4', 'line:12', 'exit', 'end 0:02.86'];

describe('run outline on the catalogue routes (BL23 AC15)', () => {
  test('a finished run follows its named route as before', t => {
    const s = setup(t, { record2: true });
    const r = O(s, 'st04m602');
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(texts(r), R602);
    assert.doesNotMatch(r.stdout, /no fights on/);
  });

  test('an attempt on an attempts-only route fits that route, not a finished route it merely shares a start with', t => {
    const s = setup(t, { record2: true });
    a607(s); withFights(s);
    const r = O(s, 'st04m607');
    assert.equal(r.status, 0, r.stderr);
    assert.ok(!lines(r).some(l => l.includes('[fight 1]')), r.stdout);
    assert.ok(lines(r).some(l => /\[fight 2\]\s+2\.14 s, 0 kills, 0 damage taken/.test(l)), r.stdout);
    const T = texts(r);
    assert.ok(T.includes('tag:3') && T.includes('tag:4'), r.stdout);
    assert.doesNotMatch(r.stdout, /no fights on/);
  });

  test('an attempt on an attempts-only route with no fights says how to propose them', t => {
    const s = setup(t, { record2: true });
    a607(s);
    const r = O(s, 'st04m607');
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(texts(r), ['start', 'tag:3', 'tag:4',
      'no fights on attempts-only: routes fights --propose st04m607 --route attempts-only --write', 'end 0:05.71']);
    assert.ok(!lines(r).some(l => l.includes('[fight')), r.stdout);
  });

  test('a player\'s attempt names the player in the propose command', t => {
    const s = setup(t, { record2: true });
    const r = O(s, 'someplayer/st04m604');
    assert.equal(r.status, 0, r.stderr);
    assert.ok(texts(r).includes('no fights on attempts-only: routes fights --propose someplayer/st04m604 --route attempts-only --write'), r.stdout);
  });

  test('a finished run on a route with no fights says so too', t => {
    const s = setup(t, { record2: true });
    const r = O(s, 'someplayer/st04m603');
    assert.equal(r.status, 0, r.stderr);
    assert.ok(texts(r).includes('no fights on record2: routes fights --propose someplayer/st04m603 --route record2 --write'), r.stdout);
    assert.ok(!lines(r).some(l => l.includes('[fight 1]')), r.stdout);
  });

  test('--route takes any route: an unfinished route cuts the steps after its last unit for a finished run', t => {
    const s = setup(t, { record2: true });
    withFights(s);
    const r = O(s, 'st04m602', '--route', 'attempts-only');
    assert.equal(r.status, 0, r.stderr);
    const T = texts(r);
    assert.equal(T.length, 5, r.stdout);
    assert.equal(T[0], 'start');
    assert.equal(T[1], 'tag:3');
    assert.match(T[2], /^\[fight 2\]\s+2\.14 s/);
    assert.equal(T[3], 'tag:4');
    assert.equal(T[4], 'end 0:02.86');
    assert.ok(!T.includes('line:12') && !T.includes('exit'), r.stdout);
  });

  test('an attempt that ended inside an unfinished route\'s fight gets that fight with died after', t => {
    const s = setup(t, { record2: true });
    a609(s); withFights(s);
    const r = O(s, 'st04m609', '--route', 'attempts-only');
    assert.equal(r.status, 0, r.stderr);
    const L = lines(r);
    assert.match(L[L.length - 2], /\[fight 2\]\s+died after 2\.00 s, 0 kills, 0 damage taken/);
    assert.match(L[L.length - 1], /^end /);
  });

  test('--route takes a name and a unique id prefix', t => {
    const s = setup(t, { record2: true });
    a607(s); withFights(s);
    const base = O(s, 'st04m607');
    s.edit(d => { d.routes.find(r => r.id === 'attempts-only').name = 'side branch'; });
    const byName = O(s, 'st04m607', '--route', 'side branch');
    const byPrefix = O(s, 'st04m607', '--route', 'att');
    assert.equal(byName.status, 0, byName.stderr);
    assert.equal(byPrefix.status, 0, byPrefix.stderr);
    assert.equal(byName.stdout, byPrefix.stdout);
    assert.equal(byName.stdout, base.stdout);
  });

  test('--route nope fails listing the routes with their names', t => {
    const s = setup(t, { record2: true });
    s.edit(d => { d.routes.find(r => r.id === 'attempts-only').name = 'side branch'; });
    const r = O(s, 'st04m602', '--route', 'nope');
    assert.equal(r.status, 1);
    assert.equal(r.stderr.split('\n')[0], 'no route nope in fights.json (routes: record, attempts-only (side branch), record2)');
    assert.equal(r.stdout, '');
  });

  test('--route reaches a route of another category', t => {
    const s = setup(t, { record2: true });
    a607(s);
    s.edit(d => { d.routes.push({ ...NOMO }); });
    const r = O(s, 'st04m607', '--route', 'nomo');
    assert.equal(r.status, 0, r.stderr);
    assert.ok(texts(r).includes('no fights on nomo: routes fights --propose st04m607 --route nomo --write'), r.stdout);
  });

  test('the default fit only looks at the run\'s category', t => {
    const s = setup(t, { record2: true });
    a607(s);
    s.edit(d => { d.routes.unshift({ ...NOMO }); });
    const r = O(s, 'st04m607');
    assert.equal(r.status, 0, r.stderr);
    assert.ok(texts(r).includes('no fights on attempts-only: routes fights --propose st04m607 --route attempts-only --write'), r.stdout);
    assert.doesNotMatch(r.stdout, /nomo/);
  });

  test('--json keeps the steps as rows and puts the propose message on stderr', t => {
    const s = setup(t, { record2: true });
    a607(s);
    const r = O(s, 'st04m607', '--json');
    const steps = json(r).rows;
    assert.ok(Array.isArray(steps));
    assert.deepEqual(steps.filter(x => x.kind === 'milestone').map(x => x.id), ['start', 'tag:3', 'tag:4']);
    assert.ok(!steps.some(x => x.kind === 'fight'));
    assert.ok(r.stderr.includes('no fights on attempts-only: routes fights --propose st04m607 --route attempts-only --write'), r.stderr);
  });

  test('a finished run that follows no route by units falls back to the fight fit', t => {
    const s = setup(t, { record2: true });
    addAttempt(s.sb, 'st04m610', { t3: 95, t4: 20, end: 170 });
    const r = O(s, 'st04m610');
    assert.equal(r.status, 0, r.stderr);
    assert.ok(lines(r).some(l => l.includes('[fight 1]')), r.stdout);
    assert.doesNotMatch(r.stdout, /no fights on/);
  });

  test('a catalogue with no units on its routes fits by fights as before', t => {
    const s = setup(t, { record2: true });
    s.edit(d => { for (const r of d.routes) delete r.units; });
    const r = O(s, 'st04m602');
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(texts(r), R602);
  });

  test('a finished run on a finished route ranks before unfinished ones', t => {
    const s = setup(t, { record2: true });
    withFights(s);
    const r = O(s, 'st04m602');
    assert.equal(r.status, 0, r.stderr);
    assert.ok(lines(r).some(l => l.includes('[fight 1]')), r.stdout);
    assert.ok(!lines(r).some(l => l.includes('[fight 2]')), r.stdout);
  });

  test('an early attempt that is a prefix of every route fits the finished route with the most fights', t => {
    const s = setup(t, { record2: true });
    const r = O(s, 'st04m601');
    assert.equal(r.status, 0, r.stderr);
    assert.ok(lines(r).some(l => /\[fight 1\]\s+0\.71 s/.test(l)), r.stdout);
    assert.ok(texts(r).includes('tag:3'), r.stdout);
    assert.doesNotMatch(r.stdout, /no fights on/);
  });

  test('no routes for the category', t => {
    const s = setup(t, { record2: true });
    s.edit(d => { for (const r of d.routes) r.cat = 'o'; });
    const r = O(s, 'st04m602');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /fights\.json has no routes for category m/);
  });
});
