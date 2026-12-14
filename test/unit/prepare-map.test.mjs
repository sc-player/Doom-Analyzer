import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, normalize, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

import { makeSandbox, withSandbox } from '../helpers/sandbox.mjs';
import { buildWad, mapLumps, twoRoomMap, encodeThings } from '../helpers/build-wad.mjs';
import { realEngine } from '../helpers/engine-src.mjs';

// scripts/prepare-map.mjs run as a child process on a synthetic WAD in a sandbox. Bare WAD names
// resolve through DRA_WAD_DIR (cwd = sb.root holds no WADs); all output goes under the sandbox.
const PREPARE_MAP = fileURLToPath(new URL('../../scripts/prepare-map.mjs', import.meta.url));
const REPO_DATA = fileURLToPath(new URL('../../data/', import.meta.url));
const MAP_FILES = ['lines.json', 'map.json', 'sectors.json', 'things.json', 'validation.json'];

// Engine mobjtype index by name (what the fork's trace type= holds). Never hard-coded.
const mt = (name) => {
  const i = realEngine().engine.entries.findIndex((e) => e.mt === name);
  assert.ok(i >= 0, `${name} not in engine table`);
  return i;
};

const SYNTH_THINGS = [
  { x: 64, y: 64, angle: 90, type: 1, flags: 7 }, // player 1 start, sector 0
  { x: 32, y: 96, type: 2007, flags: 7 }, // placed clip, sector 0
  { x: 200, y: 32, type: 3004, flags: 7 }, // zombieman, sector 1 (drops a clip)
  { x: 220, y: 64, type: 9, flags: 7 }, // shotgun guy (drops a shotgun)
  { x: 200, y: 100, type: 65, flags: 7 }, // chaingunner (drops a chaingun)
];

const IWAD = buildWad({ ident: 'IWAD', lumps: [{ name: 'PLAYPAL', data: Buffer.alloc(16) }] });
const PWAD = buildWad({ lumps: mapLumps('MAP01', { ...twoRoomMap(), THINGS: encodeThings(SYNTH_THINGS) }) });
const WADS = { 'DOOM2.WAD': IWAD, 'Synth.wad': PWAD };
const sha1 = (buf) => createHash('sha1').update(buf).digest('hex');

const TRACE_HEADER = 'tic,type,x,y,z,angle,speed,sector,health,armor,weapon,kills,items,secrets,fwd,side,turn,buttons,detail';
const row = (tic, type, sector, kills, secrets, detail = '') =>
  `${tic},${type},64.00,64.00,0.00,90.00,0.000,${sector},100,0,1,${kills},0,${secrets},0,0,0,0,${detail}`;

// Fork -trace CSV (CRLF, trailing CRLF): 1 placed clip pickup, 3 kills, teleport line, secret,
// and the three monster drops picked up at the death spots (no thing placed there).
function traceCsv(extraRows = []) {
  const rows = [
    TRACE_HEADER,
    row(0, 'tic', 0, 0, 0),
    row(5, 'pickup', 0, 0, 0, `thing=CLIP;type=${mt('MT_CLIP')};counted=0;tx=32;ty=96`),
    row(10, 'kill', 1, 1, 0, `thing=POSS;type=${mt('MT_POSSESSED')};tx=190;ty=30`),
    row(11, 'kill', 1, 2, 0, `thing=SPOS;type=${mt('MT_SHOTGUY')};tx=210;ty=60`),
    row(12, 'kill', 1, 3, 0, `thing=CPOS;type=${mt('MT_CHAINGUY')};tx=205;ty=110`),
    row(20, 'line_cross', 0, 3, 0, 'line=4;special=97;tag=7'),
    row(21, 'secret', 1, 3, 1),
    row(22, 'pickup', 1, 3, 1, `thing=CLIP;type=${mt('MT_CLIP')};counted=0;tx=190;ty=30`),
    row(23, 'pickup', 1, 3, 1, `thing=SHOT;type=${mt('MT_SHOTGUN')};counted=0;tx=210;ty=60`),
    row(24, 'pickup', 1, 3, 1, `thing=MGUN;type=${mt('MT_CHAINGUN')};counted=0;tx=205;ty=110`),
    ...extraRows,
    row(30, 'exit', 1, 3, 1, 'secret=0'),
  ];
  return rows.join('\r\n') + '\r\n';
}

// trace: CSV text written to trace.csv (null omits --trace); pwads: the --pwad list.
function prepare(sb, extraArgs = [], { trace = traceCsv(), pwads = ['Synth.wad'] } = {}) {
  const traceArgs = trace === null ? [] : ['--trace', sb.write('trace.csv', trace)];
  const r = spawnSync(process.execPath, [PREPARE_MAP, '--iwad', 'DOOM2.WAD', ...pwads.flatMap((f) => ['--pwad', f]),
    '--map', 'MAP01', ...traceArgs, ...extraArgs], {
    cwd: sb.root,
    env: { ...process.env, ...sb.env },
    encoding: 'utf8',
    timeout: 20000,
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

// Sorted metadata listing (no file contents): 'rel|dir' or 'rel|size|mtimeMs'.
function snapshotTree(dir) {
  const out = [];
  const walk = (abs, rel) => {
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      const a = join(abs, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        out.push(`${r}|dir`);
        walk(a, r);
      } else {
        const s = statSync(a);
        out.push(`${r}|${s.size}|${s.mtimeMs}`);
      }
    }
  };
  if (existsSync(dir)) walk(dir, '');
  return out.sort();
}

const inside = (dir, p) => {
  const rel = relative(normalize(dir), normalize(p));
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
};
const readJson = (...p) => JSON.parse(readFileSync(join(...p), 'utf8'));
const listDir = (d) => readdirSync(d).sort();

describe('scripts/prepare-map.mjs', () => {
  let sb;
  let run;
  let mapDir;

  before(() => {
    sb = makeSandbox({ wads: WADS });
    run = prepare(sb, []);
    mapDir = join(sb.paths.runs, 'synth', 'synth01', 'map');
  });
  after(() => sb?.cleanup());

  test('prepare-map writes wad.json under the configured data dir and the map JSON beside it', () => {
    assert.equal(run.code, 0, run.stderr);
    const wadJson = join(sb.paths.runs, 'synth', 'wad.json');
    assert.ok(existsSync(wadJson), `${wadJson} missing`);
    const w = readJson(wadJson);
    assert.equal(w.wad, 'synth');
    assert.equal(w.iwad.file, 'DOOM2.WAD');
    assert.ok(inside(sb.paths.wads, w.iwad.path), `iwad.path ${w.iwad.path} not in ${sb.paths.wads}`);
    assert.equal(w.iwad.sha1, sha1(IWAD));
    assert.equal(w.pwads.length, 1);
    assert.equal(w.pwads[0].file, 'Synth.wad');
    assert.ok(inside(sb.paths.wads, w.pwads[0].path), `pwad path ${w.pwads[0].path} not in ${sb.paths.wads}`);
    assert.equal(w.pwads[0].sha1, sha1(PWAD));
    assert.deepEqual(w.dehacked, []);
    assert.deepEqual(listDir(mapDir), MAP_FILES);
  });

  test('prepare-map with --out writes the map JSON there and wad.json still under the data dir', (t) => {
    const sb2 = withSandbox(t, { wads: WADS });
    const out = join(sb2.root, 'out');
    const r = prepare(sb2, ['--out', out]);
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(listDir(out), MAP_FILES);
    const wadJson = join(sb2.paths.runs, 'synth', 'wad.json');
    assert.ok(existsSync(wadJson), `${wadJson} missing`);
    assert.equal(readJson(wadJson).wad, 'synth');
    assert.equal(existsSync(join(sb2.paths.runs, 'synth', 'synth01')), false);
  });

  test('prepare-map output describes the synthetic map', () => {
    assert.equal(run.code, 0, run.stderr);
    const map = readJson(mapDir, 'map.json');
    assert.equal(map.map, 'MAP01');
    assert.equal(map.source, 'Synth.wad');
    assert.equal(map.vertices.length, 6);
    assert.equal(map.lines.length, 7);
    assert.equal(map.sectors.length, 2);

    const things = readJson(mapDir, 'things.json');
    assert.equal(things.length, 5);
    assert.deepEqual(things.map((x) => x.name), ['Player 1 start', 'Clip', 'Zombieman', 'Shotgun guy', 'Chaingunner']);
    assert.deepEqual(things.map((x) => x.sector), [0, 0, 1, 1, 1]);
    assert.equal(things[1].category, 'ammo');
    assert.equal(things[1].mtIndex, mt('MT_CLIP'));
    assert.equal(things[1].spawns, true);
    for (const m of things.slice(2)) assert.equal(m.countKill, true, `${m.name} countKill`);

    assert.deepEqual(readJson(mapDir, 'sectors.json').map((s) => s.secret), [false, true]);

    const lines = readJson(mapDir, 'lines.json');
    assert.equal(lines.length, 1);
    assert.equal(lines[0].id, 4);
    assert.equal(lines[0].special, 97);
    assert.equal(lines[0].tag, 7);
    assert.equal(lines[0].category, 'teleport');
    assert.deepEqual(lines[0].affects, [1]);
    assert.equal(lines[0].destination, null);

    const v = readJson(mapDir, 'validation.json');
    assert.equal(v.stats.totalKills, 3);
    assert.equal(v.stats.totalItems, 0);
    assert.equal(v.stats.totalSecrets, 1);
    assert.equal(v.stats.thingsOnSkill, 5);
    assert.equal(v.stats.specialLines, 1);
    assert.equal(v.checks.length, 9);
    const failing = v.checks.filter((c) => c.ok !== true);
    assert.deepEqual(failing, [], `failing checks: ${failing.map((c) => `${c.name} (${c.detail})`).join('; ')}`);
  });

  test("prepare-map writes each thing's sprite from the thing table", () => {
    assert.equal(run.code, 0, run.stderr);
    const things = readJson(mapDir, 'things.json');
    assert.deepEqual(things.map((x) => x.sprite), [null, 'CLIP', 'POSS', 'SPOS', 'CPOS']);
  });

  test('every things.json row has a sprite key, null when the thing has none', () => {
    assert.equal(run.code, 0, run.stderr);
    const things = readJson(mapDir, 'things.json');
    for (const x of things) assert.ok(Object.hasOwn(x, 'sprite'), `row ${x.id} has no sprite key`);
    assert.equal(things[0].sprite, null);
  });

  test('regression: monster drops flagged as unexplained pickups', () => {
    assert.equal(run.code, 0, run.stderr);
    const v = readJson(mapDir, 'validation.json');
    const c = v.checks.find((x) => x.name === 'traced pickups match placed things or monster drops');
    assert.ok(c, 'pickup check missing');
    assert.equal(c.detail, '4 pickups: 1 placed, 3 drops, 0 unexplained');
    assert.equal(c.ok, true);
  });

  test("prepare-map never writes to the repo's data/", (t) => {
    const beforeSnap = snapshotTree(REPO_DATA);
    const sb3 = withSandbox(t, { wads: WADS });
    const r1 = prepare(sb3, []);
    assert.equal(r1.code, 0, r1.stderr);
    const r2 = prepare(sb3, ['--out', join(sb3.root, 'out')]);
    assert.equal(r2.code, 0, r2.stderr);
    assert.deepEqual(snapshotTree(REPO_DATA), beforeSnap);
    assert.ok(existsSync(join(sb3.paths.runs, 'synth', 'wad.json')), 'the runs wrote no wad.json into the sandbox');
  });
});

// From the B-01 code review: prepare-map keyed data/<wad>/ on the last PWAD while triage used the registry
// id and parseDemo the first PWAD. It now uses the registry id (fallback: the first PWAD), like triage.
describe('regression: a multi-PWAD set got a different WAD id in prepare-map than in triage', () => {
  const EXTRA = buildWad({ lumps: [{ name: 'DEHACKED', data: 'Patch File for DeHackEd v3.0\n' }] });
  const wads = { ...WADS, 'Extra.wad': EXTRA };

  test('prepare-map files a registered set under its registry id', (t) => {
    const registry = JSON.stringify({ wads: { myset: { files: ['Synth.wad', 'Extra.wad'] } }, cosmetic: [] });
    const sb4 = withSandbox(t, { wads, data: { 'wads.json': registry } });
    const r = prepare(sb4, ['--pwad', 'Extra.wad', '--out', join(sb4.root, 'out')]);
    assert.equal(r.code, 0, r.stderr);
    assert.equal(readJson(join(sb4.paths.runs, 'myset', 'wad.json')).wad, 'myset');
    assert.equal(existsSync(join(sb4.paths.runs, 'extra')), false, 'keyed on the last PWAD');
  });

  test('prepare-map files an unregistered set under its first PWAD, like parseDemo and triage', (t) => {
    const sb5 = withSandbox(t, { wads });
    const r = prepare(sb5, ['--pwad', 'Extra.wad', '--out', join(sb5.root, 'out')]);
    assert.equal(r.code, 0, r.stderr);
    assert.equal(readJson(join(sb5.paths.runs, 'synth', 'wad.json')).wad, 'synth');
    assert.equal(existsSync(join(sb5.paths.runs, 'extra')), false, 'keyed on the last PWAD');
  });
});

// From the B-15 code review (R4 item 2): prepare-map kept the case of a registry id, so data/MySet/ did not
// match the lower-case folders the category code writes. Names are now lower case everywhere.
test('regression: prepare-map filed data under a registry id with capitals as written', (t) => {
  const registry = JSON.stringify({ wads: { MySet: { files: ['Synth.wad'] } }, cosmetic: [] });
  const sb6 = withSandbox(t, { wads: WADS, data: { 'wads.json': registry } });
  const r = prepare(sb6, []);
  assert.equal(r.code, 0, r.stderr);
  // readdirSync, not existsSync: the file system may not care about case (Windows)
  assert.deepEqual(listDir(sb6.paths.data), ['runs', 'wads.json']);
  assert.deepEqual(listDir(sb6.paths.runs), ['myset']);
  assert.equal(readJson(join(sb6.paths.runs, 'myset', 'wad.json')).wad, 'myset');
  assert.deepEqual(listDir(join(sb6.paths.runs, 'myset')), ['myset01', 'wad.json']);
});

// ---- BL26: things.json carries the sprite of every thing, custom monsters included

const DOG_PWAD = buildWad({
  lumps: mapLumps('MAP01', {
    ...twoRoomMap(),
    THINGS: encodeThings([
      { x: 64, y: 64, angle: 90, type: 1, flags: 7 },
      { x: 200, y: 32, type: 888, flags: 7 }, // MBF dog
      { x: 220, y: 64, type: 9999, flags: 7 }, // in no table
    ]),
  }),
});
describe('prepare-map sprites of custom and unknown thing types (BL26)', () => {
  let dogThings;
  let sb2;
  before(() => {
    sb2 = makeSandbox({ wads: { 'DOOM2.WAD': IWAD, 'Dog.wad': DOG_PWAD } });
    prepare(sb2, [], { trace: null, pwads: ['Dog.wad'] }); // exits 1 for the unknown type; the files are still written
    dogThings = readJson(sb2.paths.runs, 'dog', 'dog01', 'map', 'things.json');
  });
  after(() => sb2?.cleanup());

  test("prepare-map names a custom monster's sprite (dog, MBF doomednum 888)", () => {
    assert.equal(dogThings[1].type, 888);
    assert.equal(dogThings[1].sprite, 'DOGS');
    assert.equal(dogThings[1].category, 'monster');
  });

  test('prepare-map writes sprite: null for a type the table does not know', () => {
    assert.equal(dogThings[2].name, 'Unknown type 9999');
    assert.equal(dogThings[2].sprite, null);
  });
});

// ---- BL2: empty traces and the exit code

const UNKNOWN_PWAD = buildWad({
  lumps: mapLumps('MAP01', { ...twoRoomMap(), THINGS: encodeThings([...SYNTH_THINGS, { x: 64, y: 32, type: 7777, flags: 7 }]) }),
});
const checkNamed = (v, name) => {
  const c = v.checks.find((x) => x.name === name);
  assert.ok(c, `check '${name}' missing; got ${v.checks.map((x) => x.name).join(' | ')}`);
  return c;
};
const MAP_CHECKS = ['no unknown thing types', 'no unknown line specials', 'every thing located in a sector'];
const STACK = /TypeError|\n\s+at /;

describe('prepare-map with an empty trace or a failing check', () => {
  test("prepare-map writes the map files and a failed 'trace has events' check for a header-only trace, and exits 1", (t) => {
    const sb = withSandbox(t, { wads: WADS });
    const out = join(sb.root, 'out');
    const r = prepare(sb, ['--out', out], { trace: TRACE_HEADER + '\r\n' });
    assert.ok(existsSync(out), `${out} missing; stderr: ${r.stderr}`);
    assert.deepEqual(listDir(out), MAP_FILES, `stderr: ${r.stderr}`);
    const v = readJson(out, 'validation.json');
    assert.equal(checkNamed(v, 'trace has events').ok, false);
    for (const name of MAP_CHECKS) assert.equal(checkNamed(v, name).ok, true, `${name}: ${checkNamed(v, name).detail}`);
    assert.ok(r.stdout.includes('[FAIL] trace has events'), `stdout: ${r.stdout}`);
    assert.doesNotMatch(r.stderr, STACK);
    assert.equal(r.code, 1, r.stderr);
  });

  test('prepare-map treats an empty trace file like a header-only one', (t) => {
    const sb = withSandbox(t, { wads: WADS });
    const out = join(sb.root, 'out');
    const r = prepare(sb, ['--out', out], { trace: '' });
    assert.deepEqual(listDir(out), MAP_FILES, `stderr: ${r.stderr}`);
    assert.equal(checkNamed(readJson(out, 'validation.json'), 'trace has events').ok, false);
    assert.equal(r.code, 1, r.stderr);
  });

  test('prepare-map writes its files but exits 1 when a validation check fails', (t) => {
    const sb = withSandbox(t, { wads: { 'DOOM2.WAD': IWAD, 'Unknown.wad': UNKNOWN_PWAD } });
    const out = join(sb.root, 'out');
    const r = prepare(sb, ['--out', out], { trace: null, pwads: ['Unknown.wad'] });
    assert.deepEqual(listDir(out), MAP_FILES, `stderr: ${r.stderr}`);
    const c = checkNamed(readJson(out, 'validation.json'), 'no unknown thing types');
    assert.equal(c.ok, false);
    assert.equal(c.detail, '7777');
    assert.ok(r.stdout.includes('[FAIL] no unknown thing types'), `stdout: ${r.stdout}`);
    assert.doesNotMatch(r.stderr, STACK);
    assert.equal(r.code, 1, r.stderr);
  });
});

// ---- BL3: DEHACKED lumps accumulate

const dehPwad = (text) => buildWad({ lumps: [{ name: 'DEHACKED', data: `Patch File for DeHackEd v3.0\n${text}` }] });
const RENAME_PWAD = dehPwad('Thing 2 (Rifleman)\n');
const TWEAK_PWAD = dehPwad('Thing 3\nHit points = 50\n');

test('regression: prepare-map lost thing names from an earlier DEHACKED lump', (t) => {
  const sb = withSandbox(t, { wads: { ...WADS, 'Rename.wad': RENAME_PWAD, 'Tweak.wad': TWEAK_PWAD } });
  const out = join(sb.root, 'out');
  const r = prepare(sb, ['--out', out], { pwads: ['Synth.wad', 'Rename.wad', 'Tweak.wad'] });
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(readJson(out, 'validation.json').stats.dehacked, ['Rename.wad:DEHACKED', 'Tweak.wad:DEHACKED']);
  assert.deepEqual(readJson(out, 'things.json').map((x) => x.name),
    ['Player 1 start', 'Clip', 'Rifleman', 'Shotgun guy', 'Chaingunner']);
});
