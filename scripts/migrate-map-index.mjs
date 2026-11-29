// One-off (BL11): move B-15 per-category data under a map folder to the map-level layout.
//   node scripts/migrate-map-index.mjs <map dir>        e.g. data/strg/strg04
// For each old category folder (<map>/<cat>/ with index.csv): run folders <mmss.cc>_<nnnnn> move to
// <map>/runs/<mmss.cc>_<file stem> (the stem comes from the demo's source file name in the old index), keeping every
// file (run.json tags, notes.md, ...). Then the old index.csv, attempts/ and analysis/ are removed; category.json
// stays. A run folder that matches no index row is reported and left in place (and the old files are kept), exit 1.
// Afterwards, `node scripts/category.mjs update <map>` rebuilds the map-level index and the views.
import { existsSync, readFileSync, readdirSync, renameSync, rmSync, mkdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseCsv } from './lib/demo.mjs';

const mapDir = process.argv[2] && resolve(process.argv[2]);
if (!mapDir) {
  console.error('usage: node scripts/migrate-map-index.mjs <map dir>   (e.g. data/strg/strg04)');
  process.exit(1);
}
if (!existsSync(mapDir) || !statSync(mapDir).isDirectory()) { console.error(`not a folder: ${mapDir}`); process.exit(1); }

// demo source path → stem: base name, lower case, no .lmp; a name without '-' is <name>-00000
const stemOf = src => {
  const base = String(src).split(/[\\/]/).pop().toLowerCase().replace(/\.lmp$/, '');
  return base.includes('-') ? base : `${base}-00000`;
};
const isDir = p => existsSync(p) && statSync(p).isDirectory();
const readJson = p => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; } };

let orphans = 0, moved = 0;
for (const cat of readdirSync(mapDir)) {
  const catDir = join(mapDir, cat);
  const indexPath = join(catDir, 'index.csv');
  if (!isDir(catDir) || !existsSync(indexPath)) continue; // map/, runs/ or an already migrated view
  const rows = parseCsv(readFileSync(indexPath, 'utf8'));
  const bySha = new Map(rows.filter(r => r.sha1).map(r => [r.sha1, r]));
  const byNumber = new Map(rows.filter(r => r.number !== '').map(r => [Number(r.number), r]));
  let catOrphans = 0;
  const runsDir = join(catDir, 'runs');
  for (const folder of isDir(runsDir) ? readdirSync(runsDir) : []) {
    const from = join(runsDir, folder);
    const m = /^(\d{4}\.\d{2})_(\d+)$/.exec(folder);
    const run = readJson(join(from, 'run.json'));
    const row = (run?.sha1 && bySha.get(run.sha1)) || (m && byNumber.get(Number(m[2])));
    const src = row?.source || run?.source;
    if (!m || !row || !src) { console.error(`no index row for ${cat}/runs/${folder}: left in place`); catOrphans++; continue; }
    const to = join(mapDir, 'runs', `${m[1]}_${stemOf(src)}`);
    if (existsSync(to)) { console.error(`${to} already exists: ${cat}/runs/${folder} left in place`); catOrphans++; continue; }
    mkdirSync(join(mapDir, 'runs'), { recursive: true });
    renameSync(from, to);
    console.log(`${cat}/runs/${folder} -> runs/${m[1]}_${stemOf(src)}`);
    moved++;
  }
  orphans += catOrphans;
  if (catOrphans) continue; // keep the old index so the orphans can still be matched
  rmSync(indexPath, { force: true });
  rmSync(join(catDir, 'attempts'), { recursive: true, force: true });
  rmSync(join(catDir, 'analysis'), { recursive: true, force: true });
  if (isDir(runsDir) && !readdirSync(runsDir).length) rmSync(runsDir, { recursive: true, force: true });
}
console.log(`${moved} run folders moved${orphans ? `, ${orphans} left in place` : ''}`);
process.exit(orphans ? 1 : 0);
