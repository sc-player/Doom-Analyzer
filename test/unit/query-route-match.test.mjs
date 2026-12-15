// BL23 AC10: `routes list --match <run>` on the catalogue: finished and furthest columns, --route, the live branch table.
// An attempt matches a route when its completed units are a prefix of (or equal to) the route's units; a finished run needs equality.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { setup, addAttempt, json } from '../helpers/route-sandbox.mjs';
import { routeId } from '../../scripts/lib/routecatalogue.mjs';

const splitCells = l => l.trim().split(/ {2,}/);
function cells(stdout, key) {
  const lines = stdout.split('\n');
  const h = lines.find(l => l.startsWith('route ') && l.includes(' units'));
  assert.ok(h, `no table header in:\n${stdout}`);
  const row = lines.find(l => l === key || l.startsWith(key + '  '));
  assert.ok(row, `no row ${key} in:\n${stdout}`);
  return { header: splitCells(h), row: splitCells(row) };
}
const byId = (d, id) => d.rows.find(r => r.id === id);
// BL28: a route with an unnamed unit gets no auto name, so the built fixture names its units (milestones, whole keys)
const NAMED = { map: 'strg/strg04', fights: [], routes: [], milestones: { 'tag:3': 'door', 'tag:4': 'lift', 'exit+line:12+tag:4': 'lift and exit', 'exit+line:12+tag:3': 'door and exit' } };
const NOMO = { id: 'nomo', cat: 'o', units: ['tag:3', 'tag:4'], fights: [] };

describe('routes list --match on the catalogue (BL23 AC10)', () => {
  test('--match gives an unfinished route it equals match true, finished false and its furthest unit', t => {
    const s = setup(t);
    const d = json(s.q('routes', 'list', '--cat', 'm', '--match', 'someplayer/st04m604', '--json'));
    const e = byId(d, 'attempts-only');
    assert.equal(e.match, true);
    assert.equal(e.differs, null);
    assert.equal(e.finished, false);
    assert.equal(e.furthest, 'tag:4');
  });

  test('--match gives a finished route finished true and furthest = its last unit', t => {
    const s = setup(t);
    const d = json(s.q('routes', 'list', '--cat', 'm', '--match', 'st04m602', '--json'));
    const rec = byId(d, 'record'), only = byId(d, 'attempts-only');
    assert.equal(rec.match, true);
    assert.equal(rec.finished, true);
    assert.equal(rec.furthest, 'exit+line:12+tag:4');
    assert.equal(only.match, false);
    assert.equal(only.finished, false);
  });

  test('--match text has the columns route units finished furthest match differs', t => {
    const s = setup(t);
    const r = s.q('routes', 'list', '--cat', 'm', '--match', 'someplayer/st04m604');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.split('\n')[0], 'someplayer/st04m604: 2 units');
    const only = cells(r.stdout, 'attempts-only');
    assert.deepEqual(only.header, ['route', 'units', 'finished', 'furthest', 'match', 'differs']);
    assert.deepEqual(only.row, ['attempts-only', 'tag:3 > tag:4', 'no', 'tag:4', 'yes']);
    assert.deepEqual(cells(r.stdout, 'record').row, ['record', 'tag:3 > exit + line:12 + tag:4', 'yes', 'exit', '-', 'at 1: exit + line:12 + tag:4 vs tag:4']);
  });

  test('--match --csv has the same columns', t => {
    const s = setup(t);
    const r = s.q('routes', 'list', '--cat', 'm', '--match', 'someplayer/st04m604', '--csv');
    assert.equal(r.status, 0, r.stderr);
    const lines = r.stdout.split('\n');
    assert.equal(lines[0], 'route,units,finished,furthest,match,differs');
    assert.ok(lines.some(l => l.startsWith('attempts-only,tag:3 > tag:4,no,tag:4,yes')), r.stdout);
  });

  test('--match: an attempt whose completed units are a prefix of a route matches it', t => {
    const s = setup(t);
    addAttempt(s.sb, 'st04m606', { t3: 20, end: 120 });
    const r = s.q('routes', 'list', '--cat', 'm', '--match', 'st04m606', '--json');
    const d = json(r);
    for (const id of ['record', 'attempts-only']) {
      assert.equal(byId(d, id).match, true, id);
      assert.equal(byId(d, id).differs, null, id);
    }
    assert.doesNotMatch(s.q('routes', 'list', '--cat', 'm', '--match', 'st04m606').stdout, /no route matches/);
  });

  test('--match: an attempt that went another way names the first differing unit', t => {
    const s = setup(t);
    addAttempt(s.sb, 'st04m606', { t3: 20, end: 120 });
    s.edit(d => d.routes.push({ id: 'other', cat: 'm', units: ['tag:9', 'tag:4'], fights: [] }));
    const d = json(s.q('routes', 'list', '--cat', 'm', '--match', 'st04m606', '--json'));
    assert.equal(byId(d, 'other').match, false);
    assert.deepEqual(byId(d, 'other').differs, { at: 0, routeUnit: 'tag:9', runUnit: 'tag:3' });
  });

  test('--match: an attempt longer than a route does not match it', t => {
    const s = setup(t);
    s.edit(d => d.routes.push({ id: 'first-unit', cat: 'm', units: ['tag:3'], fights: [] }));
    const d = json(s.q('routes', 'list', '--cat', 'm', '--match', 'someplayer/st04m604', '--json'));
    assert.equal(byId(d, 'first-unit').match, false);
    assert.deepEqual(byId(d, 'first-unit').differs, { at: 1, routeUnit: null, runUnit: 'tag:4' });
  });

  test('--match: a finished run against an unfinished route names where they differ', t => {
    const s = setup(t);
    const d = json(s.q('routes', 'list', '--cat', 'm', '--match', 'st04m602', '--json'));
    assert.deepEqual(byId(d, 'attempts-only').differs, { at: 1, routeUnit: 'tag:4', runUnit: 'exit+line:12+tag:4' });
  });

  test('--match: a finished run is not a prefix match (equality)', t => {
    const s = setup(t);
    // someplayer/st04m603 finished with [exit+line:12+tag:3]; no route equals it
    s.edit(d => d.routes.push({ id: 'longer', cat: 'm', units: ['exit+line:12+tag:3', 'tag:4'], fights: [] }));
    const d = json(s.q('routes', 'list', '--cat', 'm', '--match', 'someplayer/st04m603', '--json'));
    assert.equal(byId(d, 'longer').match, false);
  });

  test('--match: an attempt equal to a shorter unfinished route matches it, with its finished flag and furthest unit', t => {
    const s = setup(t);
    addAttempt(s.sb, 'st04m606', { t3: 20, end: 120 });
    s.edit(d => d.routes.push({ id: 'first-unit', cat: 'm', units: ['tag:3'], fights: [] }));
    const d = json(s.q('routes', 'list', '--cat', 'm', '--match', 'st04m606', '--json'));
    assert.deepEqual(d.rows.map(r => r.id), ['record', 'attempts-only', 'first-unit']);
    const e = byId(d, 'first-unit');
    assert.equal(e.match, true);
    assert.equal(e.finished, false);
    assert.equal(e.furthest, 'tag:3');
    assert.equal(byId(d, 'attempts-only').match, true);
    assert.equal(byId(d, 'record').match, true);
  });

  test('--match on a built catalogue reads the stored name, finished flag and furthest', t => {
    const s = setup(t, { fights: NAMED });
    assert.equal(s.q('routes', 'build', '--cat', 'm').status, 0);
    const d = json(s.q('routes', 'list', '--cat', 'm', '--match', 'someplayer/st04m604', '--json'));
    const idOnly = routeId('m', ['tag:3', 'tag:4']), idRec = routeId('m', ['tag:3', 'exit+line:12+tag:4']);
    const e = byId(d, idOnly);
    assert.ok(e, JSON.stringify(d.rows.map(r => r.id)));
    assert.equal(e.match, true);
    assert.equal(e.finished, false);
    assert.equal(e.furthest, 'tag:4');
    const stored = s.doc().routes.find(r => r.id === idOnly).name;
    assert.ok(stored && stored !== idOnly);
    assert.equal(e.name, stored);
    assert.equal(byId(d, idRec).finished, true);
  });

  test('--match leaves out routes without units and says so', t => {
    const s = setup(t);
    s.edit(d => d.routes.push({ id: 'old', cat: 'm', fights: ['fight-1'] }));
    const d = json(s.q('routes', 'list', '--cat', 'm', '--match', 'someplayer/st04m604', '--json'));
    assert.ok(!d.rows.map(r => r.id).includes('old'));
    assert.match(s.q('routes', 'list', '--cat', 'm', '--match', 'someplayer/st04m604').stdout,
      /1 route without units left out \(re-propose them to keep their units\)/);
  });

  test('--match lists only the category\'s routes', t => {
    const s = setup(t);
    s.edit(d => d.routes.push(NOMO));
    const d = json(s.q('routes', 'list', '--cat', 'm', '--match', 'someplayer/st04m604', '--json'));
    assert.deepEqual(d.rows.map(r => r.id), ['record', 'attempts-only']);
  });

  test('--match --route limits the table to that route', t => {
    const s = setup(t);
    const d = json(s.q('routes', 'list', '--cat', 'm', '--match', 'someplayer/st04m604', '--route', 'attempts-only', '--json'));
    assert.equal(d.rows.length, 1);
    assert.equal(d.rows[0].id, 'attempts-only');
    assert.equal(d.rows[0].match, true);
    const r = s.q('routes', 'list', '--cat', 'm', '--match', 'someplayer/st04m604', '--route', 'attempts-only');
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stdout, /^record( |$)/m);
    assert.equal(r.stdout.split('\n')[0], 'someplayer/st04m604: 2 units');
  });

  test('--match --route takes a route\'s name', t => {
    const s = setup(t);
    s.edit(d => { d.routes.find(r => r.id === 'attempts-only').name = 'side branch'; });
    const d = json(s.q('routes', 'list', '--cat', 'm', '--match', 'someplayer/st04m604', '--route', 'side branch', '--json'));
    assert.equal(d.rows.length, 1);
    assert.equal(d.rows[0].id, 'attempts-only');
    assert.equal(d.rows[0].name, 'side branch');
  });

  test('--match --route takes a unique id prefix of 3+ characters', t => {
    const s = setup(t);
    const d = json(s.q('routes', 'list', '--cat', 'm', '--match', 'someplayer/st04m604', '--route', 'att', '--json'));
    assert.deepEqual(d.rows.map(r => r.id), ['attempts-only']);
  });

  test('--match --route works on a route of another category', t => {
    const s = setup(t);
    s.edit(d => d.routes.push(NOMO));
    const d = json(s.q('routes', 'list', '--cat', 'm', '--match', 'someplayer/st04m604', '--route', 'nomo', '--json'));
    assert.deepEqual(d.rows.map(r => r.id), ['nomo']);
    assert.equal(d.rows[0].match, true);
    assert.equal(d.rows[0].finished, false);
  });

  test('--match --route says when the one route does not match', t => {
    const s = setup(t);
    const r = s.q('routes', 'list', '--cat', 'm', '--match', 'someplayer/st04m602', '--route', 'attempts-only');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /no route matches someplayer\/st04m602/);
    assert.equal(r.stdout.split('\n').filter(l => l.startsWith('attempts-only')).length, 1);
    assert.doesNotMatch(r.stdout, /^record( |$)/m);
  });

  test('--match --route nope fails listing the route ids', t => {
    const s = setup(t);
    const r = s.q('routes', 'list', '--cat', 'm', '--match', 'someplayer/st04m604', '--route', 'nope');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /no route nope in fights\.json \(routes: .*record.*attempts-only/);
  });

  test('the branch table is computed from the runs, not the catalogue', t => {
    const a = setup(t), b = setup(t);
    for (const x of [a, b]) addAttempt(x.sb, 'st04m607', { t3: 20, t4: 95, end: 165 });   // splits the user's rows after tag:3
    b.edit(d => d.routes.push({ id: 'ghost-unfinished', cat: 'm', units: ['tag:3', 'tag:9'], fights: [] }));
    const da = json(a.q('routes', 'list', '--cat', 'm', '--json')), db = json(b.q('routes', 'list', '--cat', 'm', '--json'));
    assert.deepEqual(db.branches, da.branches);
    assert.ok(!JSON.stringify(db.branches).includes('tag:9'));
    assert.match(b.q('routes', 'list', '--cat', 'm').stdout, /where runs split/);
  });

  test('the branch table shows the split of a run that is on no catalogue route', t => {
    const s = setup(t);
    addAttempt(s.sb, 'st04m607', { t3: 20, t4: 95, end: 165 });   // splits the user's rows after tag:3
    s.edit(d => { d.routes = d.routes.filter(r => r.id === 'record'); });
    const d = json(s.q('routes', 'list', '--cat', 'm', '--json'));
    assert.deepEqual(d.branches[0].after, ['tag:3']);
    assert.deepEqual(d.branches[0].sides.map(x => x.key).sort(), ['exit+line:12+tag:4', 'tag:4']);
  });

  test('routes list --match refuses --by and --owner', t => {
    const s = setup(t);
    const by = s.q('routes', 'list', '--match', 'st04m602', '--by', 'regions');
    assert.equal(by.status, 1);
    assert.match(by.stderr, /routes list takes no --by/);
    assert.equal(s.q('routes', 'list', '--match', 'st04m602', '--owner', 'someplayer').status, 1);
  });
});
