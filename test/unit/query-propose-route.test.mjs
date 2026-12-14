// BL23 AC12: `routes fights --propose <run> --route <id> --write` fills an existing catalogue route; setRouteFights.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { setup, addAttempt, json } from '../helpers/route-sandbox.mjs';
import { assertShape } from '../helpers/json-shape.mjs';

const P = (s, run, route, ...more) => s.q('routes', 'fights', '--propose', run, '--route', route, '--write', '--cat', 'm', ...more);
const fullState = s => s.edit(d => {
  Object.assign(d.routes.find(r => r.id === 'attempts-only'), { name: 'side branch', autoName: true, finished: false, furthest: 'tag:4', owners: ['someplayer'] });
  d.milestones = { 'tag:3': 'first switch' };
});
const route = (d, id) => d.routes.find(r => r.id === id);
const SHORT = { id: 'short', cat: 'm', units: ['tag:3'], finished: false, furthest: 'tag:3', owners: [], fights: [] };

describe('routes fights --propose --route fills an existing catalogue route (BL23 AC12)', () => {
  test('fills an attempts-only route from an attempt, keeping id, name, units and owners', t => {
    const s = setup(t, { record2: true });
    fullState(s);
    const before = s.doc();
    const r = P(s, 'someplayer/st04m604', 'attempts-only');
    assert.equal(r.status, 0, r.stderr);
    const after = s.doc();
    const { fights: bf, reference: br, ...restBefore } = route(before, 'attempts-only');
    const { fights: af, reference: ar, ...restAfter } = route(after, 'attempts-only');
    assert.deepEqual(restAfter, restBefore);
    assert.equal(af.length, 2);
    assert.deepEqual(after.milestones, before.milestones);
    assert.deepEqual(route(after, 'record'), route(before, 'record'));
    assert.deepEqual(route(after, 'record2'), route(before, 'record2'));
  });

  test('the filled route reuses a catalogue fight with the same stretch and adds the new ones', t => {
    const s = setup(t, { record2: true });
    fullState(s);
    const before = s.doc();
    const r = P(s, 'someplayer/st04m604', 'attempts-only');
    assert.equal(r.status, 0, r.stderr);
    const after = s.doc();
    const fs = route(after, 'attempts-only').fights;
    assert.equal(fs[0], 'fight-1');
    assert.notEqual(fs[1], 'fight-1');
    assert.equal(after.fights.length, before.fights.length + 1);
    const nf = after.fights.find(f => f.id === fs[1]);
    assert.equal(nf.from, 'tag:3');
    assert.equal(nf.to, 'tag:4');
    assert.match(r.stdout, /route attempts-only \(2 fights from someplayer\/st04m604, 1 new in the catalogue/);
  });

  test('the reference is the user\'s run on the same unit sequence, else the run itself', t => {
    const a = setup(t, { record2: true });
    fullState(a);
    addAttempt(a.sb, 'st04m607', { t3: 20, t4: 95, end: 165 });
    assert.equal(P(a, 'someplayer/st04m604', 'attempts-only').status, 0);
    assert.equal(route(a.doc(), 'attempts-only').reference, 'st04m607');
    const b = setup(t, { record2: true });
    fullState(b);
    assert.equal(P(b, 'someplayer/st04m604', 'attempts-only').status, 0);
    assert.equal(route(b.doc(), 'attempts-only').reference, 'someplayer/st04m604');
  });

  test('the user\'s own attempt is its own reference', t => {
    const s = setup(t, { record2: true });
    fullState(s);
    addAttempt(s.sb, 'st04m607', { t3: 20, t4: 95, end: 165 });
    const r = P(s, 'st04m607', 'attempts-only');
    assert.equal(r.status, 0, r.stderr);
    const x = route(s.doc(), 'attempts-only');
    assert.equal(x.reference, 'st04m607');
    assert.equal(x.fights.length, 2);
  });

  test('an attempt gives the stretches up to its last unit, none into the unit it was too early to complete', t => {
    const s = setup(t, { record2: true });
    s.edit(d => d.routes.push({ ...SHORT }));
    addAttempt(s.sb, 'st04m608', { t3: 20, t4: 95, end: 120 });
    const n = s.doc().fights.length;
    const r = P(s, 'st04m608', 'short');
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(route(s.doc(), 'short').fights, ['fight-1']);
    assert.equal(s.doc().fights.length, n);
    assert.match(r.stdout, /1 fights from st04m608, 0 new/);
  });

  test('an attempt shorter than its route fills the stretches it completed (prefix)', t => {
    const s = setup(t, { record2: true });
    addAttempt(s.sb, 'st04m606', { t3: 20, end: 120 });
    const r = P(s, 'st04m606', 'attempts-only');
    assert.equal(r.status, 0, r.stderr);
    const x = route(s.doc(), 'attempts-only');
    assert.deepEqual(x.fights, ['fight-1']);
    assert.equal(x.units.length, 2);
  });

  test('a finished run on a finished route proposes every stretch to the exit unit', t => {
    const s = setup(t, { record2: true });
    s.edit(d => { route(d, 'record').fights = []; });
    const before = route(s.doc(), 'record');
    const r = P(s, 'st04m602', 'record');
    assert.equal(r.status, 0, r.stderr);
    const doc = s.doc(), x = route(doc, 'record');
    assert.equal(x.fights.length, 2);
    assert.equal(x.fights[0], 'fight-1');
    assert.equal(doc.fights.find(f => f.id === x.fights[1]).to, 'tag:4');
    assert.equal(x.reference, 'st04m602');
    for (const k of ['finished', 'furthest', 'owners']) assert.deepEqual(x[k], before[k], k);
  });

  test('the route can be named by its name', t => {
    const s = setup(t, { record2: true });
    fullState(s);
    const r = P(s, 'someplayer/st04m604', 'side branch');
    assert.equal(r.status, 0, r.stderr);
    const doc = s.doc();
    assert.equal(route(doc, 'attempts-only').fights.length, 2);
    assert.ok(!doc.routes.some(x => x.id === 'side branch'));
    assert.match(r.stdout, /route attempts-only \(/);
  });

  test('without --write the draft is limited to the route\'s units and nothing is written', t => {
    const s = setup(t, { record2: true });
    s.edit(d => d.routes.push({ ...SHORT }));
    addAttempt(s.sb, 'st04m608', { t3: 20, t4: 95, end: 120 });
    const before = s.bytes();
    const d = json(s.q('routes', 'fights', '--propose', 'st04m608', '--route', 'short', '--cat', 'm', '--json'));
    assertShape(d, { extras: ['map', 'reference'], gone: ['fights'] }, 'routes fights --propose --route');
    assert.equal(d.rows.length, 1);
    assert.equal(d.rows[0].to, 'tag:3');
    assert.deepEqual(s.bytes(), before);
  });

  test('a run that is not on the route is an error naming the route and writes nothing', t => {
    const s = setup(t, { record2: true });
    fullState(s);
    const before = s.bytes();
    const r = P(s, 'st04m602', 'attempts-only');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /st04m602 does not follow route attempts-only/);
    assert.match(r.stderr, /tag:4/);
    assert.deepEqual(s.bytes(), before);
  });

  test('an attempt that went another way is an error', t => {
    const s = setup(t, { record2: true });
    addAttempt(s.sb, 'st04m606', { t3: 20, end: 120 });
    s.edit(d => d.routes.push({ id: 'other', cat: 'm', units: ['tag:9'], fights: [] }));
    const before = s.bytes();
    const r = P(s, 'st04m606', 'other');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /does not follow route other/);
    assert.deepEqual(s.bytes(), before);
  });

  test('a run with no complete unit is an error', t => {
    const s = setup(t, { record2: true });
    const before = s.bytes();
    const r = P(s, 'st04m601', 'attempts-only');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /st04m601 has no complete milestone unit/);
    assert.deepEqual(s.bytes(), before);
  });

  test('a route that already has fights is refused', t => {
    const s = setup(t, { record2: true });
    const before = s.bytes();
    const r = P(s, 'st04m602', 'record');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /route record already exists/);
    assert.deepEqual(s.bytes(), before);
  });

  test('a new route name is added as before', t => {
    const s = setup(t, { record2: true });
    const before = s.doc();
    const r = P(s, 'st04m602', 'fresh');
    assert.equal(r.status, 0, r.stderr);
    const doc = s.doc();
    const x = route(doc, 'fresh');
    assert.ok(x && x.units.length > 0);
    assert.equal(x.fights.length, 2);
    assert.deepEqual(route(doc, 'record'), route(before, 'record'));
    assert.deepEqual(route(doc, 'attempts-only'), route(before, 'attempts-only'));
  });

  test('after the fill, stats fights --build lists the route\'s fights', t => {
    const s = setup(t, { record2: true });
    fullState(s);
    addAttempt(s.sb, 'st04m607', { t3: 20, t4: 95, end: 165 });
    assert.equal(P(s, 'st04m607', 'attempts-only').status, 0);
    assert.equal(s.q('stats', 'fights', '--build', '--cat', 'm').status, 0);
    const d = JSON.parse(readFileSync(join(s.md, 'strg04m', 'analysis', 'fight-data.json'), 'utf8'));
    const x = d.routes.find(r => r.id === 'attempts-only');
    const fi = x.items.filter(i => i.kind === 'fight');
    assert.equal(fi.length, 2);
    assert.equal(fi[0].id, 'fight-1');
    assert.equal(x.finished, false);
  });

  test('after the fill, stats attempts shows the fights of the unfinished route', t => {
    const s = setup(t, { record2: true });
    fullState(s);
    addAttempt(s.sb, 'st04m607', { t3: 20, t4: 95, end: 165 });
    assert.equal(P(s, 'st04m607', 'attempts-only').status, 0);
    const ids = route(s.doc(), 'attempts-only').fights;
    const d = json(s.q('stats', 'attempts', '--cat', 'm', '--json'));
    assert.deepEqual(d.routes.find(r => r.id === 'attempts-only').fights.map(f => f.id), ids);
  });

  test('--write fills the fights only: a second fill of the same route is refused', t => {
    const s = setup(t, { record2: true });
    fullState(s);
    assert.equal(P(s, 'someplayer/st04m604', 'attempts-only').status, 0);
    const first = s.bytes();
    const r = P(s, 'someplayer/st04m604', 'attempts-only');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /route attempts-only already exists/);
    assert.deepEqual(s.bytes(), first);
  });

  test('--route without --write on an unknown name still proposes as before', t => {
    const s = setup(t, { record2: true });
    const before = s.bytes();
    const r = s.q('routes', 'fights', '--propose', 'st04m602', '--route', 'zzz', '--cat', 'm', '--json');
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(s.bytes(), before);
  });
});

describe('setRouteFights (BL23 AC12)', () => {
  const load = async () => {
    const m = await import('../../scripts/lib/fights.mjs');
    assert.equal(typeof m.setRouteFights, 'function', 'setRouteFights is not exported');
    return m.setRouteFights;
  };
  const mk = () => ({
    map: 'strg/strg04',
    fights: [{ id: 'a', name: 'a', from: 'start', to: 'tag:3' }],
    routes: [
      { id: 'r1', cat: 'm', units: ['tag:3', 'x'], fights: ['a'] },
      { id: 'r2', name: 'second', autoName: true, owners: ['p'], finished: false, furthest: 'tag:4', cat: 'm', units: ['tag:3', 'tag:4'], fights: [] },
      { id: 'r3', cat: 'm', fights: [] },
    ],
  });
  const F = (id, from, to, name = id) => ({ id, name, from, to });

  test('setRouteFights fills fights and reference of the route in place', async () => {
    const set = await load();
    const doc = mk();
    const out = set(doc, 'r2', { reference: 'run', fights: [F('f', 'start', 'tag:3'), F('g', 'tag:3', 'tag:4')] });
    assert.deepEqual(out.routes.map(r => r.id), ['r1', 'r2', 'r3']);
    assert.deepEqual(out.routes[1], { ...doc.routes[1], reference: 'run', fights: ['a', 'g'] });
    assert.deepEqual(out.fights.map(f => f.id), ['a', 'g']);
  });

  test('setRouteFights does not change its input', async () => {
    const set = await load();
    const doc = mk(), copy = structuredClone(doc);
    set(doc, 'r2', { reference: 'run', fights: [F('f', 'start', 'tag:3'), F('g', 'tag:3', 'tag:4')] });
    assert.deepEqual(doc, copy);
  });

  test('setRouteFights adds a fight with the same bounds as a catalogue fight as that fight', async () => {
    const set = await load();
    const doc = mk();
    doc.fights.push(F('c', 'tag:3', 'tag:4'));
    const before = structuredClone(doc.fights);
    const out = set(doc, 'r2', { reference: 'run', fights: [F('n', 'tag:3', 'tag:4')] });
    assert.deepEqual(out.routes[1].fights, ['c']);
    assert.deepEqual(out.fights, before);
  });

  test('setRouteFights gives a new fight with a taken name a numbered unique one', async () => {
    const set = await load();
    const doc = mk();
    doc.fights.push(F('y', 'tag:8', 'tag:9'));
    const out = set(doc, 'r2', { reference: 'run', fights: [F('y', 'tag:3', 'tag:4')] });
    const added = out.fights.find(f => f.from === 'tag:3' && f.to === 'tag:4');
    assert.equal(added.name, 'y 2');
    assert.equal(added.id, 'y-2');
  });

  test('setRouteFights rejects a route that has fights, an unknown id, and a route without units', async () => {
    const set = await load();
    const arg = { reference: 'run', fights: [F('f', 'start', 'tag:3')] };
    assert.throws(() => set(mk(), 'r1', arg), /route r1 already exists/);
    assert.throws(() => set(mk(), 'nope', arg), /no route nope/);
    assert.throws(() => set(mk(), 'r3', arg), /route r3 has no units/);
  });
});
