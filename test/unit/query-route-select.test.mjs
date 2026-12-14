// BL23 AC11: `stats attempts` and `stats fights --build` on the catalogue, with --route.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { setup, addAttempt, json } from '../helpers/route-sandbox.mjs';

const ids = d => d.routes.map(r => r.id);
const view = (s, owner) => join(s.md, owner ? `${owner}m` : 'strg04m', 'analysis', 'fight-data.json');
const data = (s, owner) => JSON.parse(readFileSync(view(s, owner), 'utf8'));
const S = (s, ...a) => s.q('stats', 'attempts', '--cat', 'm', ...a);
const B = (s, ...a) => s.q('stats', 'fights', '--build', '--cat', 'm', ...a);
const withAttempt = t => {
  const s = setup(t, { record2: true });
  addAttempt(s.sb, 'st04m607', { t3: 20, t4: 95, end: 165 });
  return s;
};

describe('stats attempts and stats fights --build on the catalogue (BL23 AC11)', () => {
  test('stats attempts lists an unfinished route with finished false and its attempt', t => {
    const s = withAttempt(t);
    const d = json(S(s, '--json'));
    const only = d.routes.find(r => r.id === 'attempts-only');
    assert.equal(only.finished, false);
    assert.equal(only.attempts, 1);
    assert.equal(only.runs, 0);
    assert.equal(d.routes.find(r => r.id === 'record').finished, true);
    assert.equal(d.routes.find(r => r.id === 'record2').finished, true);
  });

  test('stats attempts: a route without fights lists no fights and is not an error', t => {
    const s = withAttempt(t);
    const d = json(S(s, '--json'));
    assert.deepEqual(d.routes.find(r => r.id === 'attempts-only').fights, []);
    const r = S(s);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /route attempts-only: 1 attempts, 0 finished runs/);
  });

  test('stats attempts --route limits to one route', t => {
    const s = withAttempt(t);
    const d = json(S(s, '--route', 'attempts-only', '--json'));
    assert.deepEqual(ids(d), ['attempts-only']);
    assert.deepEqual(d.attempts.map(a => a.name).sort(), ['st04m601', 'st04m607']);
    for (const a of d.attempts) assert.deepEqual(a.routes, ['attempts-only']);
    const text = S(s, '--route', 'attempts-only');
    assert.equal(text.stdout.split('\n').filter(l => l.startsWith('route ')).length, 1);
  });

  test('stats attempts --route lists only the fights that route uses', t => {
    const s = setup(t, { record2: true });
    assert.deepEqual(json(S(s, '--route', 'record2', '--json')).fights, []);
    assert.deepEqual(json(S(s, '--route', 'record', '--json')).fights.map(f => f.id), ['fight-1']);
  });

  test('stats attempts --route takes a name and a unique id prefix', t => {
    const s = setup(t, { record2: true });
    s.edit(d => { d.routes.find(r => r.id === 'attempts-only').name = 'side branch'; });
    assert.deepEqual(ids(json(S(s, '--route', 'side branch', '--json'))), ['attempts-only']);
    assert.deepEqual(ids(json(S(s, '--route', 'att', '--json'))), ['attempts-only']);
  });

  test('stats attempts --route nope fails listing the route ids', t => {
    const s = setup(t);
    const r = S(s, '--route', 'nope');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /no route nope in fights\.json \(routes: .*record.*attempts-only/);
    assert.equal(r.stdout, '');
  });

  test('--route reaches a route of another category and skips the no-routes failure', t => {
    const s = setup(t);
    s.edit(d => { d.routes = [{ id: 'nomo', cat: 'o', units: ['tag:3', 'tag:4'], fights: [] }]; });
    const r = S(s);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /fights\.json has no routes for category m/);
    assert.deepEqual(ids(json(S(s, '--route', 'nomo', '--json'))), ['nomo']);
  });

  test('stats attempts without --route is unchanged', t => {
    const s = withAttempt(t);
    const d = json(S(s, '--json'));
    assert.deepEqual(ids(d), ['record', 'attempts-only', 'record2']);
    assert.deepEqual(d.fights.map(f => f.id), ['fight-1']);
  });

  test('stats fights --build lists an unfinished route the owner followed, finished false, milestones only', t => {
    const s = withAttempt(t);
    const r = B(s);
    assert.equal(r.status, 0, r.stderr);
    const route = data(s).routes.find(x => x.id === 'attempts-only');
    assert.equal(route.finished, false);
    assert.deepEqual(route.attempts, ['st04m607']);
    assert.ok(route.items.every(i => i.kind === 'milestone'));
  });

  test('stats fights --build --route limits the file to one route', t => {
    const s = withAttempt(t);
    const r = B(s, '--route', 'attempts-only');
    assert.equal(r.status, 0, r.stderr);
    const d = data(s);
    assert.deepEqual(ids(d), ['attempts-only']);
    assert.deepEqual(d.fights, []);
    assert.match(r.stdout, /^wrote /);
    assert.match(r.stdout, /undecided, .* past their route\)/);
  });

  test('--build --route lists the route even when the owner did not follow it', t => {
    const s = setup(t, { record2: true });
    const r = B(s, '--route', 'attempts-only');
    assert.equal(r.status, 0, r.stderr);
    const d = data(s);
    assert.deepEqual(ids(d), ['attempts-only']);
    assert.deepEqual(d.routes[0].runs, []);
    assert.deepEqual(d.routes[0].attempts, ['st04m601']);
    assert.ok(d.routes[0].items.every(i => i.kind === 'milestone'));
  });

  test('--build --route takes a name and a unique id prefix', t => {
    const s = setup(t, { record2: true });
    s.edit(d => { d.routes.find(r => r.id === 'attempts-only').name = 'side branch'; });
    assert.equal(B(s, '--route', 'side branch').status, 0);
    assert.deepEqual(ids(data(s)), ['attempts-only']);
    rmSync(view(s));
    assert.equal(B(s, '--route', 'att').status, 0);
    assert.deepEqual(ids(data(s)), ['attempts-only']);
  });

  test('--build --route for a route with fights keeps its fight items', t => {
    const s = setup(t, { record2: true });
    assert.equal(B(s, '--route', 'record').status, 0);
    const d = data(s);
    assert.deepEqual(ids(d), ['record']);
    const fight = d.routes[0].items.find(i => i.kind === 'fight' && i.id === 'fight-1');
    assert.ok(fight);
    assert.equal(fight.through, 2);
    assert.deepEqual(d.fights.map(f => f.id), ['fight-1']);
  });

  test('--build --route nope fails and writes nothing', t => {
    const s = setup(t, { record2: true });
    assert.equal(B(s).status, 0);
    const before = readFileSync(view(s));
    const r = B(s, '--route', 'nope');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /no route nope in fights\.json/);
    assert.doesNotMatch(r.stderr, /usage/);
    assert.deepEqual(readFileSync(view(s)), before);
  });

  test('--build --route twice says unchanged and keeps the bytes', t => {
    const s = withAttempt(t);
    assert.equal(B(s, '--route', 'attempts-only').status, 0);
    const before = readFileSync(view(s));
    const r = B(s, '--route', 'attempts-only');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /unchanged/);
    assert.deepEqual(readFileSync(view(s)), before);
  });

  test('--build --owner someplayer --route attempts-only', t => {
    const s = setup(t, { record2: true });
    rmSync(view(s));
    const r = B(s, '--owner', 'someplayer', '--route', 'attempts-only');
    assert.equal(r.status, 0, r.stderr);
    const d = data(s, 'someplayer');
    assert.deepEqual(ids(d), ['attempts-only']);
    assert.deepEqual(d.routes[0].attempts, ['st04m604']); // BL19 AC19: the owner's own file keeps bare run names
    assert.ok(!existsSync(view(s)), 'the user\'s file was not touched');
  });

  test('a full build after a --route build restores every route', t => {
    const s = withAttempt(t);
    assert.equal(B(s, '--route', 'attempts-only').status, 0);
    assert.equal(B(s).status, 0);
    assert.deepEqual(ids(data(s)).sort(), ['attempts-only', 'record', 'record2']);
  });

  test('stats fights --describe --route R and stats fights --route R stay usage errors', t => {
    const s = setup(t);
    for (const args of [['--describe', '--route', 'record'], ['--route', 'record']]) {
      const r = s.q('stats', 'fights', ...args);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /PB view/);
    }
  });

  test('an unfinished route is finished false in the fight data whatever the stored flag says', t => {
    const s = withAttempt(t);
    s.edit(d => {
      Object.assign(d.routes.find(r => r.id === 'attempts-only'), { finished: false, furthest: 'tag:4' });
      d.routes.find(r => r.id === 'record').finished = true;
    });
    assert.equal(B(s).status, 0);
    const d = data(s);
    assert.equal(d.routes.find(r => r.id === 'attempts-only').finished, false);
    assert.equal(d.routes.find(r => r.id === 'record').finished, true);
  });
});
