// BL23 review regressions: a catalogue route with no `units` array (legacy / hand-made) and a route with no `cat` (UV Max).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { setup, json } from '../helpers/route-sandbox.mjs';

const LEGACY = { id: 'legacy', cat: 'm', fights: ['fight-1'] };
const withLegacy = s => s.edit(d => { d.routes.push({ ...LEGACY }); });

describe('a route without units in fights.json (BL23 review)', () => {
  test('regression: stats fights --build throws a TypeError on a route with no units', t => {
    const s = setup(t);
    withLegacy(s);
    const r = s.q('stats', 'fights', '--build', '--cat', 'm');
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stderr, /TypeError/);
  });

  test('regression: stats fights --build leaves a route with no units out of the fight data and builds the others', t => {
    const s = setup(t);
    withLegacy(s);
    const r = s.q('stats', 'fights', '--build', '--cat', 'm');
    assert.equal(r.status, 0, r.stderr);
    const path = r.stdout.match(/(?:wrote|unchanged) (.*fight-data\.json)/)?.[1];
    assert.ok(path, r.stdout);
    const data = JSON.parse(readFileSync(path, 'utf8'));
    const ids = data.routes.map(x => x.id);
    assert.ok(ids.includes('record'), ids.join(','));
    assert.ok(!ids.includes('legacy'), ids.join(','));
  });

  test('regression: stats attempts and the stats fights PB view do not throw on a route with no units', t => {
    const s = setup(t);
    withLegacy(s);
    for (const args of [['stats', 'attempts', '--cat', 'm'], ['stats', 'fights', '--cat', 'm']]) {
      const r = s.q(...args);
      assert.equal(r.status, 0, `${args.join(' ')}: ${r.stderr}`);
      assert.doesNotMatch(r.stderr, /TypeError/);
    }
  });

  test('regression: routes list does not throw on a route with no units', t => {
    const s = setup(t);
    withLegacy(s);
    const r = s.q('routes', 'list', '--cat', 'm');
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stderr, /TypeError/);
  });
});

describe('a route with no cat is UV Max (BL23 review)', () => {
  test('regression: routes build then routes list --cat m shows a cat-less route once', t => {
    const s = setup(t, {
      others: false,
      fights: {
        map: 'strg/strg04',
        fights: [{ id: 'fight-1', name: 'fight 1', from: 'start', to: 'tag:3' }],
        routes: [{ id: 'record', fights: ['fight-1'], units: ['tag:3', 'exit+line:12+tag:4'] }],
      },
    });
    const b = s.q('routes', 'build');
    assert.equal(b.status, 0, b.stderr);
    const d = json(s.q('routes', 'list', '--cat', 'm', '--json'));
    const rows = Array.isArray(d) ? d : (d.routes ?? []);
    assert.equal(rows.filter(x => x.id === 'record').length, 1, JSON.stringify(rows.map(x => x.id)));
    assert.equal(rows.length, 1, JSON.stringify(rows.map(x => x.id)));
  });
});
