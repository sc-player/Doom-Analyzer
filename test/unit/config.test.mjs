import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, normalize, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

const KEYS = {
  DRA_DATA_DIR: 'dataDir',
  DRA_DSDA_EXE: 'dsdaExe',
  DRA_TRACE_EXE: 'traceExe',
  DRA_WAD_DIR: 'wadDir',
  DRA_DEMO_DIR: 'demoDir',
};
const ENV_NAMES = Object.keys(KEYS);

// Today's locations, pinned here on purpose (this file is not part of the hard-coded-path scan).
const USER_RELEASE = 'C:\\Users\\phili\\source\\repos\\dsda-doom\\build\\Release';
const USER_DSDA = 'C:\\Users\\phili\\source\\repos\\dsda-doom';
const FORK_EXE = join(repo, 'dsda-doom', 'build', 'Release', 'dsda-doom.exe');
const DEFAULTS = {
  dataDir: join(repo, 'data'),
  // R1: replays use the analyzer's own fork by default; the user's exe only via DRA_DSDA_EXE.
  dsdaExe: FORK_EXE,
  traceExe: FORK_EXE,
  wadDir: join(USER_RELEASE, 'wads'),
  demoDir: join(USER_RELEASE, 'demos'),
};

// Imported inside each test so a missing module fails each test on its own.
const loadConfig = () => import('../../scripts/lib/config.mjs');
const loadDsda = () => import('../../scripts/lib/dsda.mjs');

const pick = (cfg) => Object.fromEntries(Object.values(KEYS).map((k) => [k, cfg[k]]));
const normalized = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, typeof v === 'string' ? normalize(v) : v]));
const overrideValue = (envName) => join(tmpdir(), 'dra-override', envName, envName === 'DRA_DSDA_EXE' || envName === 'DRA_TRACE_EXE' ? 'dsda-doom.exe' : '');

function childEnv(overrides = {}) {
  const env = { ...process.env };
  for (const name of ENV_NAMES) delete env[name];
  return { ...env, ...overrides };
}

function runScript(script, args, cwd, env) {
  return spawnSync(process.execPath, [join(repo, 'scripts', script), ...args], {
    cwd, env, encoding: 'utf8', timeout: 30000,
  });
}

let saved;
beforeEach(() => {
  saved = Object.fromEntries(ENV_NAMES.map((n) => [n, process.env[n]]));
  for (const n of ENV_NAMES) delete process.env[n];
});
afterEach(() => {
  for (const n of ENV_NAMES) {
    if (saved[n] === undefined) delete process.env[n];
    else process.env[n] = saved[n];
  }
});

describe('getConfig', () => {
  test("getConfig returns today's paths when no DRA_* variable is set", async () => {
    const { getConfig } = await loadConfig();
    assert.deepEqual(normalized(pick(getConfig())), normalized(DEFAULTS));
  });

  test("regression: default replay exe was the user's own dsda-doom build", async () => {
    const { getConfig } = await loadConfig();
    const cfg = getConfig();
    assert.equal(normalize(cfg.dsdaExe), normalize(cfg.traceExe), 'default dsdaExe should be the fork (same as traceExe)');
    assert.equal(normalize(cfg.dsdaExe), normalize(FORK_EXE));
    assert.ok(!normalize(cfg.dsdaExe).toLowerCase().startsWith(normalize(USER_DSDA + '\\').toLowerCase()),
      `default dsdaExe must not be under the user's dsda-doom folder: ${cfg.dsdaExe}`);
  });

  for (const [envName, key] of Object.entries(KEYS)) {
    test(`${envName} overrides only ${key}`, async () => {
      const { getConfig } = await loadConfig();
      const v = overrideValue(envName);
      process.env[envName] = v;
      const cfg = getConfig();
      assert.equal(cfg[key], v);
      for (const other of Object.values(KEYS).filter((k) => k !== key)) {
        assert.equal(normalize(cfg[other]), normalize(DEFAULTS[other]), `${other} should stay default`);
      }
    });
  }

  test('getConfig applies all five overrides together', async () => {
    const { getConfig } = await loadConfig();
    const expected = {};
    for (const [envName, key] of Object.entries(KEYS)) {
      process.env[envName] = overrideValue(envName);
      expected[key] = process.env[envName];
    }
    assert.deepEqual(pick(getConfig()), expected);
  });

  test('getConfig reads the environment at call time, not at import', async () => {
    const { getConfig } = await loadConfig();
    const v = overrideValue('DRA_DATA_DIR');
    const a = getConfig();
    process.env.DRA_DATA_DIR = v;
    const b = getConfig();
    delete process.env.DRA_DATA_DIR;
    const c = getConfig();
    assert.equal(normalize(a.dataDir), normalize(DEFAULTS.dataDir));
    assert.equal(b.dataDir, v);
    assert.equal(normalize(c.dataDir), normalize(DEFAULTS.dataDir));
  });

  test('getConfig treats an empty DRA_* value as unset', async () => {
    const { getConfig } = await loadConfig();
    for (const n of ENV_NAMES) process.env[n] = '';
    assert.deepEqual(normalized(pick(getConfig())), normalized(DEFAULTS));
  });
});

describe('no hard-coded user paths', () => {
  test('dsda.mjs, demo.mjs and prepare-map.mjs contain no hard-coded user paths', () => {
    const files = ['scripts/lib/dsda.mjs', 'scripts/demo.mjs', 'scripts/prepare-map.mjs'];
    const patterns = [
      /(?<![A-Za-z])[A-Za-z]:(\\\\|\/)/, // drive-letter path (C:\\ in a JS string, or C:/)
      /[\\/]Users[\\/]/i, // user profile folder
      /dsda-doom(\\\\|\/|['"]\s*,\s*['"])build/i, // the sibling dsda-doom build tree
    ];
    const offenders = [];
    for (const file of files) {
      const lines = readFileSync(join(repo, file), 'utf8').split(/\r?\n/);
      lines.forEach((text, i) => {
        if (patterns.some((p) => p.test(text))) offenders.push(`${file}:${i + 1}: ${text.trim()}`);
      });
    }
    assert.deepEqual(offenders, []);
  });
});

describe('consumers take locations from config', () => {
  test('playDemo looks up WADs in the configured wad dir by default', async () => {
    const W = join(tmpdir(), 'dra-override', 'DRA_WAD_DIR');
    process.env.DRA_WAD_DIR = W;
    const { playDemo } = await loadDsda();
    const r = await playDemo(join(repo, 'test', 'no-such.lmp'), { iwad: 'dra-config-missing.wad' });
    assert.equal(r.finished, false);
    assert.equal(r.message, `WAD not found: dra-config-missing.wad (looked in ${W})`);
  });

  test('playDemo launches the configured dsda-doom exe by default', async () => {
    // Guard: while dsda.mjs still hard-codes the user's real exe, do not call playDemo at all.
    const src = readFileSync(join(repo, 'scripts', 'lib', 'dsda.mjs'), 'utf8');
    assert.doesNotMatch(src, /[A-Za-z]:\\\\Users/i, 'dsda.mjs still hard-codes the user exe; not spawning');

    const E = join(tmpdir(), 'dra-no-such-dir', 'dsda-doom.exe');
    process.env.DRA_DSDA_EXE = E;
    const { playDemo } = await loadDsda();
    const r = await playDemo(join(repo, 'test', 'no-such.lmp'), {
      iwad: join(repo, 'package.json'), pwads: [], timeoutMs: 5000,
    });
    assert.ok(r.message.startsWith('exit -1:'), `message: ${r.message}`);
    assert.ok(r.message.includes(E), `message should name ${E}: ${r.message}`);
    assert.ok(r.message.includes('ENOENT'), `message: ${r.message}`);
  });

  test('demo.mjs trace uses the configured trace exe', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'dra-config-'));
    try {
      const T = join(tmp, 'no-such-trace', 'dsda-doom.exe');
      const res = runScript('demo.mjs',
        ['trace', join(tmp, 'no-such.lmp'), '--out', join(tmp, 'out', 'trace.csv')],
        tmp, childEnv({ DRA_TRACE_EXE: T }));
      assert.ok(res.stderr.includes(`trace build not found: ${T}`),
        `stderr should name the configured trace exe.\nstderr: ${res.stderr}\nstdout: ${res.stdout}`);
      assert.equal(res.status, 1);
      assert.equal(existsSync(join(tmp, 'out')), false, '--out folder must not be created');
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('prepare-map looks for WADs under the configured data dir and wad dir, and --wad-dir still overrides', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'dra-config-'));
    try {
      const D = join(tmp, 'data');
      const W = join(tmp, 'wads');
      const F = join(tmp, 'flag-wads');
      const env = childEnv({ DRA_DATA_DIR: D, DRA_WAD_DIR: W });
      const base = ['--iwad', 'dra-config-missing.wad', '--map', 'MAP01'];

      const a = runScript('prepare-map.mjs', base, tmp, env);
      assert.notEqual(a.status, 0);
      assert.ok(a.stderr.includes(join(D, 'runs', 'dra-config-missing', 'wads')),
        `stderr should name the configured data dir.\nstderr: ${a.stderr}`);
      assert.ok(a.stderr.includes(W), `stderr should name the configured wad dir.\nstderr: ${a.stderr}`);

      const b = runScript('prepare-map.mjs', [...base, '--wad-dir', F], tmp, env);
      assert.ok(b.stderr.includes(F), `stderr should name --wad-dir.\nstderr: ${b.stderr}`);
      assert.ok(!b.stderr.includes(`, ${W})`), `--wad-dir should replace the configured wad dir.\nstderr: ${b.stderr}`);

      assert.equal(existsSync(D), false, 'configured data dir must not be created');
      assert.equal(existsSync(join(repo, 'data', 'dra-config-missing')), false, 'repo data/ must not be written');
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

// data layout (user, 2026-11-30): run data per WAD under data/runs/<wad>/, next to data/game/ (game data) and
// data/profile/ (player data); runsDir, gameDir and profileDir follow dataDir (DRA_DATA_DIR)
test('runsDir, gameDir and profileDir sit under dataDir and follow DRA_DATA_DIR', async () => {
  const { getConfig } = await loadConfig();
  const a = getConfig();
  assert.equal(normalize(a.runsDir), normalize(join(DEFAULTS.dataDir, 'runs')));
  assert.equal(normalize(a.gameDir), normalize(join(DEFAULTS.dataDir, 'game')));
  assert.equal(normalize(a.profileDir), normalize(join(DEFAULTS.dataDir, 'profile')));
  const v = overrideValue('DRA_DATA_DIR');
  process.env.DRA_DATA_DIR = v;
  try {
    assert.equal(normalize(getConfig().runsDir), normalize(join(v, 'runs')));
  } finally { delete process.env.DRA_DATA_DIR; }
});
