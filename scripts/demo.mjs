#!/usr/bin/env node
// Per-demo pipeline steps 1-3.
//
//   node scripts/demo.mjs triage   <folder> [--filter 'strg04m-*.lmp'] [--csv out.csv]
//   node scripts/demo.mjs playback <demo.lmp|folder>... [--filter ...] [--min-tics N] [--jobs 8] [--csv out.csv]
//   node scripts/demo.mjs trace    <demo.lmp> --out <trace.csv> [--detail <trace-detail.csv>]
//   node scripts/demo.mjs register <wad file>
//
// register: add a WAD to data/wads.json from its file alone (the WAD ingest's first step): an entry named after the file
//           (lower case, no extension), or the cosmetic list for a WAD without maps or gameplay lumps.
// triage:   static header/tic-count parse (no playback). Tics include intermission, so they are
//           an upper bound on level time.
// playback: headless replay with the user's dsda-doom build → finished?, real level time, K/I/S,
//           category. --min-tics skips demos too short to finish (triage first).
// trace:    replay with the trace build (dsda-doom submodule) and write the event log CSV; --detail also writes the
//           detail trace (a row per tic with movement and inputs) from the same replay.
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync, mkdirSync } from 'node:fs';
import { join, resolve, basename, dirname } from 'node:path';
import { cpus } from 'node:os';
import { parseArgs } from 'node:util';

import { parseDemo, parseCmdline, demoNumber, demoCategory, toCsv } from './lib/demo.mjs';
import { playDemo, mapPool, resolveWad } from './lib/dsda.mjs';
import { readWad } from './lib/wad/wad.mjs';
import { readRegistryFile, identifyWad, isGameplayWad, registerWad, formatRegistry } from './lib/wads-registry.mjs';
import { getConfig } from './lib/config.mjs';

const [command, ...rest] = process.argv.slice(2);
let opt, positionals;
try {
  ({ values: opt, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      filter: { type: 'string', default: '*.lmp' },
      csv: { type: 'string' },
      'min-tics': { type: 'string' },
      jobs: { type: 'string', default: String(Math.max(1, cpus().length - 1)) },
      out: { type: 'string' },
      quiet: { type: 'boolean', default: false },
      detail: { type: 'string' },
    },
  }));
} catch (e) {
  console.error(e.message.split('\n')[0]); // usage error (unknown option, missing value): one line, no stack
  process.exit(2);
}

function globToRegex(glob) {
  return new RegExp('^' + glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i');
}

// Expands folders (with --filter) and files into a sorted list of demo paths.
function demoPaths(inputs) {
  const re = globToRegex(opt.filter);
  const out = [];
  for (const input of inputs) {
    const p = resolve(input);
    if (statSync(p).isDirectory()) {
      for (const f of readdirSync(p)) if (re.test(f) && statSync(join(p, f)).isFile()) out.push(join(p, f));
    } else out.push(p);
  }
  return out.sort();
}

// ctx = { registry, inspect } adds registry WAD identity (triage); without it (playback --min-tics) no WAD is read.
function triageOne(path, ctx) {
  const st = statSync(path);
  const d = parseDemo(readFileSync(path));
  let ident = {};
  if (ctx) {
    const iwad = parseCmdline(d.cmdline).iwad;
    const w = identifyWad({ iwad, pwads: d.pwads }, ctx.registry, { inspect: ctx.inspect });
    // the complevel check (flagComplevels) groups only demos of the entry they belong to: a known set, or an unknown set
    // whose fallback name is a file of that entry (strg.wad + an extra PWAD); not a PWAD that merely shares an id's name
    const owned = w.known || ctx.registry.owner.get(w.id) === w.id;
    ident = { wad: w.id, wadFlag: wadFlag(w), complevelMismatch: false, owned, lumpComplevel: lumpComplevel(d.pwads, iwad, ctx.inspect) };
  }
  return {
    file: basename(path), number: demoNumber(basename(path)), bytes: st.size,
    recorded: st.mtime.toISOString(), ...d, ...ident,
    category: demoCategory(basename(path)) ?? '?', path, // '?' = unknown, '' = UV-Speed
  };
}

// inspect for identifyWad: the footer name's leaf, looked up in dirs; null if absent or unreadable.
// Only the leaf is passed, so an absolute footer path is never read directly.
function wadInspector(dirs) {
  const cache = new Map();
  return f => {
    const leaf = f.split(/[\\/]/).pop();
    const key = leaf.toLowerCase();
    if (!cache.has(key)) {
      let w = null;
      try { w = readWad(resolveWad(leaf, dirs)); } catch { /* not found or not a WAD */ }
      cache.set(key, w);
    }
    return cache.get(key);
  };
}

// The complevel a WAD asks for in its COMPLVL lump, as dsda-doom reads it (dsda/settings.c): vanilla = 2 for Doom II,
// 4 for TNT and Plutonia, 3 for Doom; boom 9, mbf 11, mbf21 21. The last PWAD with the lump wins; null without one.
function lumpComplevel(pwads, iwad, inspect) {
  let level = null;
  for (const f of pwads ?? []) {
    const w = inspect(f);
    const lump = w?.find('COMPLVL');
    if (!lump) continue;
    const v = w.text(lump).trim().toLowerCase();
    const iw = String(iwad ?? '').split(/[\\/]/).pop().toLowerCase().replace(/\.wad$/, '');
    level = v === 'vanilla' ? (iw === 'tnt' || iw === 'plutonia' ? 4 : iw.startsWith('doom2') || iw === 'freedoom2' ? 2 : 3)
      : { boom: 9, mbf: 11, mbf21: 21 }[v] ?? level;
  }
  return level;
}

// The complevel check (user, 2026-12-06: complevel per demo; the registry holds none): per WAD, the expected complevel is
// its COMPLVL lump's, else the one most of its demos were recorded at (none on a tie, or with a single demo). A demo
// recorded at another complevel gets a note in wadFlag and counts as a mismatch.
function flagComplevels(rows) {
  const groups = new Map();
  for (const r of rows) if (r.owned && r.complevel !== null) (groups.get(r.wad) ?? groups.set(r.wad, []).get(r.wad)).push(r);
  for (const [id, list] of groups) {
    let expected = list.find(r => r.lumpComplevel != null)?.lumpComplevel ?? null, by = `${id} COMPLVL`;
    if (expected === null && list.length > 1) {
      const n = new Map();
      for (const r of list) n.set(r.complevel, (n.get(r.complevel) ?? 0) + 1);
      const top = [...n].sort((a, b) => b[1] - a[1]);
      if (top.length === 1 || top[0][1] > top[1][1]) { expected = top[0][0]; by = `most ${id} demos`; }
    }
    if (expected === null) continue;
    for (const r of list) {
      if (r.complevel === expected) continue;
      r.wadFlag = [r.wadFlag, `complevel ${r.complevel} (${by}: ${expected})`].filter(Boolean).join('; ');
      r.complevelMismatch = true;
    }
  }
  return rows;
}

// '' for a registered set; otherwise 'unknown', naming PWADs that could not be found or read.
const wadFlag = w => (w.known && !w.unknownFiles.length) ? ''
  : 'unknown' + (w.unknownFiles.length ? `; not inspected: ${w.unknownFiles.join(' ')}` : '');

function writeCsv(rows, columns) {
  if (!opt.csv) return; // always written (header only when 0 rows), so an old file is replaced
  mkdirSync(dirname(resolve(opt.csv)), { recursive: true });
  writeFileSync(opt.csv, toCsv(rows, columns));
  console.error(`wrote ${rows.length} rows to ${opt.csv}`);
}

// WAD search path: every data/runs/<wad>/wads folder, then the configured wads folder.
function wadDirs() {
  const { runsDir, wadDir } = getConfig();
  const dirs = [];
  if (existsSync(runsDir)) {
    for (const w of readdirSync(runsDir)) {
      const d = join(runsDir, w, 'wads');
      if (existsSync(d)) dirs.push(d);
    }
  }
  return [...dirs, wadDir];
}

const TRIAGE_COLS = ['file', 'number', 'bytes', 'recorded', 'format', 'version', 'skill', 'map', 'category', 'wad', 'wadFlag', 'complevel', 'players',
  'tics', 'time', 'port', 'cmdline', 'features', 'error'];
const PLAYBACK_COLS = ['file', 'finished', 'map', 'time', 'timeTics', 'kills', 'items', 'secrets', 'category', 'message'];

async function main() {
  if (command === 'triage') {
    if (!positionals.length) throw new Error('usage: triage <folder>');
    const ctx = { registry: readRegistryFile(getConfig().dataDir), inspect: wadInspector(wadDirs()) };
    const rows = flagComplevels(demoPaths(positionals).map(p => triageOne(p, ctx)));
    writeCsv(rows, TRIAGE_COLS);
    const errors = rows.filter(r => r.error).length;
    console.log(`${rows.length} demos, ${errors} errors`);
    console.log(`complevel mismatches: ${rows.filter(r => r.complevelMismatch).length}`);
    if (!opt.quiet) {
      for (const r of [...rows].sort((a, b) => (b.tics ?? 0) - (a.tics ?? 0)).slice(0, 15)) {
        console.log(`  ${r.file.padEnd(22)} ${String(r.tics).padStart(6)} tics  ${r.time.padStart(8)}  ${r.error}`);
      }
    }
  } else if (command === 'playback') {
    if (!positionals.length) throw new Error('usage: playback <demo|folder>...');
    const minTics = opt['min-tics'];
    if (minTics !== undefined && !/^\d+$/.test(minTics))
      throw new Error(`--min-tics must be a non-negative integer, got '${minTics}'`);
    const jobs = Number(opt.jobs);
    if (!/^\d+$/.test(opt.jobs) || jobs < 1)
      throw new Error(`--jobs must be a positive integer, got '${opt.jobs}'`);
    let paths = demoPaths(positionals);
    if (minTics !== undefined) {
      const min = Number(minTics);
      paths = paths.filter(p => (triageOne(p).tics ?? 0) >= min);
    }
    const dirs = wadDirs();
    const t0 = Date.now();
    const rows = await mapPool(paths, jobs, p => playDemo(p, { wadDirs: dirs }),
      (done, total) => { if (!opt.quiet) process.stderr.write(`\r  ${done}/${total}`); });
    if (!opt.quiet) process.stderr.write('\n');
    writeCsv(rows, PLAYBACK_COLS);
    const finished = rows.filter(r => r.finished).sort((a, b) => a.timeTics - b.timeTics);
    console.log(`${rows.length} demos in ${((Date.now() - t0) / 1000).toFixed(1)}s with ${jobs} jobs: ` +
      `${finished.length} finished, ${rows.filter(r => r.message).length} errors`);
    for (const r of finished) console.log(`  ${r.file.padEnd(22)} ${r.time.padStart(8)}  K ${r.kills}  I ${r.items}  S ${r.secrets}  ${r.category}`);
    for (const r of rows.filter(r => r.message)) console.log(`  ! ${r.file}: ${r.message}`);
  } else if (command === 'register') {
    // the WAD ingest's registry step: identity from the WAD file alone (a path, or a name looked up like a demo's WADs)
    if (positionals.length !== 1) throw new Error('usage: register <wad file>');
    const arg = positionals[0];
    const path = existsSync(arg) ? resolve(arg) : resolveWad(arg, wadDirs());
    const w = readWad(path);
    const { dataDir } = getConfig();
    const regPath = join(dataDir, 'wads.json');
    const raw = existsSync(regPath) ? JSON.parse(readFileSync(regPath, 'utf8')) : { wads: {}, cosmetic: [] };
    const r = registerWad(raw, { file: basename(path), gameplay: isGameplayWad(w) });
    if (!r.changed) console.log(`${basename(path)}: already registered (${r.kind === 'cosmetic' ? 'cosmetic' : r.id})`);
    else {
      mkdirSync(dataDir, { recursive: true });
      writeFileSync(regPath, formatRegistry(r.raw));
      console.log(r.kind === 'cosmetic' ? `${basename(path)}: cosmetic (no maps or gameplay lumps)` : `registered ${r.id}: ${basename(path)}`);
    }
  } else if (command === 'trace') {
    if (positionals.length !== 1 || !opt.out) throw new Error('usage: trace <demo.lmp> --out <trace.csv>');
    const { traceExe } = getConfig();
    if (!existsSync(traceExe)) throw new Error(`trace build not found: ${traceExe}`);
    mkdirSync(dirname(resolve(opt.out)), { recursive: true });
    const r = await playDemo(positionals[0], { exe: traceExe, wadDirs: wadDirs(), traceTo: resolve(opt.out),
      traceDetailTo: opt.detail ? resolve(opt.detail) : undefined });
    console.log(`${r.file}: ${r.finished ? `finished ${r.time}  K ${r.kills}  I ${r.items}  S ${r.secrets}  ${r.category}` : 'did not finish'}`);
    if (r.trace) console.log(`  trace → ${r.trace}`);
    if (r.traceDetail) console.log(`  detail trace → ${r.traceDetail}`);
    if (r.message) { console.log(`  ! ${r.message}`); process.exitCode = 1; }
  } else {
    console.error('usage: node scripts/demo.mjs <triage|playback|trace|register> ...');
    process.exitCode = 2;
  }
}

main().catch(e => { console.error(e.message); process.exitCode = 1; });
