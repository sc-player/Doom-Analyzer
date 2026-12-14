// BL22 AC16: the docs name the grouped commands (query.mjs <map> <group> <command>), never the old flat ones.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const FLAT = ['brief', 'runs', 'attempts', 'deaths', 'sections', 'bursts', 'weapons', 'herding', 'groups', 'fights', 'regions',
  'milestones', 'compare', 'pickups', 'sectors', 'route', 'ammo', 'outline'];
// `query.mjs <map ...> <flat name>`: a map argument (<map>, <map path>, &lt;map&gt;, strg/strg04) straight followed by a flat name
const OLD = new RegExp(String.raw`query\.mjs\s+(?:<[^>\n]*>|&lt;[^\n]*?&gt;|[^\s<>&\`]+)\s+(${FLAT.join('|')})(?![\w-])`, 'g');

const docs = () => {
  const files = ['CLAUDE.md', 'workflow.md', join('scripts', 'CLAUDE.md'), join('sim', 'CLAUDE.md')];
  for (const f of readdirSync(join(ROOT, 'docs'))) if (f.endsWith('.html')) files.push(join('docs', f));
  return files.filter(f => existsSync(join(ROOT, f)));
};

describe('docs name the grouped query commands (BL22 AC16)', () => {
  test('no doc names a flat query command after a map argument', () => {
    const found = [];
    for (const f of docs()) {
      const lines = readFileSync(join(ROOT, f), 'utf8').split(/\r?\n/);
      lines.forEach((line, i) => { for (const m of line.matchAll(OLD)) found.push(`${f}:${i + 1}: ${m[0]}`); });
    }
    assert.deepEqual(found, [], 'old flat syntax in the docs:\n' + found.join('\n'));
  });

  test('the old syntax pattern catches a flat command and lets a grouped one pass', () => {
    assert.ok(new RegExp(OLD.source).test('node scripts/query.mjs <map> brief --cat m'));
    assert.ok(new RegExp(OLD.source).test('node scripts/query.mjs &lt;map&gt; brief --cat &lt;code&gt;'));
    assert.ok(!new RegExp(OLD.source).test('node scripts/query.mjs <map> stats brief --cat m'));
    assert.ok(!new RegExp(OLD.source).test('query.mjs strg/strg04 run compare pb 189'));
  });

  test('scripts/CLAUDE.md lists the four groups and workflow.md uses them', () => {
    const doc = readFileSync(join(ROOT, 'scripts', 'CLAUDE.md'), 'utf8');
    for (const g of ['map', 'routes', 'stats', 'run']) assert.match(doc, new RegExp('\\| `' + g + '` \\|'), g);
    const wf = readFileSync(join(ROOT, 'workflow.md'), 'utf8');
    assert.match(wf, /query\.mjs <map> routes build/);
    assert.match(wf, /stats fights --build/);
  });
});
