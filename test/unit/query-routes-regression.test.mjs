// BL23 review regressions: a route with no `units` array (legacy), a route with no `cat` (UV Speed), prefix identity.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

import { setup, json, addAttempt } from '../helpers/route-sandbox.mjs';
import { trace } from '../helpers/others-fixture.mjs';
import { routeId } from '../../scripts/lib/routecatalogue.mjs';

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

const NO_CAT = {
  map: 'strg/strg04',
  fights: [{ id: 'fight-1', name: 'fight 1', from: 'start', to: 'tag:3' }],
  routes: [{ id: 'record', fights: ['fight-1'], units: ['tag:3', 'exit+line:12+tag:4'] }],
};
const listed = r => { const d = json(r); assert.ok(Array.isArray(d.rows), `routes list --json has no rows array (keys: ${Object.keys(d)})`); return d.rows; };

describe('a route with no cat is UV Speed (BL23 review, user 2026-12-13)', () => {
  test('regression: routes build then routes list --cat m does not show a cat-less route', t => {
    const s = setup(t, { others: false, fights: NO_CAT });
    const b = s.q('routes', 'build');
    assert.equal(b.status, 0, b.stderr);
    const rows = listed(s.q('routes', 'list', '--cat', 'm', '--json'));
    assert.ok(!rows.some(x => x.id === 'record'), JSON.stringify(rows.map(x => x.id)));
  });

  test('regression: routes build then routes list --cat "" shows the cat-less route once', t => {
    const s = setup(t, { others: false, fights: NO_CAT });
    const b = s.q('routes', 'build');
    assert.equal(b.status, 0, b.stderr);
    const rows = listed(s.q('routes', 'list', '--cat', '', '--json'));
    assert.equal(rows.filter(x => x.id === 'record').length, 1, JSON.stringify(rows.map(x => x.id)));
  });

  test('regression: stats attempts --cat m leaves a cat-less route out', t => {
    const s = setup(t, { others: false, fights: NO_CAT });
    const r = s.q('stats', 'attempts', '--cat', 'm');
    assert.notEqual(r.status, 0, r.stdout);
    assert.match(r.stderr, /no routes for category m/);
  });

  test('regression: stats fights --cat m leaves a cat-less route out', t => {
    const s = setup(t, { others: false, fights: NO_CAT });
    const r = s.q('stats', 'fights', '--cat', 'm');
    assert.notEqual(r.status, 0, r.stdout);
    assert.match(r.stderr, /no routes for category m/);
  });

  test('regression: stats attempts and stats fights with the empty category include a cat-less route', t => {
    const s = setup(t, { others: false, fights: NO_CAT });
    for (const g of ['attempts', 'fights']) {
      const r = s.q('stats', g, '--cat', '');
      assert.doesNotMatch(r.stderr, /no routes for category/, `stats ${g}: ${r.stderr}`);
    }
  });
});

describe('an extended unfinished route keeps its identity (BL23 prefix identity, user 2026-12-13)', () => {
  // an attempt with tag 3, tag 4 and a secret (a third unit), the secret more than 2 s after tag 4 and the end 70+ tics later
  const addLongAttempt = (s, stem) => {
    const rows = [];
    for (let tic = 0; tic <= 300; tic++) rows.push({ tic, sector: 1 });
    rows.push({ tic: 20, type: 'line_use', sector: 1, detail: 'line=10;special=38;tag=3' });
    rows.push({ tic: 95, type: 'line_use', sector: 2, detail: 'line=11;special=103;tag=4' });
    rows.push({ tic: 200, type: 'secret', sector: 2, detail: '' });
    rows.sort((a, b) => a.tic - b.tic);
    appendFileSync(join(s.md, 'attempts.csv'), `${stem}.lmp,m,300,0:08.57,death\n`);
    writeFileSync(join(s.md, 'attempts', `${stem}.csv.gz`), gzipSync(trace(rows)));
  };

  test('regression: a later build keeps the id, name and fights of the route an attempt went further on, with no orphan', t => {
    const s = setup(t, { others: false });
    addAttempt(s.sb, 'st04m607', { t3: 20, t4: 95, end: 165 });
    const b1 = s.q('routes', 'build');
    assert.equal(b1.status, 0, b1.stderr);
    assert.ok(s.doc().routes.some(x => x.id === 'attempts-only'), JSON.stringify(s.doc().routes.map(x => x.id)));
    s.edit(d => { d.routes.find(x => x.id === 'attempts-only').fights = ['fight-1']; });
    const before = s.doc().routes.find(x => x.id === 'attempts-only');
    addLongAttempt(s, 'st04m608');
    const b2 = s.q('routes', 'build');
    assert.equal(b2.status, 0, b2.stderr);
    const after = s.doc().routes;
    const adopted = after.find(x => x.id === 'attempts-only');
    assert.ok(adopted, JSON.stringify(after.map(x => x.id)));
    assert.equal(adopted.units.length, 3, JSON.stringify(adopted.units));
    assert.deepEqual(adopted.units.slice(0, 2), ['tag:3', 'tag:4']);
    assert.deepEqual(adopted.fights, ['fight-1']);
    assert.equal(adopted.name, before.name);
    assert.deepEqual(after.map(x => x.id).sort(), ['attempts-only', 'record']);
    // the id is the old one: it is not the hash of the longer unit list
    assert.notEqual(adopted.id, routeId('m', adopted.units));
    const rows = listed(s.q('routes', 'list', '--cat', 'm', '--json'));
    assert.deepEqual(rows.map(x => x.id).sort(), ['attempts-only', 'record']);
  });
});
