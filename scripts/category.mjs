// Map data (BL11): build and update data/<wad>/<wad><map#>/ (index, runs, attempts and category views) from demos.
//   node scripts/category.mjs add <demo...> [--jobs N]              process these demos (a new demo is a list of one)
//   node scripts/category.mjs update <map|category> [--jobs N]      process the map's demos not yet indexed
// update lists every category's demos of the map folder and its Success/<map><code>/ folders.
// One report line per demo on stdout; exit 1 when any demo failed (retried on the next run).
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { cpus } from 'node:os';
import { parseArgs } from 'node:util';

import { getConfig } from './lib/config.mjs';
import { resolveMap, mapDemos, reportLine } from './lib/category.mjs';
import { processDemos } from './lib/category-run.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const USAGE = 'usage: node scripts/category.mjs add <demo...> [--jobs N]\n' +
  '       node scripts/category.mjs update <map|category> [--jobs N]';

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
const files = dir => (isDir(dir) ? readdirSync(dir).filter(f => statSync(join(dir, f)).isFile()) : []);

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
    if (args.length !== 1) usage('update: give exactly one map or category name');
    const { demoDir } = getConfig();
    const map = resolveMap(args[0], { folderExists: rel => isDir(join(demoDir, rel)) });
    if (map.error) { console.error(map.error); process.exit(1); }
    const src = join(demoDir, ...map.dir.split('/'));
    const succ = join(src, 'Success');
    const success = Object.fromEntries((isDir(succ) ? readdirSync(succ) : [])
      .filter(d => isDir(join(succ, d))).map(d => [d, files(join(succ, d))]));
    paths = mapDemos(map, { source: files(src), success }).map(r => join(demoDir, r));
  } else {
    usage(command ? `unknown subcommand: ${command}` : '');
  }

  const result = await processDemos(paths, { jobs, traceBuild: traceBuild() });
  for (const o of result.outcomes) console.log(reportLine(o));
  // warnings (an invalid category.json, intent.csv lines) never change the exit code
  for (const w of result.warnings ?? []) console.error(`warning: ${w}`);
  process.exit(result.failed ? 1 : 0);
}

main().catch(e => { console.error(e.stack || String(e)); process.exit(1); });
