import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, normalize, relative, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const configFile = join(repo, 'scripts', 'lib', 'config.mjs');

// Imported inside each test so a missing helper fails each test on its own.
const loadSandbox = () => import('../helpers/sandbox.mjs');
const loadConfig = () => import('../../scripts/lib/config.mjs');

const ENV_NAMES = ['DRA_DATA_DIR', 'DRA_WAD_DIR', 'DRA_DEMO_DIR', 'DRA_DSDA_EXE', 'DRA_TRACE_EXE'];
const snapshotEnv = () => Object.fromEntries(ENV_NAMES.map((n) => [n, process.env[n]]));
const restoreEnv = (snap) => {
  for (const [n, v] of Object.entries(snap)) {
    if (v === undefined) delete process.env[n];
    else process.env[n] = v;
  }
};

const inside = (dir, p) => {
  const rel = relative(normalize(dir), normalize(p));
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
};
const isDir = (p) => existsSync(p) && statSync(p).isDirectory();

test('makeSandbox creates data, wads and demos with the given files', async () => {
  const { makeSandbox } = await loadSandbox();
  const sb = makeSandbox({
    wads: { 'DOOM2.WAD': '' },
    demos: { 'a.lmp': Buffer.from([1, 2]) },
    data: { 'runs/strg/wads/X.wad': 'x' },
  });
  try {
    assert.ok(inside(tmpdir(), sb.root), `root should be inside os.tmpdir(): ${sb.root}`);
    for (const k of ['data', 'wads', 'demos']) {
      assert.ok(isAbsolute(sb.paths[k]), `paths.${k} is absolute`);
      assert.ok(inside(sb.root, sb.paths[k]), `paths.${k} is inside root`);
      assert.ok(isDir(sb.paths[k]), `paths.${k} exists`);
    }
    assert.equal(normalize(sb.paths.root), normalize(sb.root));
    assert.deepEqual(readFileSync(join(sb.paths.wads, 'DOOM2.WAD')), Buffer.alloc(0));
    assert.deepEqual(readFileSync(join(sb.paths.demos, 'a.lmp')), Buffer.from([1, 2]));
    assert.deepEqual(readFileSync(join(sb.paths.runs, 'strg', 'wads', 'X.wad')), Buffer.from('x'));
  } finally {
    sb.cleanup();
  }
});

test('sandbox points getConfig at the temp tree', async () => {
  const { makeSandbox } = await loadSandbox();
  const { getConfig } = await loadConfig();
  const sb = makeSandbox();
  try {
    const cfg = getConfig();
    assert.equal(normalize(cfg.dataDir), normalize(sb.paths.data));
    assert.equal(normalize(cfg.wadDir), normalize(sb.paths.wads));
    assert.equal(normalize(cfg.demoDir), normalize(sb.paths.demos));
    for (const k of ['dsdaExe', 'traceExe']) {
      assert.ok(inside(sb.root, cfg[k]), `${k} should be inside the sandbox: ${cfg[k]}`);
      assert.equal(existsSync(cfg[k]), false, `${k} must not exist: ${cfg[k]}`);
    }
  } finally {
    sb.cleanup();
  }
});

test('cleanup removes the tree and restores the environment', async () => {
  const { makeSandbox } = await loadSandbox();
  const snap = snapshotEnv();
  try {
    process.env.DRA_WAD_DIR = 'keep-me';
    delete process.env.DRA_DATA_DIR;
    const sb = makeSandbox();
    assert.ok(existsSync(sb.root));
    assert.equal(normalize(process.env.DRA_WAD_DIR), normalize(sb.paths.wads));
    sb.cleanup();
    assert.equal(existsSync(sb.root), false, 'root is removed');
    assert.equal(process.env.DRA_WAD_DIR, 'keep-me');
    assert.equal('DRA_DATA_DIR' in process.env, false, 'DRA_DATA_DIR is unset again');
    assert.doesNotThrow(() => sb.cleanup(), 'second cleanup does not throw');
    assert.equal(process.env.DRA_WAD_DIR, 'keep-me');
  } finally {
    restoreEnv(snap);
  }
});

test('sandbox never touches the real data folder', async () => {
  const { makeSandbox } = await loadSandbox();
  const { getConfig } = await loadConfig();
  const realData = join(repo, 'data');
  const existedBefore = existsSync(realData);
  const listBefore = existedBefore ? readdirSync(realData).sort() : null;

  const sb = makeSandbox();
  let activeDataDir;
  try {
    assert.equal(inside(repo, sb.root), false, `root must not be inside the repo: ${sb.root}`);
    activeDataDir = getConfig().dataDir;
    writeFileSync(join(sb.paths.data, 'probe.txt'), 'probe');
  } finally {
    sb.cleanup();
  }
  assert.notEqual(normalize(activeDataDir), normalize(realData));
  assert.equal(existsSync(realData), existedBefore);
  if (existedBefore) assert.deepEqual(readdirSync(realData).sort(), listBefore);
});

test('withSandbox cleans up after the test', async (t) => {
  const { withSandbox } = await loadSandbox();
  const before = snapshotEnv();
  let root;
  await t.test('inner', (t2) => {
    const sb = withSandbox(t2);
    root = sb.root;
    assert.ok(existsSync(root));
  });
  assert.ok(root, 'inner test ran');
  assert.equal(existsSync(root), false, 'root removed after the inner test');
  assert.deepEqual(snapshotEnv(), before, 'DRA_* vars are restored');
});

test('sandbox env reaches child processes', async () => {
  const { makeSandbox } = await loadSandbox();
  const sb = makeSandbox();
  try {
    const code = `import { getConfig } from ${JSON.stringify(pathToFileURL(configFile).href)};
process.stdout.write(JSON.stringify(getConfig()));`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
      env: { ...process.env, ...sb.env },
      encoding: 'utf8',
    });
    assert.equal(r.status, 0, `child failed: ${r.stderr}`);
    const cfg = JSON.parse(r.stdout);
    assert.equal(normalize(cfg.dataDir), normalize(sb.paths.data));
    assert.equal(normalize(cfg.wadDir), normalize(sb.paths.wads));
    assert.equal(normalize(cfg.demoDir), normalize(sb.paths.demos));
  } finally {
    sb.cleanup();
  }
});
