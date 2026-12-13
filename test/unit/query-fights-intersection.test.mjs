// BL23 AC6b: `stats fights --build` lists only the routes the owner's runs or attempts follow (intersection of the
// catalogue and the owner's rows), takes each route's fights from the catalogue entry, and does not rewrite identical data.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import { withSandbox } from '../helpers/sandbox.mjs';
import { mapWithOthers, simpleTrace } from '../helpers/others-fixture.mjs';

const CLI = fileURLToPath(new URL('../../scripts/query.mjs', import.meta.url));
const MAP = 'strg/strg04';
const GHOST = { id: 'ghost', cat: 'm', fights: [], units: ['tag:7', 'exit+line:12'] };

// extra: routes added to the fixture's fights.json; replace: routes instead of the fixture's
function setup(t, { extra = [GHOST], replace, ...opts } = {}) {
  const sb = withSandbox(t, {});
  mapWithOthers(sb, { record2: true, ...opts });
  const md = join(sb.paths.runs, 'strg', 'strg04');
  const fights = join(md, 'fights.json');
  const doc = JSON.parse(readFileSync(fights, 'utf8'));
  doc.routes = [...(replace ?? doc.routes), ...extra];
  writeFileSync(fights, JSON.stringify(doc, null, 1) + '\n');
  const q = (...args) => {
    const r = spawnSync(process.execPath, [CLI, MAP, ...args], { cwd: sb.root, env: { ...process.env, ...sb.env }, encoding: 'utf8', timeout: 30000 });
    return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
  };
  const file = owner => join(md, `${owner || 'strg04'}m`, 'analysis', 'fight-data.json');
  const data = owner => JSON.parse(readFileSync(file(owner), 'utf8'));
  return { sb, md, fights, q, file, data };
}
const ids = d => d.routes.map(r => r.id).sort();

describe('stats fights --build: the owner\'s routes only (BL23 AC6b)', () => {
  test('the user build omits a route only a player followed', t => {
    const s = setup(t);
    const r = s.q('stats', 'fights', '--build', '--cat', 'm');
    assert.equal(r.status, 0, r.stderr);
    const d = s.data('');
    // neighbour: the user's own routes are listed (the run on record, the attempt on record2)
    assert.ok(ids(d).includes('record'), ids(d).join(','));
    assert.ok(ids(d).includes('record2'), ids(d).join(','));
    assert.ok(!ids(d).includes('attempts-only'), `attempts-only is the player's: ${ids(d).join(',')}`);
  });

  test('the user build omits a catalogue route none of the user\'s runs follow', t => {
    const s = setup(t);
    assert.equal(s.q('stats', 'fights', '--build', '--cat', 'm').status, 0);
    const d = s.data('');
    assert.ok(ids(d).includes('record'));
    assert.ok(!ids(d).includes('ghost'), `ghost is followed by no one: ${ids(d).join(',')}`);
  });

  test('--owner someplayer lists the routes the player\'s rows followed and no others', t => {
    const s = setup(t);
    const r = s.q('stats', 'fights', '--build', '--owner', 'someplayer', '--cat', 'm');
    assert.equal(r.status, 0, r.stderr);
    const d = s.data('someplayer');
    assert.deepEqual(ids(d), ['attempts-only', 'record', 'record2']);
  });

  test('a route with fights lists them from the catalogue with the owner\'s run data', t => {
    const s = setup(t);
    assert.equal(s.q('stats', 'fights', '--build', '--cat', 'm').status, 0);
    const d = s.data('');
    const rec = d.routes.find(x => x.id === 'record');
    assert.ok(rec, 'record listed');
    assert.deepEqual(rec.runs, ['st04m602']);
    const f = rec.items.find(x => x.kind === 'fight');
    assert.ok(f, 'a fight item');
    assert.equal(f.id, 'fight-1');
    assert.equal(f.through, 2);   // the run and the user's attempt st04m601, not the player's rows
    assert.equal(f.bestRun, 'st04m602');
    assert.deepEqual(d.fights.map(x => x.id), ['fight-1']);
  });

  test('an auto route without fights builds with milestone data only', t => {
    const auto = { id: 'auto-1', cat: 'm', name: 'to exit', autoName: true, units: ['tag:3', 'exit+line:12+tag:4'] };
    const s = setup(t, { replace: [], extra: [auto] });
    const r = s.q('stats', 'fights', '--build', '--cat', 'm');
    assert.equal(r.status, 0, r.stderr);
    const d = s.data('');
    assert.deepEqual(ids(d), ['auto-1']);
    assert.ok(d.routes[0].items.length > 0);
    assert.ok(d.routes[0].items.every(x => x.kind === 'milestone'));
    assert.deepEqual(d.routes[0].runs, ['st04m602']);
  });

  test('an identical rebuild leaves the file\'s bytes and mtime alone and says unchanged', t => {
    const s = setup(t);
    assert.equal(s.q('stats', 'fights', '--build', '--cat', 'm').status, 0);
    const first = readFileSync(s.file(''));
    const old = new Date('2020-01-01T00:00:00Z');
    utimesSync(s.file(''), old, old);
    const r = s.q('stats', 'fights', '--build', '--cat', 'm');
    assert.equal(r.status, 0, r.stderr);
    assert.ok(first.equals(readFileSync(s.file(''))));
    assert.equal(statSync(s.file('')).mtimeMs, old.getTime(), 'mtime changed');
    assert.match(r.stdout, /unchanged/);
    assert.doesNotMatch(r.stdout, /^wrote /m);
  });

  test('adding a player\'s attempt and route leaves the user\'s fight-data.json bytes identical', t => {
    const s = setup(t);
    assert.equal(s.q('stats', 'fights', '--build', '--cat', 'm').status, 0);
    const before = readFileSync(s.file(''));
    appendFileSync(join(s.md, 'attempts', 'someplayer', 'attempts.csv'), 'st04m606.lmp,m,200,0:05.71,death\n');
    writeFileSync(join(s.md, 'attempts', 'someplayer', 'st04m606.csv.gz'), gzipSync(simpleTrace({ t3: 30, end: 200 })));
    const doc = JSON.parse(readFileSync(s.fights, 'utf8'));
    doc.routes.push({ id: 'player-new', cat: 'm', fights: [], units: ['tag:3', 'tag:9'] });
    writeFileSync(s.fights, JSON.stringify(doc, null, 1) + '\n');
    const r = s.q('stats', 'fights', '--build', '--cat', 'm');
    assert.equal(r.status, 0, r.stderr);
    assert.ok(before.equals(readFileSync(s.file(''))), 'the user\'s file changed');
  });
});
