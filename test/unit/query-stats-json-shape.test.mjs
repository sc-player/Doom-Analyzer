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
      assert.deepEqual(Object.keys(out.rows[0]).sort(), ['end', 'from', 'id', 'name', 'route', 'start', 'to']);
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
