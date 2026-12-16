// Map data (BL11, BL12): build and update data/<map folder>/ (index, runs, attempts and category views) from demos.
//   node scripts/category.mjs add <demo...> [--jobs N] [--retrace]     process these demos (a new demo is a list of one)
//   node scripts/category.mjs update <path> [--jobs N] [--retrace]     process a map folder, e.g. update strg/strg04
// --retrace (BL1): replay demos that are already indexed too (after a trace build change), refreshing their data.
// A map is a folder under the demo dir: update reads the map's own .lmp files and each player folder's direct .lmp
// files under others/ (one level; BL19 AC9), and refreshes its views (e.g. after editing intent.csv).
// update <map>/others/<player> reads that player's demos only (the map's views are refreshed).
// A .lmp directly in others/, or a player folder whose name is not [a-z0-9-]+, is an error: one report line, no row.
// One report line per demo on stdout; exit 1 when any demo failed or was refused (retried on the next run).
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpus } from 'node:os';
import { parseArgs } from 'node:util';

import { getConfig } from './lib/config.mjs';
import { folderKey, mapDemoFiles, reportLine, splitOwner } from './lib/category.mjs';
import { parseCsv } from './lib/demo.mjs';
import { UNNAMED_UNITS_HEADING, NUMBERED_ROUTES_HEADING } from './lib/routecatalogue.mjs';
import { processDemos } from './lib/category-run.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const USAGE = 'usage: node scripts/category.mjs add <demo...> [--jobs N] [--retrace]\n' +
  '       node scripts/category.mjs update <path> [--jobs N] [--retrace]   (a map folder under the demo dir, e.g. strg/strg04)\n' +
  '       --retrace: replay demos that are already indexed too';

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
// The entries of a folder for mapDemoFiles ({ name, file }); [] for a missing folder
const entriesOf = dir => (isDir(dir) ? readdirSync(dir).map(name => ({ name, file: statSync(join(dir, name)).isFile() })) : []);

async function main() {
  let parsed;
  try {
    parsed = parseArgs({ allowPositionals: true, options: { jobs: { type: 'string' }, retrace: { type: 'boolean' } } });
  } catch (e) { usage(e.message); }
  const [command, ...args] = parsed.positionals;
  let jobs = Math.max(1, cpus().length - 1);
  if (parsed.values.jobs !== undefined) {
    jobs = Number(parsed.values.jobs);
    if (!Number.isInteger(jobs) || jobs < 1) usage(`--jobs must be a positive integer (got ${parsed.values.jobs})`);
  }

  let paths, maps = [], refused = [], onlyOwner;
  if (command === 'add') {
    if (!args.length) usage('add: no demo files given');
    paths = args.map(p => resolve(p));
  } else if (command === 'update') {
    if (args.length !== 1) usage('update: give exactly one map folder path, e.g. strg/strg04');
    const arg = args[0];
    const { demoDir } = getConfig();
    const fail = msg => { console.error(msg); process.exit(1); };
    if (isAbsolute(arg) || /^[a-z]:/i.test(arg)) fail(`update takes a path relative to the demo folder, not ${arg}`);
    const parts = arg.split(/[\\/]+/).filter(Boolean);
    if (!parts.length || parts.includes('..')) fail(`${arg} is not a folder under ${demoDir}`);
    // a player folder (<map>/others/<player>) reads that player only; the map is the folder before 'others'
    const at = parts.findLastIndex(p => p.toLowerCase() === 'others');
    if (at >= 0 && (at === 0 || parts.length !== at + 2)) fail(`${arg} is not a map folder or a player folder (<map>/others/<player>)`);
    if (at >= 0 && !/^[a-z0-9-]+$/.test(parts[at + 1].toLowerCase())) fail(`owner folder ${parts[at + 1]} is not [a-z0-9-]+`);
    const mapParts = at >= 0 ? parts.slice(0, at) : parts;
    const rel = at >= 0 ? parts.slice(at).join('/') : '';
    if (at >= 0) onlyOwner = parts[at + 1].toLowerCase();
    const dir = join(demoDir, ...parts);
    if (!existsSync(dir)) {
      fail(parts.length === 1
        ? `no demo folder ${arg} under ${demoDir} (update takes a path such as strg/strg04)`
        : `no demo folder ${arg} under ${demoDir}`);
    }
    if (!isDir(dir)) fail(`${arg} is not a folder`);
    const mapDir = join(demoDir, ...mapParts);
    const found = mapDemoFiles(r => entriesOf(r ? join(mapDir, ...r.split('/')) : mapDir), rel);
    paths = [];
    for (const f of found) {
      const full = [...mapParts, ...f.split('/')];
      const split = splitOwner(full.join('/'));
      if (split.error) refused.push({ file: full.at(-1), owner: '', status: 'error', failed: true, message: split.error });
      else paths.push(join(demoDir, ...full));
    }
    maps = [folderKey(mapParts.join('/'))];
  } else {
    usage(command ? `unknown subcommand: ${command}` : '');
  }

  let result;
  try { result = await processDemos(paths, { jobs, traceBuild: traceBuild(), maps, retrace: !!parsed.values.retrace }); } catch (e) {
    // BR5: a locked output file stops the run before anything is written: one line, no stack trace
    if (e.code !== 'LOCKED') throw e;
    console.error(`error: ${e.message}`);
    process.exit(1);
  }
  const outcomes = [...result.outcomes, ...refused];
  for (const o of outcomes) console.log(reportLine(o));
  // warnings (an invalid category.json, intent.csv lines) never change the exit code
  for (const w of result.warnings ?? []) console.error(`warning: ${w}`);
  buildRoutes(result.maps ?? []);
  buildFightData(result.maps ?? [], onlyOwner);
  process.exit(result.failed || refused.length ? 1 : 0);
}

// Routes catalogue (BL23 AC6): `query.mjs <map> routes build` once per map written, over every owner (no --cat, no --owner),
// before the fight data reads fights.json. Its report is printed as is; a failure is a warning and the exit code stays.
function buildRoutes(maps) {
  const QUERY = join(dirname(fileURLToPath(import.meta.url)), 'query.mjs');
  for (const key of maps) {
    const r = spawnSync(process.execPath, [QUERY, key, 'routes', 'build'], { encoding: 'utf8' });
    // the report lines only: the 'units without a name' section (BL28 AC3) is for `routes build` / `routes list` run by hand
    if (r.status === 0) { const report = r.stdout.split(new RegExp(`\\r?\\n(?=${UNNAMED_UNITS_HEADING}|${NUMBERED_ROUTES_HEADING})`))[0].trim(); if (report) console.log(report); }
    else console.error(`warning: routes for ${key} not built: ${(r.stderr || '').trim()}`);
  }
}

// Fight data (user, 2026-12-06): rebuilt after processing for every map written that has a fights.json, once per category
// its routes are declared for (a route's cat, default none = UV Speed). A failure is a warning: the demos are processed either way.
// Per owner (BL19 AC10): the user's (when the map has an error-free user row) and each player's with an error-free row
// and a view folder for the category; onlyOwner (update <map>/others/<player>) builds that player's only.
function buildFightData(maps, onlyOwner) {
  const QUERY = join(dirname(fileURLToPath(import.meta.url)), 'query.mjs');
  for (const key of maps) {
    const fj = join(getConfig().runsDir, ...key.split('/'), 'fights.json');
    if (!existsSync(fj)) continue;
    let doc;
    try { doc = JSON.parse(readFileSync(fj, 'utf8')); } catch (e) { console.error(`warning: ${fj}: not valid JSON (${e.message}); fight data not built`); continue; }
    const mapDir = join(getConfig().runsDir, ...key.split('/'));
    const owners = onlyOwner !== undefined ? [onlyOwner] : ownersWithRows(mapDir);
    for (const cat of [...new Set((doc.routes ?? []).map(r => r.cat ?? ''))]) {
      for (const owner of owners) {
        if (owner && !isDir(join(mapDir, owner + cat))) continue;
        const r = spawnSync(process.execPath, [QUERY, key, 'stats', 'fights', '--build', '--cat', cat, ...(owner ? ['--owner', owner] : [])], { encoding: 'utf8' });
        if (r.status === 0) console.log(`fight data: ${r.stdout.trim()}`);
        else console.error(`warning: fight data for ${key} (${cat}${owner ? `, ${owner}` : ''}) not built: ${(r.stderr || '').trim()}`);
      }
    }
  }
}

// The owners of a map with an error-free row: the user ('') when it has one, then each player by name. A map with no
// user row (only players' demos) gets no user fight data.
function ownersWithRows(mapDir) {
  const fi = join(mapDir, 'index.csv');
  const rows = existsSync(fi) ? parseCsv(readFileSync(fi, 'utf8')) : [];
  const ok = rows.filter(r => r.error === '');
  const players = [...new Set(ok.map(r => r.owner ?? '').filter(o => o !== ''))].sort();
  return [...(ok.some(r => !r.owner) ? [''] : []), ...players];
}

main().catch(e => { console.error(e.stack || String(e)); process.exit(1); });
