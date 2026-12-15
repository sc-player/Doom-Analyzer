// BL23 AC8, AC9: `query.mjs <map> routes list` reads the routes catalogue in fights.json (counts computed live from the runs);
// with no catalogue it prints a hint instead of building a tree on the fly.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import { withSandbox } from '../helpers/sandbox.mjs';
import { mapWithOthers, simpleTrace } from '../helpers/others-fixture.mjs';
import { routeId } from '../../scripts/lib/routecatalogue.mjs';

const CLI = fileURLToPath(new URL('../../scripts/query.mjs', import.meta.url));
const MAP = 'strg/strg04';
const REC = ['tag:3', 'exit+line:12+tag:4'];
const ONLY = ['tag:3', 'tag:4'];
const P603 = ['exit+line:12+tag:3'];
const UNIT_NAMES = { 'tag:3': 'door', 'tag:4': 'lift', 'exit+line:12+tag:4': 'lift and exit', 'exit+line:12+tag:3': 'door and exit' };
// BL28: a route with an unnamed unit gets no auto name, so the built fixtures name their units (milestones, whole keys)
const NAMED = { map: MAP, fights: [], milestones: UNIT_NAMES, routes: [] };
const NOTE_M = 'no routes catalogue for UV Max [m] in strg/strg04: build it with node scripts/query.mjs strg/strg04 routes build (node scripts/category.mjs update strg/strg04 builds it too)';

// fights: null removes fights.json, an object replaces it, undefined keeps the fixture's own
function setup(t, { user = true, others = true, record2 = false, fights } = {}) {
  const sb = withSandbox(t, {});
  mapWithOthers(sb, { user, others, record2 });
  const md = join(sb.paths.runs, 'strg', 'strg04');
  const file = join(md, 'fights.json');
  if (fights === null) rmSync(file, { force: true });
  else if (fights !== undefined) writeFileSync(file, typeof fights === 'string' ? fights : JSON.stringify(fights, null, 1) + '\n');
  const q = (...args) => {
    const r = spawnSync(process.execPath, [CLI, MAP, ...args], { cwd: sb.root, env: { ...process.env, ...sb.env }, encoding: 'utf8', timeout: 30000 });
    return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
  };
  const doc = () => JSON.parse(readFileSync(file, 'utf8'));
  const edit = fn => { const d = doc(); fn(d); writeFileSync(file, JSON.stringify(d, null, 1) + '\n'); };
  const bytes = () => readFileSync(file);
  return { sb, md, file, q, doc, edit, bytes };
}

// an attempt of the user's: a row in attempts.csv and the kept trace
function addAttempt(sb, stem, { t3, t4 = null, end }) {
  const md = join(sb.paths.runs, 'strg', 'strg04');
  appendFileSync(join(md, 'attempts.csv'), `${stem}.lmp,m,${end},0:05.71,death\n`);
  writeFileSync(join(md, 'attempts', `${stem}.csv.gz`), gzipSync(simpleTrace({ t3, t4, end })));
}

const json = r => { assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };
const splitCells = l => l.trim().split(/ {2,}/);
// the table header and the first row starting with key + two spaces (or equal to key)
function cells(stdout, key) {
  const lines = stdout.split('\n');
  const h = lines.find(l => l.startsWith('route ') && l.includes(' units'));
  assert.ok(h, `no table header in:\n${stdout}`);
  const row = lines.find(l => l === key || l.startsWith(key + '  '));
  assert.ok(row, `no row ${key} in:\n${stdout}`);
  return { header: splitCells(h), row: splitCells(row) };
}
const byId = (d, id) => d.rows.find(r => r.id === id);
const COLS = ['route', 'id', 'finished', 'attempts', 'best', 'furthest', 'fastest', 'owners', 'units'];

describe('query routes list reads the catalogue (BL23 AC8)', () => {
  test('lists one row per catalogue route, finished route first', t => {
    const s = setup(t);
    const d = json(s.q('routes', 'list', '--cat', 'm', '--json'));
    assert.deepEqual(d.rows.map(r => r.id), ['record', 'attempts-only']);
    const rec = d.rows[0], only = d.rows[1];
    assert.equal(rec.name, 'record');
    assert.equal(rec.finished, true);
    assert.equal(rec.furthestUnit, 'exit+line:12+tag:4');
    assert.deepEqual(rec.owners, []);
    assert.deepEqual(rec.runs, ['st04m602']);
    assert.deepEqual(rec.attempts, []);
    assert.equal(rec.bestTics, 95);
    assert.equal(rec.furthestTics, 95);
    assert.equal(only.finished, false);
    assert.equal(only.furthestUnit, 'tag:4');
    assert.deepEqual(only.runs, []);
    assert.deepEqual(only.attempts, []);
    assert.equal(only.bestTics, null);
    assert.equal(only.furthestTics, null);
    assert.deepEqual(d.none, ['st04m601']);
    assert.deepEqual(d.noUnits, []);
  });

  test('a catalogue route nobody of the owner followed is listed with zero counts, in file order after the finished ones with a time', t => {
    const s = setup(t, { record2: true });
    s.edit(d => d.routes.push({ id: 'ghost', cat: 'm', units: ['tag:7', 'exit+line:12'], fights: [] }));
    const d = json(s.q('routes', 'list', '--cat', 'm', '--json'));
    assert.deepEqual(d.rows.map(r => r.id), ['record', 'record2', 'ghost', 'attempts-only']);
    for (const id of ['record2', 'ghost']) {
      const r = byId(d, id);
      assert.deepEqual(r.runs, []);
      assert.deepEqual(r.attempts, []);
      assert.equal(r.bestTics, null);
      assert.equal(r.furthestTics, null);
      assert.equal(r.furthestRun, null);
      assert.equal(r.finished, true);
    }
  });

  test('prints the header line, the column header and the rows in the exact text', t => {
    const s = setup(t);
    const r = s.q('routes', 'list', '--cat', 'm');
    assert.equal(r.status, 0, r.stderr);
    const lines = r.stdout.split('\n');
    const i = lines.indexOf('2 routes: 1 finished (1 finished run), 1 from attempts only; 1 attempt: 0 on a route, 1 early resets');
    assert.ok(i >= 0, r.stdout);
    assert.equal(lines[i + 1], '(an attempt counts on every route its milestones so far match)');
    const rec = cells(r.stdout, 'record');
    assert.deepEqual(rec.header, COLS);
    assert.deepEqual(rec.row, ['record', 'record', '1', '0', '2.71', 'exit', 'st04m602', '-', 'tag:3 > exit + line:12 + tag:4']);
    assert.deepEqual(cells(r.stdout, 'attempts-only').row, ['attempts-only', 'attempts-only', '0', '0', '-', '- (2 units)', '-', '-', 'tag:3 > tag:4']);
  });

  test('--csv has the same columns', t => {
    const s = setup(t);
    const r = s.q('routes', 'list', '--cat', 'm', '--csv');
    assert.equal(r.status, 0, r.stderr);
    const lines = r.stdout.split('\n');
    assert.equal(lines[0], 'route,id,finished,attempts,best,furthest,fastest,owners,units');
    assert.ok(lines[1].startsWith('record,record,1,0,2.71,exit,st04m602,-,'), lines[1]);
  });

  test('built catalogue: names, ids and owners come from the catalogue, counts are live', t => {
    const s = setup(t, { fights: NAMED });
    assert.equal(s.q('routes', 'build', '--cat', 'm').status, 0);
    const rec = routeId('m', REC), p603 = routeId('m', P603), only = routeId('m', ONLY);
    const d = json(s.q('routes', 'list', '--cat', 'm', '--json'));
    assert.deepEqual(d.rows.map(r => r.id), [rec, p603, only]);
    const stored = s.doc().routes;
    for (const r of d.rows) {
      const c = stored.find(x => x.id === r.id);
      assert.equal(r.name, c.name);
      assert.ok(r.name.length > 0);
      assert.notEqual(r.name, r.id);
      assert.doesNotMatch(r.name, /^route \d+$/);
    }
    assert.deepEqual(byId(d, rec).owners, ['', 'someplayer']);
    assert.deepEqual(byId(d, p603).owners, ['someplayer']);
    assert.deepEqual(byId(d, only).owners, ['someplayer']);
    assert.deepEqual(byId(d, rec).runs, ['st04m602']);
    assert.equal(byId(d, rec).bestTics, 95);
    for (const id of [p603, only]) { assert.deepEqual(byId(d, id).runs, []); assert.deepEqual(byId(d, id).attempts, []); }
    assert.equal(byId(d, only).furthestUnit, 'tag:4');
  });

  test('text shows the auto name in the route column and `you, someplayer` in owners', t => {
    const s = setup(t, { fights: NAMED });
    assert.equal(s.q('routes', 'build', '--cat', 'm').status, 0);
    const rec = routeId('m', REC), p603 = routeId('m', P603);
    const stored = s.doc().routes;
    const r = s.q('routes', 'list', '--cat', 'm');
    assert.equal(r.status, 0, r.stderr);
    const a = cells(r.stdout, stored.find(x => x.id === rec).name).row;
    assert.equal(a[0], stored.find(x => x.id === rec).name);
    assert.equal(a[1], rec);
    assert.equal(a[7], 'you, someplayer');
    const b = cells(r.stdout, stored.find(x => x.id === p603).name).row;
    assert.equal(b[1], p603);
    assert.equal(b[7], 'someplayer');
  });

  test('a typed name is shown, an unnamed route shows its id', t => {
    const s = setup(t, { fights: null });
    assert.equal(s.q('routes', 'build', '--cat', 'm').status, 0);
    const rec = routeId('m', REC), p603 = routeId('m', P603);
    s.edit(d => {
      const a = d.routes.find(x => x.id === rec); a.name = 'my route'; delete a.autoName;
      const b = d.routes.find(x => x.id === p603); delete b.name; delete b.autoName;
    });
    const d = json(s.q('routes', 'list', '--cat', 'm', '--json'));
    assert.equal(byId(d, rec).name, 'my route');
    assert.equal(byId(d, p603).name, p603);
    const text = s.q('routes', 'list', '--cat', 'm').stdout;
    assert.equal(cells(text, 'my route').row[1], rec);
    assert.deepEqual(cells(text, p603).row.slice(0, 2), [p603, p603]);
  });

  test('the list is the catalogue, not the runs', t => {
    const s = setup(t, { fights: { map: MAP, fights: [], routes: [{ id: 'x', cat: 'm', units: ['tag:3', 'tag:4'], fights: [] }] } });
    const d = json(s.q('routes', 'list', '--cat', 'm', '--json'));
    assert.deepEqual(d.rows.map(r => r.id), ['x']);
    assert.deepEqual(d.rows[0].attempts, []);
    assert.deepEqual(d.none, ['st04m601']);
    const text = s.q('routes', 'list', '--cat', 'm').stdout;
    assert.ok(text.startsWith('1 route: 0 finished (1 finished run), 1 from attempts only;'), text);
  });

  test("other categories' routes are not listed", t => {
    const s = setup(t);
    s.edit(d => d.routes.push({ id: 'nomo', cat: 'o', units: ['tag:3'], fights: [] }));
    const d = json(s.q('routes', 'list', '--cat', 'm', '--json'));
    assert.deepEqual(d.rows.map(r => r.id), ['record', 'attempts-only']);
  });

  test('an attempt counts on every route it starts, finished or not', t => {
    const s = setup(t, { record2: true });
    addAttempt(s.sb, 'st04m606', { t3: 20, end: 200 });
    const d = json(s.q('routes', 'list', '--cat', 'm', '--json'));
    assert.deepEqual(byId(d, 'record').attempts, ['st04m606']);
    assert.deepEqual(byId(d, 'record2').attempts, ['st04m606']);
    assert.deepEqual(byId(d, 'attempts-only').attempts, ['st04m606']);
    const text = s.q('routes', 'list', '--cat', 'm').stdout;
    assert.ok(text.split('\n').includes('3 routes: 2 finished (1 finished run), 1 from attempts only; 2 attempts: 1 on a route, 1 early resets'), text);
  });

  test("an attempt with no finished match is on the unfinished routes it matches; furthest is the fastest tic to the route's last unit", t => {
    const s = setup(t);
    addAttempt(s.sb, 'st04m607', { t3: 20, t4: 95, end: 200 });
    addAttempt(s.sb, 'st04m608', { t3: 20, t4: 110, end: 200 });
    const d = json(s.q('routes', 'list', '--cat', 'm', '--json'));
    const only = byId(d, 'attempts-only');
    assert.deepEqual([...only.attempts].sort(), ['st04m607', 'st04m608']);
    assert.equal(only.furthestTics, 95);
    assert.equal(only.furthestRun, 'st04m607');
    assert.equal(only.bestTics, null);
    assert.deepEqual(byId(d, 'record').attempts, []);
    assert.equal(cells(s.q('routes', 'list', '--cat', 'm').stdout, 'attempts-only').row[5], '2.71 (2 units)');
  });

  test('the branch table is still computed live from the runs', t => {
    const s = setup(t);
    addAttempt(s.sb, 'st04m607', { t3: 20, t4: 95, end: 200 });
    const r = s.q('routes', 'list', '--cat', 'm', '--json');
    const d = json(r);
    assert.equal(d.branches.length, 1);
    assert.deepEqual(d.branches[0].after, ['tag:3']);
    assert.deepEqual(d.branches[0].sides.map(x => x.key).sort(), ['exit+line:12+tag:4', 'tag:4']);
    assert.ok(d.branches[0].sides.every(x => 'bestTics' in x && !('best' in x)), 'sides carry bestTics');
    assert.match(s.q('routes', 'list', '--cat', 'm').stdout, /where runs split/);
  });

  test('routes without units are left out and named in a note', t => {
    const s = setup(t);
    s.edit(d => d.routes.push({ id: 'legacy', cat: 'm', name: 'old one', fights: [] }));
    const d = json(s.q('routes', 'list', '--cat', 'm', '--json'));
    assert.deepEqual(d.rows.map(r => r.id), ['record', 'attempts-only']);
    assert.deepEqual(d.noUnits, ['legacy']);
    const text = s.q('routes', 'list', '--cat', 'm').stdout.trimEnd().split('\n');
    assert.equal(text.at(-1), '1 route without units left out (re-propose them to keep their units)');
  });

  test("--owner counts that owner's rows and lists only the routes the owner followed", t => {
    const s = setup(t, { record2: true });
    s.edit(d => d.routes.push({ id: 'ghost', cat: 'm', units: ['tag:7', 'exit+line:12'], fights: [] }));
    const d = json(s.q('routes', 'list', '--cat', 'm', '--owner', 'someplayer', '--json'));
    assert.deepEqual(d.rows.map(r => r.id), ['record', 'attempts-only']);
    assert.deepEqual(byId(d, 'record').runs, ['someplayer/st04m602']);
    assert.equal(byId(d, 'record').bestTics, 95);
    const only = byId(d, 'attempts-only');
    assert.deepEqual(only.attempts, ['someplayer/st04m604']);
    assert.equal(only.furthestTics, 95);
    assert.equal(only.furthestRun, 'someplayer/st04m604');
    assert.deepEqual(d.none, []);
    const text = s.q('routes', 'list', '--cat', 'm', '--owner', 'someplayer').stdout;
    assert.ok(text.split('\n').includes('2 routes: 1 finished (2 finished runs), 1 from attempts only; 1 attempt: 1 on a route, 0 early resets'), text);
    assert.doesNotMatch(text, /st04m603/);
  });

  test("the player's own route is listed for the player, with their best", t => {
    const s = setup(t, { fights: null });
    assert.equal(s.q('routes', 'build', '--cat', 'm').status, 0);
    const rec = routeId('m', REC), p603 = routeId('m', P603), only = routeId('m', ONLY);
    const d = json(s.q('routes', 'list', '--cat', 'm', '--owner', 'someplayer', '--json'));
    assert.deepEqual(d.rows.map(r => r.id), [p603, rec, only]);
    assert.deepEqual(d.rows.map(r => r.bestTics), [40, 95, null]);
    assert.deepEqual(byId(d, p603).runs, ['someplayer/st04m603']);
    assert.deepEqual(byId(d, only).attempts, ['someplayer/st04m604']);
    // AC9 O2: the owner's counts come from the owner's rows only, even for a route the user also follows
    assert.deepEqual(byId(d, rec).runs, ['someplayer/st04m602']);
    assert.deepEqual(byId(d, rec).attempts, []);
  });

  test("the user's listing is the same with or without the player's demos", t => {
    const a = setup(t, { record2: true });
    const b = setup(t, { record2: true, others: false });
    assert.deepEqual(json(a.q('routes', 'list', '--cat', 'm', '--json')), json(b.q('routes', 'list', '--cat', 'm', '--json')));
  });

  test('--owner text names runs qualified', t => {
    const s = setup(t);
    const r = s.q('routes', 'list', '--cat', 'm', '--owner', 'someplayer');
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stdout, /(^|[^/\w])st04m60\d/m);
    assert.equal(cells(r.stdout, 'record').row[6], 'someplayer/st04m602');
  });

  test('run outline <run> --route nope fails listing the route ids', t => {
    const s = setup(t);
    const r = s.q('run', 'outline', 'st04m602', '--route', 'nope', '--cat', 'm');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /no route nope in fights\.json \(routes: record, attempts-only\)/);
  });
});

describe('query routes list with no catalogue (BL23 AC9)', () => {
  test('no fights.json prints the build hint and exits 0', t => {
    const s = setup(t, { fights: null });
    const r = s.q('routes', 'list', '--cat', 'm');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, NOTE_M + '\n');
    assert.equal(r.stderr, '');
  });

  test('the note is not built on the fly and writes nothing', t => {
    const s = setup(t, { fights: null });
    const r = s.q('routes', 'list', '--cat', 'm');
    assert.equal(existsSync(s.file), false);
    assert.doesNotMatch(r.stdout, /route 1|routes?:/);
  });

  test('a fights.json with routes only in another category counts as no catalogue', t => {
    const s = setup(t, { fights: { map: MAP, fights: [], routes: [{ id: 'nomo', cat: 'o', units: ['tag:3'], fights: [] }] } });
    const before = s.bytes();
    const r = s.q('routes', 'list', '--cat', 'm');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, NOTE_M + '\n');
    assert.ok(before.equals(s.bytes()));
  });

  test('a fights.json with no routes key counts as no catalogue', t => {
    const s = setup(t, { fights: { map: MAP, fights: [] } });
    const before = s.bytes();
    const r = s.q('routes', 'list', '--cat', 'm');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, NOTE_M + '\n');
    assert.ok(before.equals(s.bytes()));
  });

  test('--json gives empty rows and the note', t => {
    const s = setup(t, { fights: null });
    const d = json(s.q('routes', 'list', '--cat', 'm', '--json'));
    assert.deepEqual(d, { note: NOTE_M, rows: [], branches: [], none: [], noUnits: [] });
  });

  test('--csv prints the note as text', t => {
    const s = setup(t, { fights: null });
    const r = s.q('routes', 'list', '--cat', 'm', '--csv');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, NOTE_M + '\n');
  });

  test('--owner with no catalogue says the same', t => {
    const s = setup(t, { fights: null });
    const r = s.q('routes', 'list', '--cat', 'm', '--owner', 'someplayer');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, NOTE_M + '\n');
  });

  test('the no-PB note still comes first', t => {
    const s = setup(t, { user: false, fights: null });
    const d = json(s.q('routes', 'list', '--cat', 'm', '--json'));
    assert.match(d.note, /PB/);
    assert.match(d.note, /categor/);
    assert.doesNotMatch(d.note, /routes build/);
    assert.deepEqual(Object.keys(d).sort(), ['branches', 'none', 'note', 'rows']);
    assert.deepEqual(d.rows, []);
  });

  test('a catalogue that exists is not announced as missing', t => {
    const s = setup(t);
    assert.doesNotMatch(s.q('routes', 'list', '--cat', 'm').stdout, /no routes catalogue/);
  });

  test('--owner for a player with no demos on the map behaves as for other commands', t => {
    const s = setup(t);
    const a = s.q('routes', 'list', '--cat', 'm', '--owner', 'nobody');
    const b = s.q('stats', 'sections', '--cat', 'm', '--owner', 'nobody');
    assert.equal(a.status, b.status);
    assert.equal(a.stderr, b.stderr);
  });

  test('--owner with --match is still a usage error', t => {
    const s = setup(t);
    const r = s.q('routes', 'list', '--cat', 'm', '--owner', 'someplayer', '--match', 'someplayer/st04m602');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /routes --owner and --match cannot be combined/);
  });
});

describe('routes list reports unnamed units (BL28 AC3)', () => {
  const J = 'exit+line:12+tag:4';
  const withDoor = s => s.edit(d => { d.milestones = { 'tag:3': 'door' }; });

  test('text lists the units no name covers, after the table, with their routes', t => {
    const s = setup(t);
    withDoor(s);
    const r = s.q('routes', 'list', '--cat', 'm');
    assert.equal(r.status, 0, r.stderr);
    const lines = r.stdout.split('\n');
    const i = lines.findIndex(l => /^units without a name/.test(l));
    assert.ok(i >= 0, r.stdout);
    assert.ok(lines.slice(i).includes(`- ${J}: exit + line 12 + tag 4 (routes: record)`), r.stdout);
    assert.ok(lines.slice(i).includes('- tag:4: tag 4 (routes: attempts-only)'), r.stdout);
    assert.ok(lines.findIndex(l => l === 'record' || l.startsWith('record  ')) < i, 'the table comes first');
    assert.match(r.stdout, /stats fights --describe/);
    assert.deepEqual(cells(r.stdout, 'record').header.slice(0, 2), ['route', 'id']);
  });

  test('--json gets unnamedUnits beside branches, none and noUnits; rows unchanged', t => {
    const s = setup(t);
    withDoor(s);
    const d = json(s.q('routes', 'list', '--cat', 'm', '--json'));
    assert.deepEqual(d.rows.map(r => r.id), ['record', 'attempts-only']);
    assert.deepEqual(d.unnamedUnits, [
      { unit: J, parts: ['exit', 'line 12', 'tag 4'], regions: [], routes: ['record'] },
      { unit: 'tag:4', parts: ['tag 4'], regions: [], routes: ['attempts-only'] },
    ]);
  });

  test('nothing when every unit is named, and routes list --match never prints it', t => {
    const s = setup(t);
    withDoor(s);
    assert.match(s.q('routes', 'list', '--cat', 'm').stdout, /^units without a name/m);
    s.edit(d => { d.unitNames = { 'tag:3': 'door', 'tag:4': 'lift', [J]: 'lift and exit' }; });
    const r = s.q('routes', 'list', '--cat', 'm');
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stdout, /units without a name/);
    assert.equal('unnamedUnits' in json(s.q('routes', 'list', '--cat', 'm', '--json')), false);
    s.edit(d => { delete d.unitNames; });
    const m = json(s.q('routes', 'list', '--cat', 'm', '--match', 'someplayer/st04m604', '--json'));
    assert.equal('unnamedUnits' in m, false);
  });
});
