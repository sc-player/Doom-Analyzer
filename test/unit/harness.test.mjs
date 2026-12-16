import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const pkgPath = fileURLToPath(new URL('../../package.json', import.meta.url));

function readPackage() {
  return JSON.parse(readFileSync(pkgPath, 'utf8'));
}

function globsOf(script) {
  return [...script.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

const UNIT = 'test/unit/**/*.test.mjs';
const INTEGRATION = 'test/integration/**/*.test.mjs';
// the weapon simulator (sim/) has its own unit tests, run with the unit tier
const SIM = 'sim/test/**/*.test.mjs';

test('package.json exists at the repo root and is valid JSON', () => {
  assert.ok(existsSync(pkgPath), 'package.json missing at repo root');
  const pkg = readPackage();
  assert.equal(typeof pkg, 'object');
  assert.notEqual(pkg, null);
  assert.ok(!Array.isArray(pkg), 'package.json must be a JSON object');
});

test('package.json declares an ES module package for Node 24 or newer', () => {
  const pkg = readPackage();
  assert.equal(pkg.type, 'module');
  assert.match(pkg.engines?.node ?? '', /^>=\s*24(\.0){0,2}$/);
});

test('npm test runs the unit tier and the simulator tests', () => {
  const s = readPackage().scripts?.test ?? '';
  assert.ok(s.startsWith('node --test'), `scripts.test should start with "node --test": ${s}`);
  assert.deepEqual(globsOf(s), [UNIT, SIM]);
});

test('npm run test:integration runs only the integration tier', () => {
  const s = readPackage().scripts?.['test:integration'] ?? '';
  assert.ok(s.startsWith('node --test'), `scripts["test:integration"] should start with "node --test": ${s}`);
  assert.deepEqual(globsOf(s), [INTEGRATION]);
});

test('npm run test:all runs the unit and integration tiers together', () => {
  const s = readPackage().scripts?.['test:all'] ?? '';
  assert.ok(s.startsWith('node --test'), `scripts["test:all"] should start with "node --test": ${s}`);
  assert.deepEqual(globsOf(s), [UNIT, SIM, INTEGRATION]);
});

test('npm run test:slow runs only the slow tier', () => {
  const s = readPackage().scripts?.['test:slow'] ?? '';
  assert.ok(s.startsWith('node --test'), `scripts["test:slow"] should start with "node --test": ${s}`);
  assert.deepEqual(globsOf(s), ['test/slow/**/*.test.mjs']);
});

test('npm run coverage fails below 100% of lines, 91% of branches and 97% of functions in scripts/ and sim/ (BR3; the branch and function floors sit at the level reached)', () => {
  const s = readPackage().scripts?.coverage ?? '';
  assert.ok(s.startsWith('node --test'), `scripts.coverage should start with "node --test": ${s}`);
  assert.ok(s.includes('--experimental-test-coverage'), `scripts.coverage lacks --experimental-test-coverage: ${s}`);
  assert.ok(s.includes('--test-coverage-include="scripts/**"'),
    `scripts.coverage lacks --test-coverage-include="scripts/**": ${s}`);
  assert.deepEqual(globsOf(s), ['scripts/**', 'sim/**', UNIT, SIM]);
  assert.ok(s.includes('--test-coverage-lines=100'), `scripts.coverage lacks --test-coverage-lines=100: ${s}`);
  assert.ok(s.includes('--test-coverage-branches=91'), `scripts.coverage lacks --test-coverage-branches=91: ${s}`);
  assert.ok(s.includes('--test-coverage-functions=97'), `scripts.coverage lacks --test-coverage-functions=97: ${s}`);
});

test('test globs are double-quoted so they work under cmd.exe', () => {
  const scripts = readPackage().scripts ?? {};
  for (const name of ['test', 'test:integration', 'test:all', 'test:slow', 'coverage']) {
    const s = scripts[name];
    assert.equal(typeof s, 'string', `scripts["${name}"] missing`);
    assert.ok(!s.includes("'"), `scripts["${name}"] must not use single quotes: ${s}`);
    assert.ok(
      !s.replace(/"[^"]*"/g, '').includes('*'),
      `scripts["${name}"] has an unquoted glob: ${s}`,
    );
  }
});

// Test infrastructure: the fake dsda-doom used by category-run.test.mjs (byDemo, argsDir, delayMs).
test('fake dsda-doom picks a per-demo scenario from -fastdemo and logs every launch', (t) => {
  const FAKE = fileURLToPath(new URL('../helpers/fake-dsda.mjs', import.meta.url));
  const root = mkdtempSync(join(tmpdir(), 'dra-fake-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const argsDir = join(root, 'args');
  const scenario = join(root, 'scenario.json');
  writeFileSync(scenario, JSON.stringify({
    argsDir, files: { 'levelstat.txt': 'top' },
    byDemo: { 'b.lmp': { files: { 'trace.csv': 'b' }, exitCode: 4 } },
  }));
  const env = { ...process.env, DRA_FAKE_DSDA_SCENARIO: scenario };
  const cwdA = join(root, 'a'), cwdB = join(root, 'b');
  mkdirSync(cwdA); mkdirSync(cwdB);

  const a = spawnSync(process.execPath, [FAKE, '-fastdemo', join('x', 'a.lmp'), '-nodraw'], { cwd: cwdA, env });
  assert.equal(a.status, 0, String(a.stderr));
  assert.equal(readFileSync(join(cwdA, 'levelstat.txt'), 'utf8'), 'top');
  assert.equal(existsSync(join(cwdA, 'trace.csv')), false);

  const b = spawnSync(process.execPath, [FAKE, '-fastdemo', join('x', 'b.lmp'), '-nodraw'], { cwd: cwdB, env });
  assert.equal(b.status, 4, String(b.stderr));
  assert.equal(readFileSync(join(cwdB, 'trace.csv'), 'utf8'), 'b');
  assert.equal(existsSync(join(cwdB, 'levelstat.txt')), false, 'the entry files replace the top-level files');

  const logs = readdirSync(argsDir).map((f) => JSON.parse(readFileSync(join(argsDir, f), 'utf8')));
  assert.equal(logs.length, 2);
  assert.deepEqual(logs.map((l) => l.demo).sort(), ['a.lmp', 'b.lmp']);
  for (const l of logs) {
    assert.ok(Array.isArray(l.args) && l.args.includes('-fastdemo'), 'args logged');
    assert.equal(typeof l.cwd, 'string');
  }

  writeFileSync(scenario, JSON.stringify({ delayMs: 200 }));
  const start = Date.now();
  const d = spawnSync(process.execPath, [FAKE, '-fastdemo', 'c.lmp'], { cwd: cwdA, env });
  assert.equal(d.status, 0, String(d.stderr));
  assert.ok(Date.now() - start >= 150, 'delayMs delays the exit');
});
