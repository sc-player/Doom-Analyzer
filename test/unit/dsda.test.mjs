import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join, normalize, relative, isAbsolute, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

// Imported inside each test so a missing export fails each test on its own.
// This file never launches the real dsda-doom. The playDemo tests launch only the fake
// (test/helpers/fake-dsda.mjs) inside a sandbox whose dsdaExe points at it.
const loadDsda = () => import('../../scripts/lib/dsda.mjs');

const inside = (dir, p) => {
  const rel = relative(normalize(dir), normalize(p));
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
};
const valueAfter = (args, flag) => {
  const i = args.indexOf(flag);
  return i === -1 ? undefined : args[i + 1];
};

let tmp, wads;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'dra-dsda-test-'));
  wads = {};
  for (const f of ['doom2.wad', 'map.wad', 'extra.wad', 'patch.deh']) {
    wads[f] = join(tmp, f);
    writeFileSync(wads[f], '');
  }
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

describe('replayArgs: trace detail (user, 2026-12-06: both traces written always; which one is read is the choice)', () => {
  test('-trace writes the event log to trace.csv; traceDetail adds -trace_detail trace-detail.csv in the same replay', async () => {
    const { replayArgs } = await loadDsda();
    const base = { demo: join(tmp, 'run.lmp'), iwad: wads['doom2.wad'], workDir: join(tmp, 'work') };
    const plain = replayArgs({ ...base, trace: true });
    assert.equal(valueAfter(plain, '-trace'), 'trace.csv');
    assert.equal(plain.includes('-trace_detail'), false);
    const both = replayArgs({ ...base, trace: true, traceDetail: true });
    assert.equal(valueAfter(both, '-trace'), 'trace.csv');
    assert.equal(valueAfter(both, '-trace_detail'), 'trace-detail.csv');
  });
});

describe('replayArgs', () => {
  test("regression: replays wrote the user's dsda-doom config", async () => {
    const { replayArgs } = await loadDsda();
    assert.equal(typeof replayArgs, 'function', 'replayArgs should be exported from scripts/lib/dsda.mjs');

    const workDir = join(tmp, 'work');
    const demo = join(tmp, 'run.lmp');
    const base = { demo, iwad: wads['doom2.wad'], pwads: [wads['map.wad'], wads['extra.wad']], workDir };

    // Without trace / deh
    const a = replayArgs({ ...base, deh: [], trace: false });
    assert.ok(Array.isArray(a), 'replayArgs returns an array');

    // Isolation: config, data and save all point inside the replay's work folder.
    for (const [flag, leaf] of [['-config', 'dsda-doom.cfg'], ['-data', 'data'], ['-save', 'save']]) {
      const v = valueAfter(a, flag);
      assert.ok(v, `${flag} missing: ${JSON.stringify(a)}`);
      assert.equal(normalize(v), normalize(join(workDir, leaf)), `${flag} value`);
      assert.ok(inside(workDir, v), `${flag} must be inside workDir: ${v}`);
    }

    // Existing arguments are kept.
    assert.equal(normalize(valueAfter(a, '-iwad')), normalize(wads['doom2.wad']));
    const fi = a.indexOf('-file');
    assert.notEqual(fi, -1, '-file missing');
    assert.deepEqual(a.slice(fi + 1, fi + 3).map(normalize), [wads['map.wad'], wads['extra.wad']].map(normalize));
    assert.equal(a.includes('-deh'), false, '-deh only when deh is given');
    assert.equal(normalize(valueAfter(a, '-fastdemo')), normalize(demo));
    for (const f of ['-nodraw', '-nosound', '-nomusic', '-levelstat', '-analysis']) {
      assert.ok(a.includes(f), `${f} missing: ${JSON.stringify(a)}`);
    }
    assert.equal(a.includes('-trace'), false, '-trace only when trace is set');

    // With trace and deh
    const b = replayArgs({ ...base, deh: [wads['patch.deh']], trace: true });
    assert.equal(normalize(valueAfter(b, '-deh')), normalize(wads['patch.deh']));
    assert.equal(valueAfter(b, '-trace'), 'trace.csv');
    for (const flag of ['-config', '-data', '-save']) {
      assert.ok(inside(workDir, valueAfter(b, flag)), `${flag} must be inside workDir with trace on`);
    }
  });
});

// AC5: resolveWad, footerWads, mapPool. The sandbox helper is loaded lazily too.
const loadSandbox = () => import('../helpers/sandbox.mjs');
const loadBuildDemo = () => import('../helpers/build-demo.mjs');

describe('resolveWad', () => {
  test('resolveWad matches names case-insensitively', async (t) => {
    const { withSandbox } = await loadSandbox();
    const { resolveWad } = await loadDsda();
    const sb = withSandbox(t, { wads: { 'DOOM2.WAD': '' } });
    assert.equal(resolveWad('doom2.wad', [sb.paths.wads]), join(sb.paths.wads, 'DOOM2.WAD'));
  });

  test('resolveWad returns the first folder that has the WAD', async (t) => {
    const { withSandbox } = await loadSandbox();
    const { resolveWad } = await loadDsda();
    const sb = withSandbox(t, { wads: { 'STRG.wad': '' }, data: { 'runs/strg/wads/STRG.wad': '' } });
    const dataWads = join(sb.paths.runs, 'strg', 'wads');
    assert.equal(resolveWad('STRG.wad', [dataWads, sb.paths.wads]), join(dataWads, 'STRG.wad'));
    assert.equal(resolveWad('STRG.wad', [sb.paths.wads, dataWads]), join(sb.paths.wads, 'STRG.wad'));
  });

  test('resolveWad skips missing and empty folder entries', async (t) => {
    const { withSandbox } = await loadSandbox();
    const { resolveWad } = await loadDsda();
    const sb = withSandbox(t, { wads: { 'map.wad': '' } });
    assert.equal(
      resolveWad('MAP.WAD', [join(sb.root, 'nope'), undefined, '', sb.paths.wads]),
      join(sb.paths.wads, 'map.wad'),
    );
  });

  test('resolveWad returns an existing absolute path as is', async (t) => {
    const { withSandbox } = await loadSandbox();
    const { resolveWad } = await loadDsda();
    const sb = withSandbox(t, { wads: { 'Abs.wad': '' } });
    const absPath = join(sb.paths.wads, 'Abs.wad');
    assert.equal(resolveWad(absPath, []), absPath);
  });

  test('resolveWad error names the WAD and every folder searched', async (t) => {
    const { withSandbox } = await loadSandbox();
    const { resolveWad } = await loadDsda();
    const sb = withSandbox(t);
    assert.throws(
      () => resolveWad('missing.wad', [sb.paths.data, sb.paths.wads]),
      (err) => {
        assert.match(err.message, /WAD not found: missing\.wad/);
        assert.ok(err.message.includes(sb.paths.data), `message names ${sb.paths.data}: ${err.message}`);
        assert.ok(err.message.includes(sb.paths.wads), `message names ${sb.paths.wads}: ${err.message}`);
        return true;
      },
    );
  });
});

describe('footerWads', () => {
  const CL = '-iwad "DOOM2.WAD" -file "a b.wad" c.wad -deh "x.deh"';
  const EXPECTED = { iwad: 'DOOM2.WAD', files: ['a b.wad', 'c.wad'], deh: ['x.deh'], complevel: null };

  test('footerWads returns IWAD, PWADs and DEH from the footer', async () => {
    const { footerWads } = await loadDsda();
    const { buildDemo } = await loadBuildDemo();
    assert.deepEqual(footerWads(buildDemo({ tics: 5, footer: { cmdline: CL } })), EXPECTED);
  });

  test('footerWads steps over 0x80 bytes inside tics', async () => {
    const { footerWads } = await loadDsda();
    const { buildDemo } = await loadBuildDemo();
    const twoPlayers = buildDemo({ players: 2, tics: 3, cmd: [0, 0x80, 0, 0], footer: { cmdline: CL } });
    const longtics = buildDemo({ version: 111, tics: 3, cmd: [0, 0x80, 0, 0, 0x80], footer: { cmdline: CL } });
    assert.deepEqual(footerWads(twoPlayers), EXPECTED, '2 players, 4-byte tics');
    assert.deepEqual(footerWads(longtics), EXPECTED, 'longtics, 5-byte tics');
  });

  test('footerWads returns null without a footer', async () => {
    const { footerWads } = await loadDsda();
    const { buildDemo } = await loadBuildDemo();
    assert.equal(footerWads(buildDemo({ tics: 5 })), null, 'marker only');
    assert.equal(footerWads(buildDemo({ tics: 5, marker: false })), null, 'no marker');
  });

  test('footerWads returns null when the footer has no CMDLINE', async () => {
    const { footerWads } = await loadDsda();
    const { buildDemo } = await loadBuildDemo();
    assert.equal(footerWads(buildDemo({ footer: { cmdline: null } })), null);
  });

  test('footerWads returns null for a buffer that is not a demo', async () => {
    const { footerWads } = await loadDsda();
    assert.equal(footerWads(Buffer.alloc(0)), null);
    assert.equal(footerWads(Buffer.from([1, 2, 3])), null);
  });
});

describe('mapPool', () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  test('mapPool keeps input order when items finish out of order', async () => {
    const { mapPool } = await loadDsda();
    const out = await mapPool([10, 6, 3, 0], 4, async (item, i) => {
      await sleep(item);
      return item + '@' + i;
    });
    assert.deepEqual(out, ['10@0', '6@1', '3@2', '0@3']);
  });

  test('mapPool never runs more than jobs at once', async () => {
    const { mapPool } = await loadDsda();
    let inFlight = 0, max = 0;
    const items = Array.from({ length: 10 }, (_, i) => i);
    const out = await mapPool(items, 3, async (item) => {
      inFlight++;
      max = Math.max(max, inFlight);
      await sleep(2);
      inFlight--;
      return item * 2;
    });
    assert.equal(max, 3);
    assert.deepEqual(out, items.map((i) => i * 2));
  });

  test('mapPool with more jobs than items runs each item once', async () => {
    const { mapPool } = await loadDsda();
    let inFlight = 0, max = 0, calls = 0;
    const out = await mapPool(['a', 'b'], 8, async (item) => {
      calls++;
      inFlight++;
      max = Math.max(max, inFlight);
      await sleep(2);
      inFlight--;
      return item.toUpperCase();
    });
    assert.equal(max, 2);
    assert.equal(calls, 2);
    assert.deepEqual(out, ['A', 'B']);
  });

  test('mapPool fires the progress callback once per item', async () => {
    const { mapPool } = await loadDsda();
    const seen = [];
    const out = await mapPool(
      [5, 1, 4, 2, 3],
      2,
      async (item, i) => {
        await sleep(item);
        return `r${i}`;
      },
      (done, total, result) => seen.push({ done, total, result }),
    );
    assert.equal(seen.length, 5);
    assert.deepEqual(seen.map((s) => s.done), [1, 2, 3, 4, 5]);
    for (const s of seen) assert.equal(s.total, 5);
    assert.deepEqual(seen.map((s) => s.result).sort(), [...out].sort());
  });

  test('mapPool on empty input resolves to an empty array', async () => {
    const { mapPool } = await loadDsda();
    let fnCalls = 0, doneCalls = 0;
    const out = await mapPool([], 4, async () => { fnCalls++; }, () => { doneCalls++; });
    assert.deepEqual(out, []);
    assert.equal(fnCalls, 0);
    assert.equal(doneCalls, 0);
  });
});

// AC6: exeCommand and playDemo against the fake dsda-doom.
describe('exeCommand', () => {
  test('exeCommand runs .mjs and .js scripts with the current node', async () => {
    const { exeCommand } = await loadDsda();
    assert.deepEqual(exeCommand('/x/fake.mjs', ['-a', 'b']), { command: process.execPath, args: ['/x/fake.mjs', '-a', 'b'] });
    assert.deepEqual(exeCommand('/x/f.JS', []), { command: process.execPath, args: ['/x/f.JS'] });
  });

  test('regression: exeCommand needs the dot: names merely ending in mjs or js run directly (BR2)', async () => {
    const { exeCommand } = await loadDsda();
    for (const exe of ['/x/dsda-mjs', '/x/fakemjs', '/x/tools-js', '/x/fake.mjs.exe', '/x/fake.jsx', '/x/fake.mjs.bak']) {
      assert.deepEqual(exeCommand(exe, ['-a']), { command: exe, args: ['-a'] }, exe);
    }
  });

  test('exeCommand runs other executables directly', async () => {
    const { exeCommand } = await loadDsda();
    assert.deepEqual(exeCommand('C:/g/dsda-doom.exe', ['-iwad', 'd.wad']), { command: 'C:/g/dsda-doom.exe', args: ['-iwad', 'd.wad'] });
  });
});

describe('playDemo with fake dsda-doom', () => {
  const FAKE = fileURLToPath(new URL('../helpers/fake-dsda.mjs', import.meta.url));
  const fixture = (name) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'latin1');
  const LEVELSTAT = fixture('levelstat-189.txt');
  const ANALYSIS = fixture('analysis-189.txt');

  const useScenario = (t, sb, scenario = {}) => {
    const argsFile = join(sb.root, 'fake-dsda', 'args.json');
    const scenarioPath = sb.write('fake-dsda/scenario.json', JSON.stringify({ argsFile, ...scenario }));
    const had = Object.prototype.hasOwnProperty.call(process.env, 'DRA_FAKE_DSDA_SCENARIO');
    const prev = process.env.DRA_FAKE_DSDA_SCENARIO;
    process.env.DRA_FAKE_DSDA_SCENARIO = scenarioPath;
    t.after(() => {
      if (had) process.env.DRA_FAKE_DSDA_SCENARIO = prev;
      else delete process.env.DRA_FAKE_DSDA_SCENARIO;
    });
    return argsFile;
  };
  const readArgs = (argsFile) => JSON.parse(readFileSync(argsFile, 'utf8'));

  const stubSandbox = async (t, extra = {}) => {
    const { withSandbox } = await loadSandbox();
    const { buildDemo } = await loadBuildDemo();
    return withSandbox(t, {
      dsdaExe: FAKE,
      wads: { 'DOOM2.WAD': '', 'Map.wad': '' },
      demos: { 'run.lmp': buildDemo({ tics: 5, footer: { cmdline: '-iwad "doom2.wad" -file "map.wad"' } }) },
      ...extra,
    });
  };

  test('playDemo reports a finished run from levelstat and analysis', async (t) => {
    const { playDemo } = await loadDsda();
    const sb = await stubSandbox(t);
    useScenario(t, sb, { files: { 'levelstat.txt': LEVELSTAT, 'analysis.txt': ANALYSIS } });
    const r = await playDemo(join(sb.paths.demos, 'run.lmp'));
    assert.equal(r.finished, true, `finished (message: ${r.message})`);
    assert.equal(r.file, 'run.lmp');
    assert.equal(r.map, 'MAP04');
    assert.equal(r.time, '6:10.17');
    assert.equal(r.timeTics, 12956);
    assert.equal(r.kills, '224/224');
    assert.equal(r.items, '43/114');
    assert.equal(r.secrets, '3/3');
    assert.equal(r.category, 'UV Max');
    assert.equal(r.message, '');
  });

  test('playDemo passes the footer WADs and replay flags to dsda-doom', async (t) => {
    const { playDemo } = await loadDsda();
    const sb = await stubSandbox(t);
    const argsFile = useScenario(t, sb, { files: { 'levelstat.txt': LEVELSTAT, 'analysis.txt': ANALYSIS } });
    const demo = join(sb.paths.demos, 'run.lmp');
    await playDemo(demo);
    const { args, cwd } = readArgs(argsFile);
    assert.equal(valueAfter(args, '-iwad'), join(sb.paths.wads, 'DOOM2.WAD'));
    assert.equal(valueAfter(args, '-file'), join(sb.paths.wads, 'Map.wad'));
    assert.equal(valueAfter(args, '-fastdemo'), demo);
    for (const f of ['-nodraw', '-nosound', '-nomusic', '-levelstat', '-analysis']) {
      assert.ok(args.includes(f), `${f} missing: ${JSON.stringify(args)}`);
    }
    assert.equal(args.includes('-trace'), false, '-trace only with traceTo');
    for (const flag of ['-config', '-data', '-save']) {
      const v = valueAfter(args, flag);
      assert.ok(v && inside(cwd, v), `${flag} must be inside the work dir ${cwd}: ${v}`);
    }
  });

  test('playDemo removes its work dir afterwards', async (t) => {
    const { playDemo } = await loadDsda();
    const sb = await stubSandbox(t);
    const argsFile = useScenario(t, sb, { files: { 'levelstat.txt': LEVELSTAT, 'analysis.txt': ANALYSIS } });
    await playDemo(join(sb.paths.demos, 'run.lmp'));
    const { cwd } = readArgs(argsFile);
    assert.ok(basename(cwd).startsWith('dra-play-'), `work dir name: ${cwd}`);
    assert.equal(existsSync(cwd), false, `work dir still exists: ${cwd}`);
  });

  test('playDemo copies the trace to traceTo', async (t) => {
    const { playDemo } = await loadDsda();
    const sb = await stubSandbox(t);
    const argsFile = useScenario(t, sb, { files: { 'levelstat.txt': LEVELSTAT, 'trace.csv': 'tic,x\n1,2\n' } });
    const traceTo = join(sb.root, 'out.csv');
    const r = await playDemo(join(sb.paths.demos, 'run.lmp'), { traceTo });
    assert.equal(r.trace, traceTo, `trace (message: ${r.message})`);
    assert.equal(readFileSync(traceTo, 'utf8'), 'tic,x\n1,2\n');
    assert.equal(r.finished, true);
    assert.equal(r.message, '');
    assert.equal(valueAfter(readArgs(argsFile).args, '-trace'), 'trace.csv');
  });

  test('playDemo reports a missing trace', async (t) => {
    const { playDemo } = await loadDsda();
    const sb = await stubSandbox(t);
    const argsFile = useScenario(t, sb, { files: { 'levelstat.txt': LEVELSTAT } });
    const traceTo = join(sb.root, 'out.csv');
    const r = await playDemo(join(sb.paths.demos, 'run.lmp'), { traceTo });
    assert.equal(existsSync(argsFile), true, `the fake dsda-doom never ran (message: ${r.message})`);
    assert.equal(r.finished, true);
    assert.match(r.message, /no trace written/);
    assert.equal('trace' in r, false);
    assert.equal(existsSync(traceTo), false);
  });

  test('playDemo reports a non-zero exit with stderr', async (t) => {
    const { playDemo } = await loadDsda();
    const sb = await stubSandbox(t);
    useScenario(t, sb, { exitCode: 3, stderr: 'boom: bad wad\n' });
    const r = await playDemo(join(sb.paths.demos, 'run.lmp'));
    assert.equal(r.finished, false);
    assert.equal(r.message, 'exit 3: boom: bad wad');
  });

  test('playDemo reports a demo without footer CMDLINE', async (t) => {
    const { playDemo } = await loadDsda();
    const { buildDemo } = await loadBuildDemo();
    const sb = await stubSandbox(t, { demos: { 'bare.lmp': buildDemo({ tics: 5 }) } });
    const argsFile = useScenario(t, sb, {});
    const r = await playDemo(join(sb.paths.demos, 'bare.lmp'));
    assert.equal(r.finished, false);
    assert.match(r.message, /no footer CMDLINE/);
    assert.equal(existsSync(argsFile), false, 'dsda-doom must not be launched');
  });

  // BL11 AC5: playDemo returns the parsed analysis.txt flags (null when the file is missing).
  test('playDemo returns the parsed analysis flags', async (t) => {
    const { playDemo } = await loadDsda();
    const sb = await stubSandbox(t);
    useScenario(t, sb, { files: { 'levelstat.txt': LEVELSTAT, 'analysis.txt': ANALYSIS } });
    const r = await playDemo(join(sb.paths.demos, 'run.lmp'));
    assert.deepEqual(r.analysis, {
      skill: 4, nomonsters: 0, respawn: 0, fast: 0, pacifist: 0, stroller: 0, reality: 0, almost_reality: 0, reborn: 0,
      '100k': 1, '100s': 1, missed_monsters: 0, missed_secrets: 0, weapon_collector: 0, tyson_weapons: 0, turbo: 0,
      solo_net: 0, coop_spawns: 0, category: 'UV Max', signature: 1,
    });
    assert.equal(r.category, 'UV Max');
    assert.equal(r.finished, true);
    assert.equal(r.message, '');
  });

  test('playDemo without analysis.txt returns analysis null', async (t) => {
    const { playDemo } = await loadDsda();
    const sb = await stubSandbox(t);
    useScenario(t, sb, { files: { 'levelstat.txt': LEVELSTAT } });
    const r = await playDemo(join(sb.paths.demos, 'run.lmp'));
    assert.equal(r.analysis, null);
    assert.equal(r.finished, true);
    assert.equal(r.category, '');
    assert.equal(r.time, '6:10.17');
    assert.equal(r.message, '');
  });

  test('playDemo returns the analysis flags of an unfinished replay', async (t) => {
    const { playDemo } = await loadDsda();
    const sb = await stubSandbox(t);
    useScenario(t, sb, { files: { 'analysis.txt': ANALYSIS } });
    const r = await playDemo(join(sb.paths.demos, 'run.lmp'));
    assert.equal(r.finished, false);
    assert.equal(typeof r.analysis, 'object');
    assert.notEqual(r.analysis, null);
    assert.equal(r.analysis.skill, 4);
    assert.equal(r.analysis.category, 'UV Max');
    assert.equal(r.category, 'UV Max');
  });

  test('playDemo returns analysis null when dsda-doom is never launched', async (t) => {
    const { playDemo } = await loadDsda();
    const { buildDemo } = await loadBuildDemo();
    const sb = await stubSandbox(t, { demos: { 'bare.lmp': buildDemo({ tics: 5 }) } });
    useScenario(t, sb, {});
    const r = await playDemo(join(sb.paths.demos, 'bare.lmp'));
    assert.equal(r.analysis, null);
    assert.match(r.message, /no footer CMDLINE/);
  });

  test('playDemo kills a hanging dsda-doom and reports a timeout', async (t) => {
    const { playDemo } = await loadDsda();
    const sb = await stubSandbox(t);
    const argsFile = useScenario(t, sb, { hang: true });
    const t0 = Date.now();
    const r = await playDemo(join(sb.paths.demos, 'run.lmp'), { exe: FAKE, timeoutMs: 2000 });
    const elapsed = Date.now() - t0;
    assert.equal(r.finished, false);
    assert.match(r.message, /timeout/);
    assert.ok(elapsed < 9000, `took ${elapsed} ms`);
    assert.equal(existsSync(argsFile), true, 'the fake dsda-doom never ran');
    assert.equal(existsSync(readArgs(argsFile).cwd), false, 'work dir still exists');
  });

  test('playDemo reports a spawn that throws at once (a bad exe path) instead of throwing', async (t) => {
    const { playDemo } = await loadDsda();
    const sb = await stubSandbox(t);
    const r = await playDemo(join(sb.paths.demos, 'run.lmp'), { exe: 'bad exe' });
    assert.equal(r.finished, false);
    assert.match(r.message, /null bytes|ERR_INVALID_ARG_VALUE|exe/);
  });

  test('regression: playDemo takes its limit from the demo length unless timeoutMs is given', async (t) => {
    const { playDemo } = await loadDsda();
    const { buildDemo } = await loadBuildDemo();
    const sb = await stubSandbox(t, { demos: { 'long.lmp': buildDemo({ tics: 40000, footer: { cmdline: '-iwad "doom2.wad" -file "map.wad"' } }) } });
    const argsFile = useScenario(t, sb, { hang: true });
    const orig = globalThis.setTimeout;
    const seen = [];
    globalThis.setTimeout = (fn, ms, ...a) => { seen.push(ms); return orig(fn, Math.min(ms, 2000), ...a); };
    try { await playDemo(join(sb.paths.demos, 'long.lmp'), { exe: FAKE }); } finally { globalThis.setTimeout = orig; }
    assert.ok(seen.includes(60000 + 10 * 40000), `timer values ${seen}`);
    assert.equal(existsSync(argsFile), true);
  });
});

// BB3: the replay timeout scales with the demo's length (a fixed limit killed 68 long demos in a parallel batch)
describe('replayTimeoutMs (BB3)', () => {
  test('regression: a short or unknown-length demo keeps the 120 s floor', async () => {
    const { replayTimeoutMs } = await loadDsda();
    assert.equal(replayTimeoutMs(0), 120000);
    assert.equal(replayTimeoutMs(13331), 193310);
    assert.equal(replayTimeoutMs(null), 120000);
  });

  test('regression: a long demo gets a longer limit than a short one', async () => {
    const { replayTimeoutMs } = await loadDsda();
    const hour = 35 * 3600;
    assert.ok(replayTimeoutMs(hour) > replayTimeoutMs(35 * 600));
    assert.ok(replayTimeoutMs(hour) >= 60000 + 10 * hour);
  });
});
