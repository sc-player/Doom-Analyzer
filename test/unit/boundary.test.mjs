// The simulator boundary (user, 2026-12-06): sim/ sets up each WAD's base data (data/game/<wad>/, read as data) and
// answers case-by-case engine questions through one public entry point, sim/lib/engine-api.mjs (pure functions: game
// data and the case in, numbers out). scripts/ may import that file and nothing else from sim/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const files = dir => readdirSync(dir).flatMap(n => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? files(p) : p.endsWith('.mjs') ? [p] : [];
});

test('scripts/ imports from sim/ only through sim/lib/engine-api.mjs', () => {
  const bad = [];
  for (const f of files(join(ROOT, 'scripts'))) {
    const text = readFileSync(f, 'utf8');
    for (const m of text.matchAll(/(?:import|from)\s*\(?\s*['"]([^'"]*\/sim\/[^'"]*)['"]/g)) {
      if (!m[1].endsWith('/sim/lib/engine-api.mjs')) bad.push(`${relative(ROOT, f)}: ${m[1]}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('the engine API is pure: no file system, no process, no imports outside sim/lib', () => {
  const text = readFileSync(join(ROOT, 'sim', 'lib', 'engine-api.mjs'), 'utf8').replace(/\/\/.*$/gm, '');   // code only
  assert.doesNotMatch(text, /node:fs|node:child_process|process\./);
  for (const m of text.matchAll(/from\s+['"]([^'"]+)['"]/g)) assert.match(m[1], /^\.\/[\w-]+\.mjs$/, m[1]);
});
