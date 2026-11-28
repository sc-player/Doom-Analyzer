// Category data (B-15): build and update data/<wad>/<wad><map#>/<category>/ from demo files.
//   node scripts/category.mjs add <demo...> [--jobs N]      process these demos (a new demo is a list of one)
//   node scripts/category.mjs update <category> [--jobs N]  process the category's demos not yet indexed
// One report line per demo on stdout; exit 1 when any demo failed (retried on the next run).
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { cpus } from 'node:os';
import { parseArgs } from 'node:util';

import { getConfig } from './lib/config.mjs';
import { CATEGORY_KEYS, defaultCategory, categoryDemos, reportLine } from './lib/category.mjs';
import { processDemos } from './lib/category-run.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const USAGE = 'usage: node scripts/category.mjs add <demo...> [--jobs N]\n' +
  '       node scripts/category.mjs update <category> [--jobs N]';

function usage(msg) {
  if (msg) console.error(msg);
  console.error(USAGE);
  process.exit(1);
}

// 'run-trace <7-char sha>' of the dsda-doom submodule HEAD (DRA_TRACE_BUILD overrides, e.g. in tests)
function traceBuild() {
  if (process.env.DRA_TRACE_BUILD) return process.env.DRA_TRACE_BUILD;
  try {
    const sha = execFileSync('git', ['-C', join(repo, 'dsda-doom'), 'rev-parse', '--short=7', 'HEAD'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return `run-trace ${sha}`;
  } catch {
    console.error('warning: could not read the dsda-doom submodule commit; traceBuild = run-trace unknown');
    return 'run-trace unknown';
  }
}

const isDir = p => existsSync(p) && statSync(p).isDirectory();
const lmpFiles = dir => (isDir(dir) ? readdirSync(dir).filter(f => statSync(join(dir, f)).isFile()) : []);

// An existing <dataDir>/*/*/<name>/category.json, used as written; otherwise the default, written once.
function loadCategory(name) {
  const { dataDir, demoDir } = getConfig();
  if (isDir(dataDir)) {
    for (const wad of readdirSync(dataDir)) {
      if (!isDir(join(dataDir, wad))) continue;
      for (const map of readdirSync(join(dataDir, wad))) {
        const file = join(dataDir, wad, map, name, 'category.json');
        if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
      }
    }
  }
  const cat = defaultCategory(name, { folderExists: rel => isDir(join(demoDir, rel)) });
  if (cat.error) { console.error(cat.error); process.exit(1); }
  const dir = join(dataDir, cat.wad, cat.mapFolder, cat.name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'category.json'), JSON.stringify(Object.fromEntries(CATEGORY_KEYS.map(k => [k, cat[k]])), null, 2) + '\n');
  return cat;
}

async function main() {
  let parsed;
  try {
    parsed = parseArgs({ allowPositionals: true, options: { jobs: { type: 'string' } } });
  } catch (e) { usage(e.message); }
  const [command, ...args] = parsed.positionals;
  let jobs = Math.max(1, cpus().length - 1);
  if (parsed.values.jobs !== undefined) {
    jobs = Number(parsed.values.jobs);
    if (!Number.isInteger(jobs) || jobs < 1) usage(`--jobs must be a positive integer (got ${parsed.values.jobs})`);
  }

  let paths;
  if (command === 'add') {
    if (!args.length) usage('add: no demo files given');
    paths = args.map(p => resolve(p));
  } else if (command === 'update') {
    if (args.length !== 1) usage('update: give exactly one category name');
    const cat = loadCategory(args[0]);
    const src = join(getConfig().demoDir, cat.source);
    if (!isDir(src)) { console.error(`no demo folder ${src} (category.json source '${cat.source}')`); process.exit(1); }
    const rel = categoryDemos(cat, { source: lmpFiles(src), success: lmpFiles(join(src, 'Success', cat.name)) });
    paths = rel.map(r => join(getConfig().demoDir, r));
  } else {
    usage(command ? `unknown subcommand: ${command}` : '');
  }

  const result = await processDemos(paths, { jobs, traceBuild: traceBuild() });
  for (const o of result.outcomes) console.log(reportLine(o));
  process.exit(result.failed ? 1 : 0);
}

main().catch(e => { console.error(e.stack || String(e)); process.exit(1); });
