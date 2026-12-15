// BL23 AC5: `query.mjs <map> routes build [--cat c]` builds the routes catalogue in fights.json from every owner's runs.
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
// BL28: a unit is named by a milestones entry on its whole key (joined keys too); a route with an unnamed unit gets no auto name
const UNIT_NAMES = { 'tag:3': 'door', 'tag:4': 'lift', 'exit+line:12+tag:4': 'lift and exit', 'exit+line:12+tag:3': 'door and exit' };
const NAMED = { map: MAP, fights: [], milestones: UNIT_NAMES, routes: [] };

// fights: null removes fights.json, an object replaces it, undefined keeps the fixture's own
function setup(t, { user = true, others = true, fights } = {}) {
  const sb = withSandbox(t, {});
  mapWithOthers(sb, { user, others });
  const md = join(sb.paths.runs, 'strg', 'strg04');
  const file = join(md, 'fights.json');
  if (fights === null) rmSync(file, { force: true });
  else if (fights !== undefined) writeFileSync(file, typeof fights === 'string' ? fights : JSON.stringify(fights, null, 1) + '\n');
  const q = (...args) => {
    const r = spawnSync(process.execPath, [CLI, MAP, ...args], { cwd: sb.root, env: { ...process.env, ...sb.env }, encoding: 'utf8', timeout: 30000 });
    return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
  };
  const doc = () => JSON.parse(readFileSync(file, 'utf8'));
  const bytes = () => readFileSync(file);
  return { sb, md, file, q, doc, bytes };
}

function addOAttempt(sb) {
  const md = join(sb.paths.runs, 'strg', 'strg04');
  appendFileSync(join(md, 'attempts.csv'), 'st04o01.lmp,o,300,0:08.57,death\n');
  writeFileSync(join(md, 'attempts', 'st04o01.csv.gz'), gzipSync(simpleTrace({ t3: 20, t4: 95, end: 300 })));
}
const byUnits = (doc, units) => doc.routes.find(r => JSON.stringify(r.units) === JSON.stringify(units));

describe('query routes build (BL23 AC5)', () => {
  test('routes build creates fights.json when the map has none', t => {
    const s = setup(t, { user: true, others: false, fights: NAMED });
    const r = s.q('routes', 'build');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^routes UV Max \[m\]: 1 added, 0 removed, 0 kept, 0 changed$/m);
    assert.match(r.stdout, /^wrote .*fights\.json$/m);
    const d = s.doc();
    assert.equal(d.map, 'strg/strg04');
    assert.deepEqual(d.fights, []);
    assert.equal(d.routes.length, 1);
    assert.deepEqual(d.routes[0], { id: routeId('m', REC), cat: 'm', units: REC, finished: true, furthest: 'exit+line:12+tag:4', owners: [''], fights: [], name: 'to exit', autoName: true });
  });

  test('a second routes build changes nothing and says unchanged', t => {
    const s = setup(t, { user: true, others: false, fights: null });
    assert.equal(s.q('routes', 'build').status, 0);
    const first = s.bytes();
    const r = s.q('routes', 'build');
    assert.equal(r.status, 0, r.stderr);
    assert.ok(first.equals(s.bytes()));
    assert.match(r.stdout, /^routes UV Max \[m\]: unchanged \(1 route\)$/m);
    assert.doesNotMatch(r.stdout, /wrote/);
  });

  test("routes build reads every owner's runs and attempts", t => {
    const s = setup(t, { fights: null });
    const r = s.q('routes', 'build');
    assert.equal(r.status, 0, r.stderr);
    const d = s.doc();
    assert.equal(d.routes.filter(x => x.cat === 'm').length, 3);
    const rec = byUnits(d, REC), only = byUnits(d, ONLY), p603 = byUnits(d, P603);
    assert.equal(rec.finished, true);
    assert.deepEqual(rec.owners, ['', 'someplayer']);
    assert.equal(only.finished, false);
    assert.equal(only.furthest, 'tag:4');
    assert.deepEqual(only.owners, ['someplayer']);
    assert.equal(p603.finished, true);
    assert.deepEqual(p603.owners, ['someplayer']);
    for (const x of d.routes) assert.equal(x.id, routeId('m', x.units));
    assert.match(r.stdout, /3 added, 0 removed, 0 kept, 0 changed/);
  });

  test('every unnamed route gets a unique auto name', t => {
    const s = setup(t, { fights: NAMED });
    assert.equal(s.q('routes', 'build').status, 0);
    const d = s.doc();
    assert.equal(d.routes.length, 3);
    for (const x of d.routes) {
      assert.equal(x.autoName, true);
      assert.equal(typeof x.name, 'string');
      assert.ok(x.name.length > 0);
    }
    assert.equal(new Set(d.routes.map(x => x.name)).size, d.routes.length);
  });

  test("routes build works for a map with no runs of the user's", t => {
    const s = setup(t, { user: false, others: true, fights: null });
    const r = s.q('routes', 'build');
    assert.equal(r.status, 0, r.stderr);
    const d = s.doc();
    assert.equal(d.routes.length, 3);
    for (const x of d.routes) assert.ok(!x.owners.includes(''));
  });

  test('routes build merges into an existing fights.json: matched routes keep id and fights, unsupported unnamed ones go', t => {
    const s = setup(t, { user: true, others: false });
    writeFileSync(s.file, JSON.stringify({ ...s.doc(), milestones: UNIT_NAMES }, null, 1) + '\n');
    const r = s.q('routes', 'build');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^routes UV Max \[m\]: 0 added, 1 removed, 1 kept, 1 changed$/m);
    const d = s.doc();
    assert.equal(d.routes.length, 1);
    const x = d.routes[0];
    assert.equal(x.id, 'record');
    assert.deepEqual(x.fights, ['fight-1']);
    assert.equal(x.finished, true);
    assert.deepEqual(x.owners, ['']);
    assert.equal(x.furthest, 'exit+line:12+tag:4');
    assert.equal(x.name, 'to exit');
    assert.equal(x.autoName, true);
    assert.equal(d.reference, 'st04m602');
    assert.deepEqual(d.fights, [{ id: 'fight-1', name: 'fight 1', from: 'start', to: 'tag:3' }]);
  });

  test('a route without units and a typed name is left as it is', t => {
    const legacy = { id: 'legacy', cat: 'm', name: 'old one', fights: [] };
    const s = setup(t, { user: true, others: false, fights: { map: MAP, fights: [], routes: [legacy] } });
    const r = s.q('routes', 'build');
    assert.equal(r.status, 0, r.stderr);
    const d = s.doc();
    assert.deepEqual(d.routes.find(x => x.id === 'legacy'), legacy);
    assert.equal(d.routes.length, 2);
    assert.match(r.stdout, /1 added, 0 removed, 1 kept, 0 changed/);
  });

  test('a name the user typed is never overwritten and an auto name is recomputed', t => {
    const s = setup(t, { fights: NAMED });
    assert.equal(s.q('routes', 'build').status, 0);
    const d = s.doc();
    const rec = byUnits(d, REC);
    rec.name = 'my route';
    delete rec.autoName;
    byUnits(d, P603).name = 'stale';
    writeFileSync(s.file, JSON.stringify(d, null, 2) + '\n');
    const r = s.q('routes', 'build');
    assert.equal(r.status, 0, r.stderr);
    const e = s.doc();
    const rec2 = byUnits(e, REC), p2 = byUnits(e, P603);
    assert.equal(rec2.name, 'my route');
    assert.ok(!('autoName' in rec2));
    assert.equal(p2.autoName, true);
    assert.notEqual(p2.name, 'stale');
    assert.equal(e.routes.filter(x => x.name === 'my route').length, 1);
    assert.match(r.stdout, /0 added, 0 removed, 3 kept, 1 changed/);
  });

  test('milestone names reach the auto name', t => {
    const milestones = { 'tag:3': 'start door', 'tag:4': 'door switch' };
    const s = setup(t, { user: true, others: false, fights: { map: MAP, fights: [], milestones, routes: [] } });
    addOAttempt(s.sb);
    const r = s.q('routes', 'build', '--cat', 'o');
    assert.equal(r.status, 0, r.stderr);
    const d = s.doc();
    assert.equal(d.routes.length, 1);
    assert.equal(d.routes[0].name, 'to door switch');
    assert.equal(d.routes[0].autoName, true);
    assert.deepEqual(d.milestones, milestones);
    delete d.milestones;
    d.routes = [];
    writeFileSync(s.file, JSON.stringify(d, null, 2) + '\n');
    const r2 = s.q('routes', 'build', '--cat', 'o');
    assert.equal(r2.status, 0, r2.stderr);
    const e = s.doc();
    assert.equal(e.routes.length, 1);
    // BL28: without the milestone names the units are unnamed: no auto name, never a raw key
    assert.equal(e.routes[0].name, undefined);
    assert.equal(e.routes[0].autoName, undefined);
  });

  test("--cat builds one category and leaves the others' routes alone", t => {
    const s = setup(t, { user: true, others: false, fights: null });
    addOAttempt(s.sb);
    const r = s.q('routes', 'build', '--cat', 'o');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^routes NoMo \[o\]: 1 added, 0 removed, 0 kept, 0 changed$/m);
    assert.doesNotMatch(r.stdout, /\[m\]/);
    const d = s.doc();
    assert.equal(d.routes.length, 1);
    assert.equal(d.routes[0].cat, 'o');
    const before = d.routes[0];
    const r2 = s.q('routes', 'build', '--cat', 'm');
    assert.equal(r2.status, 0, r2.stderr);
    assert.match(r2.stdout, /^routes UV Max \[m\]: 1 added, 0 removed, 0 kept, 0 changed$/m);
    const e = s.doc();
    assert.deepEqual(e.routes.find(x => x.cat === 'o'), before);
  });

  test('without --cat every category with runs or attempts is built, in view-code order', t => {
    const s = setup(t, { user: true, others: false, fights: null });
    addOAttempt(s.sb);
    const r = s.q('routes', 'build');
    assert.equal(r.status, 0, r.stderr);
    const lines = r.stdout.split('\n');
    const im = lines.findIndex(l => /^routes UV Max \[m\]: 1 added/.test(l));
    const io = lines.findIndex(l => /^routes NoMo \[o\]: 1 added/.test(l));
    assert.ok(im >= 0, r.stdout);
    assert.ok(io > im, r.stdout);
    const d = s.doc();
    assert.ok(d.routes.some(x => x.cat === 'm'));
    assert.ok(d.routes.some(x => x.cat === 'o'));
  });

  test('--cat with a category that has no runs or attempts is an error and writes nothing', t => {
    const s = setup(t, { user: true, others: false });
    const before = s.bytes();
    const r = s.q('routes', 'build', '--cat', 'p');
    assert.match(r.stderr, /no processed runs for category 'p' in strg\/strg04/);
    assert.equal(r.status, 1);
    assert.ok(before.equals(s.bytes()));
  });

  test('an explicit empty --cat means UV Speed, not every category', t => {
    const s = setup(t, { user: true, others: false });
    const before = s.bytes();
    const r = s.q('routes', 'build', '--cat', '');
    assert.match(r.stderr, /no processed runs for category '' in strg\/strg04/);
    assert.equal(r.status, 1);
    assert.ok(before.equals(s.bytes()));
  });

  test('routes build with no runs or attempts at all is an error and leaves the file alone', t => {
    const s = setup(t, { user: false, others: false });
    const before = s.bytes();
    const r = s.q('routes', 'build');
    assert.match(r.stderr, /no processed runs for strg\/strg04 to build routes from/);
    assert.equal(r.status, 1);
    assert.ok(before.equals(s.bytes()));
  });

  test('routes build --json gives the report', t => {
    const s = setup(t, { user: true, others: false, fights: null });
    const r = s.q('routes', 'build', '--json');
    assert.equal(r.status, 0, r.stderr);
    const j = JSON.parse(r.stdout);
    const id = routeId('m', REC);
    assert.equal(j.map, 'strg/strg04');
    assert.equal(j.written, true);
    assert.ok(j.file.endsWith('fights.json'));
    assert.deepEqual(j.categories, [{ cat: 'm', name: 'UV Max', added: [id], removed: [], kept: [], changed: [], routes: 1 }]);
    const r2 = s.q('routes', 'build', '--json');
    assert.equal(r2.status, 0, r2.stderr);
    const k = JSON.parse(r2.stdout);
    assert.equal(k.written, false);
    assert.deepEqual(k.categories[0].added, []);
    assert.deepEqual(k.categories[0].removed, []);
    assert.deepEqual(k.categories[0].changed, []);
    assert.deepEqual(k.categories[0].kept, [id]);
  });

  test('routes build refuses --owner', t => {
    const s = setup(t, { fights: null });
    const r = s.q('routes', 'build', '--owner', 'someplayer');
    assert.match(r.stderr, /routes build takes no --owner: the catalogue is built from every owner/);
    assert.equal(r.status, 1);
    assert.equal(existsSync(s.file), false);
  });

  test('routes build takes no run argument', t => {
    const s = setup(t, { fights: null });
    const r = s.q('routes', 'build', 'st04m602');
    assert.match(r.stderr, /routes build takes no run/);
    assert.equal(r.status, 1);
    assert.equal(existsSync(s.file), false);
  });

  test('an invalid fights.json is an error naming the file, and is not overwritten', t => {
    const s = setup(t, { fights: '{not json' });
    const before = s.bytes();
    const r = s.q('routes', 'build');
    assert.match(r.stderr, /fights\.json: not valid JSON/);
    assert.equal(r.status, 1);
    assert.ok(before.equals(s.bytes()));
  });

  test('routes build is listed in the usage and the routes commands', t => {
    const s = setup(t);
    const r = s.q('routes');
    assert.match(r.stderr, /routes needs a command: list, fights, build/);
    assert.match(r.stderr, /routes build \[--cat <code>\]/);
    assert.equal(r.status, 1);
  });
});

describe('query routes build unit names (BL28 AC2)', () => {
  const FIGHTS = { map: MAP, fights: [], unitNames: UNIT_NAMES, routes: [] };
  const rawKey = (n) => /tag:|exit\+line/.test(n);

  test('routes build names a route with a joined key from unitNames in fights.json', t => {
    const s = setup(t, { user: true, others: false, fights: FIGHTS });
    const r = s.q('routes', 'build');
    assert.equal(r.status, 0, r.stderr);
    const d = s.doc();
    assert.equal(d.routes.length, 1);
    assert.deepEqual(d.routes[0].units, REC);
    assert.equal(d.routes[0].name, 'to exit');
    assert.equal(d.routes[0].autoName, true);
    assert.deepEqual(d.unitNames, UNIT_NAMES);
  });

  test('with every owner, unitNames alone name all routes', t => {
    const s = setup(t, { user: true, others: true, fights: FIGHTS });
    const r = s.q('routes', 'build');
    assert.equal(r.status, 0, r.stderr);
    const ms = s.doc().routes.filter(x => x.cat === 'm');
    assert.equal(ms.length, 3);
    for (const x of ms) {
      assert.equal(x.autoName, true);
      assert.equal(typeof x.name, 'string');
      assert.ok(!rawKey(x.name), x.name);
    }
    assert.equal(new Set(ms.map(x => x.name)).size, 3);
  });

  test('a second routes build with unitNames says unchanged', t => {
    const s = setup(t, { user: true, others: false, fights: FIGHTS });
    assert.equal(s.q('routes', 'build').status, 0);
    const first = s.bytes();
    assert.equal(s.doc().routes[0].name, 'to exit');
    const r = s.q('routes', 'build');
    assert.equal(r.status, 0, r.stderr);
    assert.ok(first.equals(s.bytes()));
    assert.match(r.stdout, /unchanged \(1 route\)/);
    assert.doesNotMatch(r.stdout, /wrote/);
  });
});

describe('routes build reports unnamed units (BL28 AC3)', () => {
  const J = 'exit+line:12+tag:4';
  const FIGHTS = { map: MAP, fights: [], milestones: { 'tag:3': 'door' }, routes: [] };
  const ROW = { unit: J, parts: ['exit', 'line 12', 'tag 4'], regions: [], routes: [routeId('m', REC)] };

  test('text lists the unnamed unit with its parts and route', t => {
    const s = setup(t, { user: true, others: false, fights: FIGHTS });
    const r = s.q('routes', 'build');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^units without a name/m);
    assert.ok(r.stdout.split('\n').includes(`- ${J}: exit + line 12 + tag 4 (routes: ${routeId('m', REC)})`), r.stdout);
    assert.doesNotMatch(r.stdout, /^- tag:3/m);
    assert.match(r.stdout, /stats fights --describe/);
    const d = s.doc();
    assert.equal(d.routes.length, 1);
    assert.equal(d.routes[0].name, undefined);
  });

  test('--json has unnamedUnits and the old keys unchanged', t => {
    const s = setup(t, { user: true, others: false, fights: FIGHTS });
    const r = s.q('routes', 'build', '--json');
    assert.equal(r.status, 0, r.stderr);
    const j = JSON.parse(r.stdout);
    assert.deepEqual(Object.keys(j).sort(), ['categories', 'file', 'map', 'unnamedUnits', 'written']);
    assert.deepEqual(j.unnamedUnits, [ROW]);
    assert.deepEqual(j.categories, [{ cat: 'm', name: 'UV Max', added: [routeId('m', REC)], removed: [], kept: [], changed: [], routes: 1 }]);
  });

  test('nothing is printed once every unit is named', t => {
    const s = setup(t, { user: true, others: false, fights: FIGHTS });
    const first = s.q('routes', 'build');
    assert.equal(first.status, 0, first.stderr);
    assert.match(first.stdout, /^units without a name/m);
    const d = s.doc();
    d.milestones = UNIT_NAMES;
    writeFileSync(s.file, JSON.stringify(d, null, 1) + '\n');
    const r = s.q('routes', 'build');
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stdout, /units without a name/);
    const j = s.q('routes', 'build', '--json');
    assert.equal(j.status, 0, j.stderr);
    assert.equal('unnamedUnits' in JSON.parse(j.stdout), false);
  });

  test('a second build still reports (it is state, not a change)', t => {
    const s = setup(t, { user: true, others: false, fights: FIGHTS });
    assert.equal(s.q('routes', 'build').status, 0);
    const r = s.q('routes', 'build');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /unchanged/);
    assert.match(r.stdout, /^units without a name/m);
  });
});
