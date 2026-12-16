import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, normalize, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

import { withSandbox } from '../helpers/sandbox.mjs';
import { buildDemo } from '../helpers/build-demo.mjs';
import { buildWad } from '../helpers/build-wad.mjs';
import { parseCsv } from '../../scripts/lib/demo.mjs';

// scripts/demo.mjs run as a child process against a sandbox. The real dsda-doom is never
// launched: the sandbox defaults both exes to a missing file, and only DRA_DSDA_EXE /
// DRA_TRACE_EXE = FAKE (test/helpers/fake-dsda.mjs) are set per test.
const DEMO_CLI = fileURLToPath(new URL('../../scripts/demo.mjs', import.meta.url));
const FAKE = fileURLToPath(new URL('../helpers/fake-dsda.mjs', import.meta.url));
const LEVELSTAT = readFileSync(new URL('../fixtures/levelstat-189.txt', import.meta.url), 'latin1');
const ANALYSIS = readFileSync(new URL('../fixtures/analysis-189.txt', import.meta.url), 'latin1');

const TRIAGE_HEADER = 'file,number,bytes,recorded,format,version,skill,map,category,wad,wadFlag,complevel,players,tics,time,port,cmdline,features,error';
const STD_CMDLINE = '-iwad "DOOM2.WAD" -file "map.wad"';
const FINISHED = { files: { 'levelstat.txt': LEVELSTAT, 'analysis.txt': ANALYSIS } };

const inside = (dir, p) => {
  const rel = relative(normalize(dir), normalize(p));
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
};
const valueAfter = (args, flag) => {
  const i = args.indexOf(flag);
  return i === -1 ? undefined : args[i + 1];
};
const lines = (s) => s.split(/\r?\n/);

// Writes the stub scenario for this test; does not touch process.env.
function scenario(sb, obj) {
  const dir = join(sb.root, 'fake-dsda');
  mkdirSync(dir, { recursive: true });
  const scenarioPath = join(dir, 'scenario.json');
  const argsFile = join(dir, 'args.json');
  writeFileSync(scenarioPath, JSON.stringify({ argsFile, ...obj }));
  return { scenarioPath, argsFile };
}

function cli(sb, args, extraEnv = {}) {
  const r = spawnSync(process.execPath, [DEMO_CLI, ...args], {
    cwd: sb.root,
    env: { ...process.env, ...sb.env, ...extraEnv },
    encoding: 'utf8',
    timeout: 20000,
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

const demo = (cmdline, tics) => buildDemo({ map: 4, tics, footer: { cmdline } });

const sbWith = (t, spec = {}) => withSandbox(t, {
  ...spec,
  wads: spec.wads ?? { 'DOOM2.WAD': '', 'Map.wad': '' },
});

const readArgs = (argsFile) => JSON.parse(readFileSync(argsFile, 'utf8')).args;

describe('scripts/demo.mjs triage', () => {
  test('triage prints the demo and error count and writes the triage CSV', (t) => {
    const strg = demo('-iwad "DOOM2.WAD" -file "STRG.wad"', 30);
    const sb = withSandbox(t, {
      demos: {
        'strg04m-00189.lmp': strg,
        'strg04-00257.lmp': demo('-iwad "DOOM2.WAD" -file "STRG.wad"', 20),
        'kditd-01367.lmp': Buffer.from([99, 0, 0, 0]),
      },
    });
    const csv = join(sb.root, 'out', 'triage.csv');
    const r = cli(sb, ['triage', sb.paths.demos, '--csv', csv]);
    assert.equal(r.code, 0, r.stderr);
    assert.ok(lines(r.stdout).includes('3 demos, 1 errors'), r.stdout);

    const text = readFileSync(csv, 'utf8');
    assert.equal(lines(text)[0], TRIAGE_HEADER);
    const rows = parseCsv(text);
    assert.deepEqual(rows.map((x) => x.file), ['kditd-01367.lmp', 'strg04-00257.lmp', 'strg04m-00189.lmp']);
    const [kditd, strg04, strg04m] = rows;
    assert.equal(strg04m.number, '189');
    assert.equal(strg04m.map, 'MAP04');
    assert.equal(strg04m.category, 'm');
    assert.equal(strg04m.wad, 'strg');
    assert.equal(strg04m.tics, '30');
    assert.equal(strg04m.skill, 'UV');
    assert.equal(strg04m.bytes, String(strg.length));
    assert.match(strg04m.recorded, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/);
    assert.equal(strg04.category, '');
    assert.equal(kditd.category, '?');
    assert.equal(kditd.number, '1367');
    assert.equal(kditd.error, 'unsupported demo version 99');
  });

  test('regression: triage --min-tics keeps demos at the limit or longer, and unreadable demos so errors stay visible', (t) => {
    const sb = withSandbox(t, {
      demos: {
        'r-00099.lmp': demo(STD_CMDLINE, 99),
        'r-00100.lmp': demo(STD_CMDLINE, 100),
        'r-00101.lmp': demo(STD_CMDLINE, 101),
        'bad-00001.lmp': Buffer.from([99, 0, 0, 0]),
      },
    });
    const csv = join(sb.root, 'out', 'triage.csv');
    const r = cli(sb, ['triage', sb.paths.demos, '--min-tics', '100', '--csv', csv]);
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(parseCsv(readFileSync(csv, 'utf8')).map((x) => x.file), ['bad-00001.lmp', 'r-00100.lmp', 'r-00101.lmp']);
    assert.ok(lines(r.stdout).includes('3 demos, 1 errors'), r.stdout);
  });

  test('regression: triage rejects a non-numeric --min-tics', (t) => {
    const sb = withSandbox(t, { demos: { 'r-00100.lmp': demo(STD_CMDLINE, 100) } });
    const r = cli(sb, ['triage', sb.paths.demos, '--min-tics', 'abc']);
    assert.notEqual(r.code, 0);
    assert.match(r.stderr, /--min-tics/);
  });

  test('triage applies --filter to folder entries', (t) => {
    const d = demo(STD_CMDLINE, 5);
    const sb = withSandbox(t, {
      demos: { 'strg04m-00001.lmp': d, 'STRG04M-00002.LMP': d, 'other-00003.lmp': d, 'notes.txt': 'hi' },
    });
    const csv = join(sb.root, 'out.csv');
    const r = cli(sb, ['triage', sb.paths.demos, '--filter', 'strg04m-*.lmp', '--csv', csv]);
    assert.equal(r.code, 0, r.stderr);
    assert.ok(lines(r.stdout).includes('2 demos, 0 errors'), r.stdout);
    assert.deepEqual(parseCsv(readFileSync(csv, 'utf8')).map((x) => x.file), ['STRG04M-00002.LMP', 'strg04m-00001.lmp']);
  });

  test('regression: triage with no matching demos still writes the CSV, replacing an old one', (t) => {
    const sb = withSandbox(t, { demos: { 'a-00001.lmp': demo(STD_CMDLINE, 5) } });
    const csv = sb.write('out/triage.csv', 'stale\n');
    const r = cli(sb, ['triage', sb.paths.demos, '--filter', 'zzz*.lmp', '--csv', csv]);
    assert.equal(r.code, 0, r.stderr);
    assert.ok(lines(r.stdout).includes('0 demos, 0 errors'), r.stdout);
    assert.equal(readFileSync(csv, 'utf8'), TRIAGE_HEADER + '\n');
  });

  // AC18: WAD identity via the registry (<dataDir>/wads.json) and the wads folder.
  const triageRow = (sb) => {
    const csv = join(sb.root, 'out', 'triage.csv');
    const r = cli(sb, ['triage', sb.paths.demos, '--csv', csv]);
    assert.equal(r.code, 0, r.stderr);
    const rows = parseCsv(readFileSync(csv, 'utf8'));
    assert.equal(rows.length, 1);
    return rows[0];
  };

  test('triage writes the registry id and an empty flag', (t) => {
    const sb = withSandbox(t, {
      data: { 'wads.json': JSON.stringify({ wads: { sodfinal: { files: ['sodfinal.wad'], aliases: ['sod.wad'] } } }) },
      demos: { 'sod01-00001.lmp': demo('-iwad "DOOM2.WAD" -file "sod.wad"', 5) },
    });
    const row = triageRow(sb);
    assert.equal(row.wad, 'sodfinal');
    assert.equal(row.wadFlag, '');
  });

  test('triage ignores a cosmetic PWAD found in the wads folder', (t) => {
    const sb = withSandbox(t, {
      data: { 'wads.json': JSON.stringify({ wads: { strg: { files: ['strg.wad'] } } }) },
      wads: { 'hud.wad': buildWad({ lumps: [{ name: 'PLAYPAL' }] }) },
      demos: { 'strg04m-00001.lmp': demo('-iwad "DOOM2.WAD" -file "STRG.wad" "hud.wad"', 5) },
    });
    const row = triageRow(sb);
    assert.equal(row.wad, 'strg');
    assert.equal(row.wadFlag, '');
  });

  test('triage flags an unknown set and a PWAD it cannot inspect', (t) => {
    const sb = withSandbox(t, {
      demos: { 'myst01-00001.lmp': demo('-iwad "DOOM2.WAD" -file "mystery.wad"', 5) },
    });
    const row = triageRow(sb);
    assert.equal(row.wad, 'mystery');
    assert.equal(typeof row.wadFlag, 'string', `wadFlag column missing: ${JSON.stringify(row)}`);
    assert.match(row.wadFlag, /^unknown/);
    assert.match(row.wadFlag, /mystery\.wad/);
  });

  // B02 AC4/AC5: complevel mismatch note in wadFlag and a mismatch count line.
  const flags = (sb) => { // file -> wadFlag, plus stdout
    const csv = join(sb.root, 'out', 'triage.csv');
    const r = cli(sb, ['triage', sb.paths.demos, '--csv', csv]);
    assert.equal(r.code, 0, r.stderr);
    return { stdout: r.stdout, byFile: Object.fromEntries(parseCsv(readFileSync(csv, 'utf8')).map((x) => [x.file, x.wadFlag])) };
  };
  const reg = (wads) => ({ 'wads.json': JSON.stringify({ wads }) });
  const vdemo = (cmdline, opts = {}) => buildDemo({ tics: 5, ...opts, footer: { cmdline } });
  // the registry holds no complevel (user, 2026-12-06): the expected one is the WAD's COMPLVL lump, else the one most
  // of its demos were recorded at
  const CL_WADS = { doom: { files: [] }, haste: { files: ['haste.wad'] }, strg: { files: ['strg.wad'] } };

  test('triage notes a demo recorded at another complevel than most demos of its WAD', (t) => {
    const sb = withSandbox(t, {
      data: reg(CL_WADS),
      demos: {
        'e1m1-00001.lmp': vdemo('-iwad "DOOM.WAD" -complevel 2'),
        'e1m1-00002.lmp': vdemo('-iwad "DOOM.WAD" -complevel 3'),
        'e1m1-00003.lmp': vdemo('-iwad "DOOM.WAD"'),        // vanilla on DOOM.WAD: 3
        'haste01-00001.lmp': vdemo('-iwad "DOOM2.WAD" -file "haste.wad"', { version: 202, compat: 0 }),
        'strg04-00001.lmp': vdemo('-iwad "DOOM2.WAD" -file "strg.wad" -complevel 2', { map: 4 }),
      },
    });
    assert.deepEqual(flags(sb).byFile, {
      'e1m1-00001.lmp': 'complevel 2 (most doom demos: 3)',
      'e1m1-00002.lmp': '',
      'e1m1-00003.lmp': '',
      'haste01-00001.lmp': '',      // its only demo: nothing to differ from
      'strg04-00001.lmp': '',
    });
  });

  test("a WAD's COMPLVL lump sets the expected complevel ('mbf' = 11)", (t) => {
    const sb = withSandbox(t, {
      data: reg(CL_WADS),
      wads: { 'haste.wad': buildWad({ lumps: [{ name: 'COMPLVL', data: Buffer.from('mbf', 'latin1') }] }) },
      demos: {
        'haste01-00001.lmp': vdemo('-iwad "DOOM2.WAD" -file "haste.wad"', { version: 202, compat: 0 }),   // Boom: 9
        'haste01-00002.lmp': vdemo('-iwad "DOOM2.WAD" -file "haste.wad" -complevel 11'),
      },
    });
    assert.deepEqual(flags(sb).byFile, {
      'haste01-00001.lmp': 'complevel 9 (haste COMPLVL: 11)',
      'haste01-00002.lmp': '',
    });
  });

  test('no flag when no complevel is most common (a tie)', (t) => {
    const sb = withSandbox(t, {
      data: reg(CL_WADS),
      demos: {
        'e1m1-00001.lmp': vdemo('-iwad "DOOM.WAD" -complevel 2'),
        'e1m1-00002.lmp': vdemo('-iwad "DOOM.WAD" -complevel 3'),
      },
    });
    assert.deepEqual(flags(sb).byFile, { 'e1m1-00001.lmp': '', 'e1m1-00002.lmp': '' });
  });

  test('triage prints the number of complevel mismatches after the demo count', (t) => {
    const sb = withSandbox(t, {
      data: reg(CL_WADS),
      demos: {
        'e1m1-00001.lmp': vdemo('-iwad "DOOM.WAD" -complevel 2'),
        'e1m1-00004.lmp': vdemo('-iwad "DOOM.WAD" -complevel 4'),
        'e1m1-00002.lmp': vdemo('-iwad "DOOM.WAD" -complevel 3'),
        'e1m1-00003.lmp': vdemo('-iwad "DOOM.WAD" -complevel 3'),
      },
    });
    const r = cli(sb, ['triage', sb.paths.demos]);
    assert.equal(r.code, 0, r.stderr);
    const out = lines(r.stdout);
    assert.ok(out.includes('4 demos, 0 errors'), r.stdout);
    assert.ok(out.includes('complevel mismatches: 2'), r.stdout);
    assert.equal(out.indexOf('complevel mismatches: 2'), out.indexOf('4 demos, 0 errors') + 1, r.stdout);
  });

  test('triage prints zero complevel mismatches when none differ', (t) => {
    const sb = withSandbox(t, {
      data: reg({ strg: { files: ['strg.wad'] } }),
      demos: { 'strg04-00001.lmp': vdemo('-iwad "DOOM2.WAD" -file "strg.wad" -complevel 2', { map: 4 }) },
    });
    const r = cli(sb, ['triage', sb.paths.demos, '--quiet']);
    assert.equal(r.code, 0, r.stderr);
    assert.ok(lines(r.stdout).includes('complevel mismatches: 0'), r.stdout);
  });

  test('triage appends the complevel note to the unknown note', (t) => {
    const sb = withSandbox(t, {
      data: reg({ strg: { files: ['strg.wad'] } }),
      demos: {
        'strg04-00001.lmp': vdemo('-iwad "DOOM2.WAD" -file "strg.wad" "extra.wad" -complevel 2', { map: 4 }),
        'strg04-00002.lmp': vdemo('-iwad "DOOM2.WAD" -file "strg.wad" -complevel 3', { map: 4 }),
        'strg04-00003.lmp': vdemo('-iwad "DOOM2.WAD" -file "strg.wad" -complevel 3', { map: 4 }),
        'myst01-00001.lmp': vdemo('-iwad "DOOM2.WAD" -file "mystery.wad" "extra.wad" -complevel 2'),
      },
    });
    assert.deepEqual(flags(sb).byFile, {
      'strg04-00001.lmp': 'unknown; not inspected: extra.wad; complevel 2 (most strg demos: 3)',
      'strg04-00002.lmp': '',
      'strg04-00003.lmp': '',
      'myst01-00001.lmp': 'unknown; not inspected: mystery.wad extra.wad',
    });
  });
});

describe('scripts/demo.mjs playback', () => {
  test('playback --min-tics skips demos shorter than the limit and keeps those at it', (t) => {
    const sb = sbWith(t, {
      dsdaExe: FAKE,
      demos: {
        'r-00099.lmp': demo(STD_CMDLINE, 99),
        'r-00100.lmp': demo(STD_CMDLINE, 100),
        'r-00101.lmp': demo(STD_CMDLINE, 101),
      },
    });
    const { scenarioPath } = scenario(sb, FINISHED);
    const csv = join(sb.root, 'out', 'playback.csv');
    const r = cli(sb, ['playback', sb.paths.demos, '--min-tics', '100', '--jobs', '1', '--csv', csv],
      { DRA_FAKE_DSDA_SCENARIO: scenarioPath });
    assert.equal(r.code, 0, r.stderr);
    assert.ok(r.stdout.startsWith('2 demos in'), r.stdout);
    assert.ok(r.stdout.includes('2 finished, 0 errors'), r.stdout);
    assert.deepEqual(parseCsv(readFileSync(csv, 'utf8')).map((x) => x.file), ['r-00100.lmp', 'r-00101.lmp']);
    assert.ok(lines(r.stdout).some((l) => l.includes('r-00100.lmp') && l.includes('6:10.17')
      && l.includes('K 224/224') && l.includes('UV Max')), r.stdout);
  });

  test('playback finds WADs in data/<wad>/wads before the configured wads dir', (t) => {
    const sb = sbWith(t, {
      dsdaExe: FAKE,
      data: { 'runs/strg/wads/STRG.wad': '' },
      wads: { 'DOOM2.WAD': '', 'STRG.wad': '' },
      demos: { 's-00001.lmp': demo('-iwad "DOOM2.WAD" -file "STRG.wad"', 10) },
    });
    const { scenarioPath, argsFile } = scenario(sb, FINISHED);
    const r = cli(sb, ['playback', join(sb.paths.demos, 's-00001.lmp')], { DRA_FAKE_DSDA_SCENARIO: scenarioPath });
    assert.equal(r.code, 0, r.stderr);
    assert.ok(r.stdout.includes('1 finished'), r.stdout);
    const args = readArgs(argsFile);
    const file = valueAfter(args, '-file');
    const iwad = valueAfter(args, '-iwad');
    assert.ok(inside(sb.paths.data, file), `-file ${file} not inside ${sb.paths.data}`);
    assert.equal(normalize(file).toLowerCase(), normalize(join(sb.paths.runs, 'strg', 'wads', 'STRG.wad')).toLowerCase());
    assert.ok(inside(sb.paths.wads, iwad), `-iwad ${iwad} not inside ${sb.paths.wads}`);
  });

  test('playback reports finished runs and errors per demo', (t) => {
    const sb = sbWith(t, {
      dsdaExe: FAKE,
      demos: {
        'good-00001.lmp': demo(STD_CMDLINE, 10),
        'bad-00002.lmp': demo('-iwad "DOOM2.WAD" -file "missing.wad"', 10),
      },
    });
    const { scenarioPath } = scenario(sb, FINISHED);
    const r = cli(sb, ['playback', sb.paths.demos, '--jobs', '1'], { DRA_FAKE_DSDA_SCENARIO: scenarioPath });
    assert.equal(r.code, 0, r.stderr);
    assert.ok(r.stdout.includes('2 demos'), r.stdout);
    assert.ok(r.stdout.includes('1 finished, 1 errors'), r.stdout);
    assert.ok(lines(r.stdout).some((l) => l.includes('good-00001.lmp') && l.includes('6:10.17')), r.stdout);
    assert.ok(lines(r.stdout).some((l) => l.startsWith('  ! bad-00002.lmp: WAD not found: missing.wad')), r.stdout);
  });

  test('regression: playback rejects a non-numeric --min-tics instead of skipping every demo', (t) => {
    const sb = sbWith(t, { dsdaExe: FAKE, demos: { 'p-00001.lmp': demo(STD_CMDLINE, 10) } });
    const { scenarioPath, argsFile } = scenario(sb, FINISHED);
    const r = cli(sb, ['playback', sb.paths.demos, '--min-tics', 'abc'], { DRA_FAKE_DSDA_SCENARIO: scenarioPath });
    assert.equal(r.code, 1, `stdout: ${r.stdout}\nstderr: ${r.stderr}`);
    assert.match(r.stderr, /--min-tics/);
    assert.match(r.stderr, /abc/);
    assert.equal(existsSync(argsFile), false, 'a replay was started');
  });

  for (const bad of ['abc', '0']) {
    test(`regression: playback rejects a non-numeric --jobs instead of replaying nothing (--jobs ${bad})`, (t) => {
      const sb = sbWith(t, { dsdaExe: FAKE, demos: { 'p-00001.lmp': demo(STD_CMDLINE, 10) } });
      const { scenarioPath, argsFile } = scenario(sb, FINISHED);
      const r = cli(sb, ['playback', sb.paths.demos, '--jobs', bad], { DRA_FAKE_DSDA_SCENARIO: scenarioPath });
      assert.equal(r.code, 1, `stdout: ${r.stdout}\nstderr: ${r.stderr}`);
      assert.match(r.stderr, /--jobs/);
      assert.ok(r.stderr.includes(bad), r.stderr);
      assert.equal(existsSync(argsFile), false, 'a replay was started');
    });
  }
});

describe('scripts/demo.mjs trace', () => {
  test('trace writes the trace CSV via the configured trace exe', (t) => {
    const sb = sbWith(t, { traceExe: FAKE, demos: { 't-00001.lmp': demo(STD_CMDLINE, 10) } });
    const { scenarioPath, argsFile } = scenario(sb, { files: { ...FINISHED.files, 'trace.csv': 'tic,x\n0,1\n' } });
    const out = join(sb.root, 'out', 'sub', 't.csv');
    const r = cli(sb, ['trace', join(sb.paths.demos, 't-00001.lmp'), '--out', out], { DRA_FAKE_DSDA_SCENARIO: scenarioPath });
    assert.equal(r.code, 0, `stdout: ${r.stdout}\nstderr: ${r.stderr}`);
    assert.equal(readFileSync(out, 'utf8'), 'tic,x\n0,1\n');
    assert.ok(r.stdout.includes('finished 6:10.17'), r.stdout);
    assert.ok(r.stdout.includes(`trace → ${out}`), r.stdout);
    assert.equal(valueAfter(readArgs(argsFile), '-trace'), 'trace.csv');
  });

  test('trace fails with a clear message when the trace exe is missing', (t) => {
    const sb = withSandbox(t, { demos: { 't-00001.lmp': demo(STD_CMDLINE, 10) } });
    const out = join(sb.root, 't.csv');
    const r = cli(sb, ['trace', join(sb.paths.demos, 't-00001.lmp'), '--out', out]);
    assert.equal(r.code, 1);
    assert.ok(r.stderr.includes(`trace build not found: ${sb.env.DRA_TRACE_EXE}`), r.stderr);
    assert.equal(existsSync(out), false);
  });

  test('trace exits non-zero when the exe writes no trace', (t) => {
    const sb = sbWith(t, { traceExe: FAKE, demos: { 't-00001.lmp': demo(STD_CMDLINE, 10) } });
    const { scenarioPath } = scenario(sb, FINISHED);
    const out = join(sb.root, 'out', 't.csv');
    const r = cli(sb, ['trace', join(sb.paths.demos, 't-00001.lmp'), '--out', out], { DRA_FAKE_DSDA_SCENARIO: scenarioPath });
    assert.equal(r.code, 1, `stdout: ${r.stdout}\nstderr: ${r.stderr}`);
    assert.ok(r.stdout.includes('! no trace written (is this the trace build?)'), r.stdout);
    assert.equal(existsSync(out), false);
  });
});

describe('scripts/demo.mjs usage', () => {
  test('an unknown or missing subcommand prints usage with exit code 2', (t) => {
    const sb = withSandbox(t);
    for (const args of [['frobnicate'], []]) {
      const r = cli(sb, args);
      assert.equal(r.code, 2, `args ${JSON.stringify(args)}: ${r.stderr}`);
      assert.match(r.stderr, /usage: node scripts\/demo\.mjs <triage\|playback\|trace\|register>/);
      assert.equal(r.stdout, '');
    }
  });

  test('regression: an unknown option prints a one-line message naming it, with exit code 2', (t) => {
    const sb = withSandbox(t, { demos: { 'a-00001.lmp': demo(STD_CMDLINE, 5) } });
    const r = cli(sb, ['triage', sb.paths.demos, '--bogus']);
    assert.equal(r.code, 2, `stderr: ${r.stderr}`);
    const errLines = r.stderr.trim().split(/\r?\n/);
    assert.equal(errLines.length, 1, `expected one stderr line, got:\n${r.stderr}`);
    assert.match(errLines[0], /--bogus/);
    assert.doesNotMatch(r.stderr, /^\s+at /m);
  });
});

// From the B-02 code review: the complevel check only compares WADs the registry knows, and the triage CSV
// shows every demo's recorded complevel.
describe('regression: triage complevel review fixes', () => {
  const run = (sb) => {
    const csv = join(sb.root, 'out', 'triage.csv');
    const r = cli(sb, ['triage', sb.paths.demos, '--csv', csv]);
    assert.equal(r.code, 0, r.stderr);
    return Object.fromEntries(parseCsv(readFileSync(csv, 'utf8')).map((x) => [x.file, x]));
  };
  const demo = (cmdline, opts = {}) => buildDemo({ tics: 5, ...opts, footer: { cmdline } });
  const data = { 'wads.json': JSON.stringify({ wads: { doom2: { files: [] }, strg: { files: ['strg.wad'] } } }) };

  test('an unregistered PWAD named like a registry id is not compared with that entry', (t) => {
    const sb = withSandbox(t, { data, demos: { 'x01-00001.lmp': demo('-iwad "DOOM2.WAD" -file "doom2.wad" -complevel 9') } });
    const row = run(sb)['x01-00001.lmp'];
    assert.equal(row.wad, 'doom2');
    assert.doesNotMatch(row.wadFlag, /complevel/);
  });

  test('the triage CSV has each demo\'s recorded complevel', (t) => {
    const sb = withSandbox(t, { data, demos: {
      'strg04-00001.lmp': demo('-iwad "DOOM2.WAD" -file "strg.wad" -complevel 2', { map: 4 }),
      'strg04-00002.lmp': demo('-iwad "DOOM2.WAD" -file "strg.wad"', { map: 4 }),
      'haste01-00001.lmp': demo('-iwad "DOOM2.WAD" -file "haste.wad"', { version: 202, compat: 0 }),
      'nofooter-00001.lmp': buildDemo({ tics: 5 }),
    } });
    const rows = run(sb);
    assert.equal(rows['strg04-00001.lmp'].complevel, '2');
    assert.equal(rows['strg04-00002.lmp'].complevel, '2', 'inferred from the Doom 2 IWAD');
    assert.equal(rows['haste01-00001.lmp'].complevel, '9', 'Boom 202 header');
    assert.equal(rows['nofooter-00001.lmp'].complevel, '');
  });
});

describe('demo.mjs register (user, 2026-12-06: the WAD ingest registers a WAD from its file)', () => {
  const wadsJson = sb => JSON.parse(readFileSync(join(sb.paths.data, 'wads.json'), 'utf8'));
  test('register <wad> adds a gameplay WAD as an entry and a WAD without maps or gameplay lumps as cosmetic', (t) => {
    const sb = withSandbox(t, {
      data: { 'wads.json': JSON.stringify({ wads: { doom2: { files: [] } }, cosmetic: [] }) },
      wads: { 'NewMaps.wad': buildWad({ lumps: [{ name: 'MAP01' }, { name: 'THINGS' }] }), 'hud.wad': buildWad({ lumps: [{ name: 'PLAYPAL' }] }) },
    });
    const a = cli(sb, ['register', 'NewMaps.wad']);
    assert.equal(a.code, 0, a.stderr);
    assert.match(a.stdout, /registered newmaps: NewMaps\.wad/);
    const b = cli(sb, ['register', join(sb.paths.wads, 'hud.wad')]);
    assert.equal(b.code, 0, b.stderr);
    assert.match(b.stdout, /hud\.wad: cosmetic/);
    assert.deepEqual(wadsJson(sb), { wads: { doom2: { files: [] }, newmaps: { files: ['NewMaps.wad'] } }, cosmetic: ['hud.wad'] });
    const again = cli(sb, ['register', 'NewMaps.wad']);
    assert.equal(again.code, 0, again.stderr);
    assert.match(again.stdout, /already registered/);
  });

  test('register a missing file, or a file another entry owns, fails and leaves wads.json alone', (t) => {
    const text = JSON.stringify({ wads: { sodfinal: { files: ['sodfinal.wad'], aliases: ['sod.wad'] } }, cosmetic: [] });
    const sb = withSandbox(t, { data: { 'wads.json': text }, wads: { 'sod.wad': buildWad({ lumps: [{ name: 'MAP01' }] }) } });
    assert.notEqual(cli(sb, ['register', 'nothere.wad']).code, 0);
    const r = cli(sb, ['register', 'sod.wad']);
    assert.notEqual(r.code, 0);
    assert.match(r.stderr, /sodfinal/);
    assert.equal(readFileSync(join(sb.paths.data, 'wads.json'), 'utf8'), text);
  });
});
