// BL24 AC13: the route-sandbox table commands of the stats group (fights, attempts, sections) print --json as
// { rows, ...extras }, and the old top-level names are gone. (regions, bursts, groups, herding, weapons and brief are
// checked in query-cli.test.mjs, next to their fixtures; pickups and ammo in their own files.)
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { setup, addAttempt, json } from '../helpers/route-sandbox.mjs';
import { assertShape } from '../helpers/json-shape.mjs';

const pair = x => `${x.from}>${x.to}`;

describe('stats group --json: { rows, ...extras } (BL24 AC13)', () => {
  test('stats group --json: every table command is { rows, ...extras } and the old names are gone', async (t) => {
    const s = setup(t, { record2: true });
    addAttempt(s.sb, 'st04m607', { t3: 20, t4: 95, end: 165 });
    s.edit(d => {
      d.fights.push({ id: 'fight-2', name: 'fight 2', from: 'tag:3', to: 'tag:4' });
      d.routes.find(r => r.id === 'attempts-only').fights = ['fight-2'];
    });

    await t.test('stats fights', () => {
      const out = json(s.q('stats', 'fights', '--cat', 'm', '--json'));
      assertShape(out, { gone: [] }, 'stats fights');
      assert.equal(Array.isArray(out), false);
      assert.deepEqual(Object.keys(out.rows[0]).sort(), ['endTic', 'from', 'id', 'name', 'route', 'startTic', 'to']);
    });

    await t.test('stats fights --route', () => {
      const out = json(s.q('stats', 'fights', '--cat', 'm', '--route', 'attempts-only', '--json'));
      assertShape(out, {}, 'stats fights --route');
      assert.deepEqual(out.rows.map(x => `${x.route}/${x.id}`), ['attempts-only/fight-2']);
    });

    await t.test('stats attempts', () => {
      const out = json(s.q('stats', 'attempts', '--cat', 'm', '--json'));
      assertShape(out, { extras: ['routes', 'attempts', 'summary', 'noTrace'], gone: ['fights'] }, 'stats attempts');
      assert.deepEqual(out.rows.map(f => f.id), ['fight-1', 'fight-2']);
      assert.ok('fights' in out.routes[0], 'routes[0].fights');
    });

    await t.test('stats attempts --route', () => {
      const out = json(s.q('stats', 'attempts', '--cat', 'm', '--route', 'attempts-only', '--json'));
      assertShape(out, { extras: ['routes', 'attempts', 'summary', 'noTrace'], gone: ['fights'] }, 'stats attempts --route');
      assert.deepEqual(out.rows.map(f => f.id), ['fight-2']);
      assert.deepEqual(out.routes.map(r => r.id), ['attempts-only']);
    });

    await t.test('stats sections', () => {
      const out = json(s.q('stats', 'sections', '--cat', 'm', '--json'));
      assertShape(out, { extras: ['pbRoute'], gone: ['sections'] }, 'stats sections');
      assert.deepEqual(out.rows.map(pair), ['start>tag:3', 'tag:3>tag:4', 'tag:4>line:12', 'line:12>exit']);
    });

    await t.test('stats sections --route', () => {
      const out = json(s.q('stats', 'sections', '--cat', 'm', '--route', 'attempts-only', '--json'));
      assertShape(out, { extras: ['route', 'reference', 'total'], gone: ['sections'] }, 'stats sections --route');
    });

    await t.test('stats sections --route, owner never ran it', () => {
      const out = json(s.q('stats', 'sections', '--cat', 'm', '--route', 'record2', '--json'));
      assert.deepEqual(out, { note: 'no run of yours on route record2: sections has nothing to show', rows: [] });
    });
  });
});

// BL24 AC14: run outline prints its --json as { rows } (the steps); the old top-level steps array is gone.
describe('run outline --json: { rows } (BL24 AC14)', () => {
  test('run outline --json is { rows }', async (t) => {
    const s = setup(t, { record2: true });
    addAttempt(s.sb, 'st04m607', { t3: 20, t4: 95, end: 165 });
    s.edit(d => {
      d.fights.push({ id: 'fight-2', name: 'fight 2', from: 'tag:3', to: 'tag:4' });
      d.routes.find(r => r.id === 'attempts-only').fights = ['fight-2'];
    });
    const O = (...a) => json(s.q('run', 'outline', ...a, '--cat', 'm', '--json'));
    const ids = out => out.rows.filter(x => x.kind === 'milestone').map(x => x.id);

    await t.test('outline of a run on the default route', () => {
      const out = O('st04m602');
      assertShape(out, { min: 4 }, 'run outline st04m602');
      assert.equal(out.steps, undefined);
      assert.ok(out.rows.some(x => x.kind === 'fight'), 'a fight row');
    });

    await t.test('outline of an attempt', () => {
      const out = O('st04m607');
      assertShape(out, { min: 4 }, 'run outline st04m607');
      assert.equal(out.steps, undefined);
      assert.deepEqual(ids(out).slice(0, 3), ['start', 'tag:3', 'tag:4']);
    });

    await t.test('outline --route', () => {
      const out = O('st04m607', '--route', 'record2');
      assertShape(out, { min: 3 }, 'run outline --route');
      assert.equal(out.steps, undefined);
      assert.deepEqual(ids(out).slice(0, 3), ['start', 'tag:3', 'tag:4']);
    });
  });
});
