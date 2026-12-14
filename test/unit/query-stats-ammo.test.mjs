// BL25 AC6: `query stats ammo`, ammo spent, picked up and held per region over the owner's finished runs.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import { assertShape } from '../helpers/json-shape.mjs';
import { AMMO_RENAMES, assertRenamed, assertNoBareAmmoNames } from '../helpers/field-names.mjs';
import { withSandbox } from '../helpers/sandbox.mjs';
import { mapWithOthers, runTrace, simpleTrace } from '../helpers/others-fixture.mjs';
import { INDEX_COLUMNS, runFolderName } from '../../scripts/lib/category.mjs';
import { parseCsv, toCsv } from '../../scripts/lib/demo.mjs';

const CLI = fileURLToPath(new URL('../../scripts/query.mjs', import.meta.url));
const MAP = 'strg/strg04';

function cli(sb, args) {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd: sb.root, env: { ...process.env, ...sb.env }, encoding: 'utf8', timeout: 30000 });
  return { code: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}
const json = r => JSON.parse(r.stdout);
const lines = r => r.stdout.split(/\r?\n/).filter(l => l.trim()).map(l => l.trim());

const baseDir = sb => join(sb.paths.runs, 'strg', 'strg04');
const mapDir = sb => join(baseDir(sb), 'map');

// a trace text with the four ammo columns inserted before detail: f(tic) -> [clip, shell, misl, cell]
function ammoTrace(text, f) {
  const [header, ...rows] = text.trimEnd().split('\n');
  const head = header.replace(',detail', ',ammo_clip,ammo_shell,ammo_misl,ammo_cell,detail');
  return [head, ...rows.map(l => {
    const c = l.split(',');
    return [...c.slice(0, 18), ...f(Number(c[0])).map(String), c.slice(18).join(',')].join(',');
  })].join('\n') + '\n';
}
// ammo from a list of [fromTic, value] bands (last band whose start is <= tic)
const band = bands => t => { let v = bands[0][1]; for (const [from, val] of bands) if (t >= from) v = val; return v; };
const AM = (clipBands, shellBands = [[0, 0]]) => t => [band(clipBands)(t), band(shellBands)(t), 0, 0];

// R1: clip 50 (t<10), 44 (10-29), 38 (30-59), 48 (60-95), 40 (t>=96); shell 0 (t<50), 8 (50-96), 6 (t>=97)
const R1 = AM([[0, 50], [10, 44], [30, 38], [60, 48], [96, 40]], [[0, 0], [50, 8], [97, 6]]);
// R2: clip 50 (t<5), 40 (5-39), 30 (40-69), 33 (70-98), 30 (t>=99)
const R2 = AM([[0, 50], [5, 40], [40, 30], [70, 33], [99, 30]]);
// the player's st04m602: clip 50 (t<10), 40 (10-29), 35 (30-99), 30 (t>=100)
const RP = AM([[0, 50], [10, 40], [30, 35], [100, 30]]);

// a finished run of the user's: a clone of the first user row with a new file, time and tics, and its trace
function addUserRun(sb, file, time, timeTics, text) {
  const bd = baseDir(sb);
  const rows = parseCsv(readFileSync(join(bd, 'index.csv'), 'utf8'));
  const user = rows.find(r => r.owner === '' && r.finished === 'true');
  rows.push({ ...user, file, time, timeTics: String(timeTics), tics: String(timeTics + 10), source: `strg/strg04/${file}` });
  writeFileSync(join(bd, 'index.csv'), toCsv(rows, INDEX_COLUMNS));
  const dir = join(bd, 'runs', runFolderName(time, file));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'trace.csv'), text);
}

// the user: R1 (st04m602, the PB), R2 (st04m606), R3 (st04m607, no ammo columns), an attempt that spends 40 clip in the yard;
// the player: st04m602 with ammo columns, st04m603 without
function setup(t, { user = true, others = true, ammoRuns = true } = {}) {
  const sb = withSandbox(t, {});
  mapWithOthers(sb, { user, others });
  const bd = baseDir(sb);
  const ammo = (text, f) => (ammoRuns ? ammoTrace(text, f) : text);
  if (user) {
    writeFileSync(join(bd, 'runs', '0002.86_st04m602', 'trace.csv'), ammo(runTrace({ t3: 20, t4: 95, end: 100 }), R1));
    addUserRun(sb, 'st04m606.lmp', '0:03.00', 105, ammo(runTrace({ t3: 25, t4: 98, end: 105 }), R2));
    addUserRun(sb, 'st04m607.lmp', '0:03.50', 123, runTrace({ t3: 20, t4: 100, end: 123 }));
    writeFileSync(join(bd, 'attempts', 'st04m601.csv.gz'),
      gzipSync(ammoTrace(simpleTrace({ t3: 25, end: 45 }), t => [t < 5 ? 50 : 10, 0, 0, 0])));
  }
  if (others) {
    writeFileSync(join(bd, 'runs', 'someplayer_0002.00_st04m602', 'trace.csv'), ammoTrace(runTrace({ t3: 20, t4: 95, end: 160 }), RP));
  }
  return sb;
}
const run = (sb, ...args) => cli(sb, [MAP, 'stats', 'ammo', '--cat', 'm', ...args]);
const rowOf = (out, region, key) => out.rows.find(r => r.region === region && r.key === key);

const NOTE = /^1 run without ammo columns left out/;

describe('stats ammo (BL25 AC6)', () => {
  test('the table has a row per region and ammo type with PB, best, median, picked and runs, most spent first', (t) => {
    const sb = setup(t);
    const r = run(sb);
    assert.equal(r.code, 0, r.stderr);
    const ls = lines(r);
    assert.match(ls[0], /^region\s+ammo\s+pb\s+best\s+median\s+picked\s+runs$/);
    assert.match(ls[1], /^hall\s+bullets\s+6\s+6\s+8\s+6\.5\s+2$/);
    assert.match(ls[2], /^yard\s+bullets\s+6\s+6\s+8\s+0\s+2$/);
    assert.match(ls[3], /^exit room\s+bullets\s+8\s+3\s+5\.5\s+0\s+2$/);
    assert.match(ls[4], /^exit room\s+shells\s+2\s+0\s+1\s+0\s+2$/);
    assert.match(ls[5], /^hall\s+shells\s+0\s+0\s+0\s+4\s+2$/);
    assert.equal(ls.length, 7);
    assert.match(ls[6], NOTE);
  });

  test('ammo types are labelled per WAD', (t) => {
    const sb = setup(t);
    const body = lines(run(sb)).slice(1, 6).join('\n');
    assert.match(body, /bullets/);
    assert.match(body, /shells/);
    assert.doesNotMatch(body, /\bclip\b/);
    assert.doesNotMatch(body, /\bshell\b/);
  });

  test('the PB column is the PB run\'s number and can differ from the best', (t) => {
    const sb = setup(t);
    const out = json(run(sb, '--json'));
    const exit = rowOf(out, 'exit', 'clip');
    assert.deepEqual([exit.pbSpent, exit.pbPickedUp, exit.pbHeld], [8, 0, 48]);
    assert.equal(exit.bestSpent, 3);
  });

  test('--json carries runs, skipped, labels and the rows', (t) => {
    const sb = setup(t);
    const r = run(sb, '--json');
    assert.equal(r.code, 0, r.stderr);
    const out = json(r);
    assertShape(out, { extras: ['runs', 'skipped', 'labels'] });
    assert.equal(out.runs, 2);
    assert.equal(out.skipped, 1);
    assert.deepEqual(out.labels, { clip: 'bullets', shell: 'shells', misl: '40mm', cell: '.223' });
    assert.equal(out.rows.length, 5);
    assert.deepEqual(out.rows[0], { region: 'hall', regionName: 'hall', key: 'clip', ammo: 'bullets', pbSpent: 6, pbPickedUp: 10, pbHeld: 44, bestSpent: 6, medianSpent: 8, medianPickedUp: 6.5, runs: 2 });
    const shell = rowOf(out, 'exit', 'shell');
    assert.equal(shell.regionName, 'exit room');
    assert.equal(shell.medianSpent, 1);
  });

  test('--csv has the header and one row per line', (t) => {
    const sb = setup(t);
    const r = run(sb, '--csv');
    assert.equal(r.code, 0, r.stderr);
    const ls = r.stdout.split(/\r?\n/).filter(l => l.trim());
    assert.equal(ls[0], 'region,regionName,key,ammo,pbSpent,pbPickedUp,pbHeld,bestSpent,medianSpent,medianPickedUp,runs');
    assert.equal(ls.length, 6);
    assert.ok(ls.includes('hall,hall,clip,bullets,6,10,44,6,8,6.5,2'), r.stdout);
    assert.ok(ls.includes('exit,exit room,clip,bullets,8,0,48,3,5.5,0,2'), r.stdout);
  });

  test('a run whose trace has no ammo columns is left out with a note naming how many', (t) => {
    const sb = setup(t);
    const text = run(sb);
    assert.match(text.stdout, /1 run without ammo columns left out/);
    assert.match(text.stdout, /--retrace/);
    const out = json(run(sb, '--json'));
    assert.equal(out.skipped, 1);
    assert.equal(out.runs, 2);
    assert.equal(rowOf(out, 'yard', 'clip').medianSpent, 8);
    assert.equal(rowOf(out, 'hall', 'clip').medianSpent, 8);
  });

  test('every finished run without ammo columns prints a note and exits 0', (t) => {
    const sb = setup(t, { ammoRuns: false });
    const r = run(sb);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /no ammo columns/);
    assert.match(r.stdout, /--retrace/);
    assert.doesNotMatch(r.stdout, /^region\s+ammo\s+pb/m);
    const j = run(sb, '--json');
    assert.equal(j.code, 0, j.stderr);
    const out = json(j);
    assert.deepEqual(out.rows, []);
    assert.equal(out.runs, 0);
    assert.equal(out.skipped, 3);
    assert.equal(typeof out.note, 'string');
  });

  test('attempts do not count', (t) => {
    const sb = setup(t);
    const yard = rowOf(json(run(sb, '--json')), 'yard', 'clip');
    assert.equal(yard.runs, 2);
    assert.equal(yard.medianSpent, 8);
  });

  test('a player\'s runs never change the user\'s rows', (t) => {
    const a = json(run(setup(t), '--json'));
    const b = json(run(setup(t, { others: false }), '--json'));
    assert.deepEqual(a.rows, b.rows);
    assert.equal(a.runs, b.runs);
    assert.equal(a.skipped, b.skipped);
  });

  test('--owner counts only that player\'s finished runs', (t) => {
    const sb = setup(t);
    const r = run(sb, '--owner', 'someplayer');
    assert.equal(r.code, 0, r.stderr);
    const ls = lines(r);
    assert.match(ls[1], /^yard\s+bullets\s+10\s+10\s+10\s+0\s+1$/);
    assert.match(ls[2], /^exit room\s+bullets\s+5\s+5\s+5\s+0\s+1$/);
    assert.match(ls[3], /^hall\s+bullets\s+5\s+5\s+5\s+0\s+1$/);
    assert.equal(ls.length, 5);
    assert.match(ls[4], NOTE);
    const out = json(run(sb, '--owner', 'someplayer', '--json'));
    assert.equal(out.runs, 1);
    assert.equal(out.skipped, 1);
    const y = rowOf(out, 'yard', 'clip');
    assert.deepEqual([y.pbSpent, y.pbPickedUp, y.pbHeld], [10, 0, 50]);
  });

  test('no finished run of the user prints the note and exits 0', (t) => {
    const sb = setup(t, { user: false });
    const r = run(sb);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /no PB of yours.*ammo has nothing to show/);
    assert.doesNotMatch(r.stdout, /^region\s+ammo\s+pb/m);
  });

  test('no finished run, --json carries the note', (t) => {
    const sb = setup(t, { user: false });
    const r = run(sb, '--json');
    assert.equal(r.code, 0, r.stderr);
    const out = json(r);
    assert.equal(typeof out.note, 'string');
    assert.equal(out.runs, 0);
    assert.deepEqual(out.rows, []);
  });

  test('a player with no finished run: the owner note', (t) => {
    const sb = setup(t, { others: false });
    const r = run(sb, '--owner', 'someplayer');
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /no finished run of someplayer in this category/);
  });

  test('a category with no runs prints the note', (t) => {
    const sb = setup(t);
    const r = cli(sb, [MAP, 'stats', 'ammo', '--cat', 'o']);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /no PB of yours.*ammo has nothing to show/);
  });

  test('no region-map is the regions.mjs error', (t) => {
    const sb = setup(t);
    rmSync(join(mapDir(sb), 'region-map.json'));
    const r = run(sb);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /no regions for this map.*scripts\/regions\.mjs/);
    assert.equal(r.stdout, '');
  });

  test('stats ammo --json uses Spent/PickedUp names and no bare ammo count', (t) => {
    const sb = setup(t);
    const out = json(run(sb, '--json'));
    assertNoBareAmmoNames(out, 'stats ammo');
    assertRenamed(out, 'stats ammo', AMMO_RENAMES['stats ammo']);
  });

  test('stats ammo text is unchanged: region ammo pb best median picked runs', (t) => {
    const sb = setup(t);
    assert.match(lines(run(sb))[0], /^region\s+ammo\s+pb\s+best\s+median\s+picked\s+runs$/);
  });

  test('usage text lists stats ammo', (t) => {
    const sb = setup(t);
    const r = cli(sb, []);
    assert.ok((r.stdout + r.stderr).includes('stats ammo'));
  });

  test('--owner refuses a bad player name', (t) => {
    const sb = setup(t);
    const r = run(sb, '--owner', 'Bad_Name');
    assert.equal(r.code, 1);
    assert.match(r.stderr, /--owner: a player name/);
    assert.equal(r.stdout, '');
  });
});
