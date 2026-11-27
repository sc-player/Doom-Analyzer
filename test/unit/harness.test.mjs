import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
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

test('npm test runs only the unit tier', () => {
  const s = readPackage().scripts?.test ?? '';
  assert.ok(s.startsWith('node --test'), `scripts.test should start with "node --test": ${s}`);
  assert.deepEqual(globsOf(s), [UNIT]);
});

test('npm run test:integration runs only the integration tier', () => {
  const s = readPackage().scripts?.['test:integration'] ?? '';
  assert.ok(s.startsWith('node --test'), `scripts["test:integration"] should start with "node --test": ${s}`);
  assert.deepEqual(globsOf(s), [INTEGRATION]);
});

test('npm run test:all runs the unit and integration tiers together', () => {
  const s = readPackage().scripts?.['test:all'] ?? '';
  assert.ok(s.startsWith('node --test'), `scripts["test:all"] should start with "node --test": ${s}`);
  assert.deepEqual(globsOf(s), [UNIT, INTEGRATION]);
});

test('npm run test:slow runs only the slow tier', () => {
  const s = readPackage().scripts?.['test:slow'] ?? '';
  assert.ok(s.startsWith('node --test'), `scripts["test:slow"] should start with "node --test": ${s}`);
  assert.deepEqual(globsOf(s), ['test/slow/**/*.test.mjs']);
});

test('npm run coverage reports unit-tier coverage of scripts/ without a threshold', () => {
  const s = readPackage().scripts?.coverage ?? '';
  assert.ok(s.startsWith('node --test'), `scripts.coverage should start with "node --test": ${s}`);
  assert.ok(s.includes('--experimental-test-coverage'), `scripts.coverage lacks --experimental-test-coverage: ${s}`);
  assert.ok(s.includes('--test-coverage-include="scripts/**"'),
    `scripts.coverage lacks --test-coverage-include="scripts/**": ${s}`);
  assert.deepEqual(globsOf(s), ['scripts/**', UNIT]);
  assert.doesNotMatch(s, /--test-coverage-(lines|branches|functions)/, `scripts.coverage must be report-only: ${s}`);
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
