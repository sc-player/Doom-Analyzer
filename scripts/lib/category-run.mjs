// Process demo files into their category folders: replay the new ones, then write index.csv, runs/,
// attempts/attempts.csv and analysis/{pb.json,progress.csv} (see docs/data-layout.html).
// The rules live in category.mjs (pure); this module does the I/O around them. It writes only under
// <dataDir>/<category dir>/ and its own temp dir (removed), and never modifies a source demo.
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';

import {
  demoTarget, groupByCategory, defaultCategory, indexRow, withReplay, mergeIndex, stillRecording,
  attemptSummary, attemptRow, runFolderName, runJson, pickPb, progressRows,
  INDEX_COLUMNS, ATTEMPT_COLUMNS, PROGRESS_COLUMNS, CATEGORY_KEYS,
} from './category.mjs';
import { parseDemo, parseCsv, toCsv, formatTics, parseHeader, findEndMarker } from './demo.mjs';
import { playDemo, mapPool } from './dsda.mjs';
import { getConfig } from './config.mjs';
import { readRegistryFile } from './wads-registry.mjs';

const json = obj => JSON.stringify(obj, null, 2) + '\n';
const readCsvFile = p => existsSync(p) ? parseCsv(readFileSync(p, 'utf8')) : [];

// Write via a temp file + rename, so an interrupted run never leaves a half-written file.
function writeFile(p, data) {
  const tmp = `${p}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, p);
}

// index.csv / run.json source: relative to the demo dir ('/' separators) when inside it, else absolute.
export function sourceOf(abs, demoDir) {
  const rel = relative(resolve(demoDir), abs);
  // outside = '..' or starting with a '..' path segment (a name like '..x.lmp' is still inside)
  const outside = rel === '..' || rel.startsWith('..' + sep) || rel.startsWith('../') || isAbsolute(rel);
  return rel && !outside ? rel.split(sep).join('/') : abs;
}

// Read the demo and decide where it goes. Returns an outcome (done) or an item for groupByCategory.
function inspect(path, i, { registry, now, cfg }) {
  const abs = resolve(path);
  const base = { file: basename(abs), path: abs };
  let buf, stat;
  try {
    stat = statSync(abs);
    buf = readFileSync(abs);
  } catch (e) {
    return { outcome: { ...base, status: 'error', failed: true, message: e.message } };
  }
  if (stillRecording({ buf, mtimeMs: stat.mtimeMs, now })) {
    return { outcome: { ...base, status: 'recording', failed: false } };
  }
  // a readable demo without its end marker is never indexed: reported, and picked up once it is complete
  const h = parseHeader(buf);
  if (h && findEndMarker(buf, h) < 0) return { outcome: { ...base, status: 'incomplete', failed: false } };
  const item = { i, base, abs, buf, stat };
  const target = demoTarget(abs, buf, registry);
  if (!target.error) return { item: { ...item, dir: target.dir, target } };
  // unknown WAD: retryable once the registry knows it
  if (target.retry) return { outcome: { ...base, status: 'error', failed: true, message: target.error } };
  // cannot be placed: fall back to the category named by the file name, if its demo folder exists
  const stem = base.file.split('-')[0];
  const cat = defaultCategory(stem, { folderExists: rel => existsSync(join(cfg.demoDir, rel)) });
  if (cat.error) {
    return { outcome: { ...base, status: 'error', failed: false, message: `${target.error} (${cat.error})` } };
  }
  return { item: { ...item, dir: `${cat.wad}/${cat.mapFolder}/${cat.name}`, fallback: cat, problem: target.error } };
}

// The run folder of a finished replay: demo.lmp, run.json (user keys and tags kept), trace.csv.
function writeRun(dir, job, traceBuild) {
  const { row, play, item } = job;
  const folder = join(dir, 'runs', runFolderName(play.time, row.number));
  mkdirSync(folder, { recursive: true });
  const rjPath = join(folder, 'run.json');
  let existing;
  try { existing = existsSync(rjPath) ? JSON.parse(readFileSync(rjPath, 'utf8')) : undefined; } catch { existing = undefined; }
  writeFile(join(folder, 'demo.lmp'), item.buf);
  writeFile(rjPath, json(runJson(row, play, { traceBuild, port: parseDemo(item.buf).port, existing })));
  writeFile(join(folder, 'trace.csv'), job.traceText);
}

// Write one category that got new index rows; returns the new PB's SHA1 when the PB changed, else null.
function writeCategory(group, cfg, { traceBuild, timeZone }) {
  const dir = join(cfg.dataDir, ...group.dir.split('/'));
  mkdirSync(dir, { recursive: true });
  const catPath = join(dir, 'category.json');
  if (!existsSync(catPath)) {
    writeFile(catPath, json(Object.fromEntries(CATEGORY_KEYS.map(k => [k, group.category[k]]))));
  }

  for (const job of group.finished) writeRun(dir, job, traceBuild);

  // attempts.csv: always present; rewritten only when there is something new
  const attDir = join(dir, 'attempts'), attPath = join(attDir, 'attempts.csv');
  if (group.attempts.length || !existsSync(attPath)) {
    const bySha = new Map(readCsvFile(attPath).map(r => [r.sha1, r]));
    for (const r of group.attempts) if (!bySha.has(r.sha1)) bySha.set(r.sha1, r);
    const rows = [...bySha.values()].sort((a, b) => Number(a.number) - Number(b.number));
    mkdirSync(attDir, { recursive: true });
    writeFile(attPath, toCsv(rows, ATTEMPT_COLUMNS));
  }

  const index = mergeIndex(group.index, group.newRows);
  writeFile(join(dir, 'index.csv'), toCsv(index, INDEX_COLUMNS));

  const anDir = join(dir, 'analysis');
  mkdirSync(anDir, { recursive: true });
  const before = pickPb(group.index, group.category), after = pickPb(index, group.category);
  writeFile(join(anDir, 'pb.json'), json(after));
  writeFile(join(anDir, 'progress.csv'), toCsv(progressRows(index, group.category, { timeZone }), PROGRESS_COLUMNS));
  return after.pb && after.sha1 !== before.sha1 ? after.sha1 : null;
}

// paths: demo files (any categories, any order). opts: { now, jobs, traceBuild, registry, timeZone, tmpDir }.
// Returns { outcomes (one per path, input order), categories (dirs written), failed }.
export async function processDemos(paths, opts = {}) {
  const cfg = getConfig();
  const {
    now = Date.now(), jobs = 1, traceBuild = '', timeZone, tmpDir = tmpdir(),
    registry = readRegistryFile(cfg.dataDir),
  } = opts;
  const outcomes = new Array(paths.length);

  // 1-3: read, still-recording check, placement
  const items = [];
  paths.forEach((p, i) => {
    const r = inspect(p, i, { registry, now, cfg });
    if (r.outcome) outcomes[i] = r.outcome;
    else items.push(r.item);
  });

  // 4: per category, load category.json and index.csv; skip SHA1s already indexed (or repeated)
  const { groups } = groupByCategory(items);
  const replays = [];
  for (const g of groups) {
    const dir = join(cfg.dataDir, ...g.dir.split('/'));
    const catPath = join(dir, 'category.json');
    const first = g.demos[0];
    g.category = existsSync(catPath)
      ? JSON.parse(readFileSync(catPath, 'utf8'))
      : first.fallback ?? defaultCategory(first.target);
    g.index = readCsvFile(join(dir, 'index.csv'));
    Object.assign(g, { newRows: [], finished: [], attempts: [] });
    const seen = new Set(g.index.map(r => r.sha1));
    for (const it of g.demos) {
      const row = indexRow({ path: sourceOf(it.abs, cfg.demoDir), buf: it.buf, mtime: it.stat.mtime });
      const base = { ...it.base, dir: g.dir };
      if (seen.has(row.sha1)) { outcomes[it.i] = { ...base, status: 'indexed', failed: false }; continue; }
      seen.add(row.sha1);
      if (it.problem) {
        // unreadable but placed by its file name: indexed with its error, never replayed
        g.newRows.push({ ...row, error: row.error || it.problem });
        outcomes[it.i] = { ...base, status: 'error', failed: false, message: it.problem };
        continue;
      }
      replays.push({ group: g, item: it, row, base });
    }
  }

  // 5: replay the new demos with the trace build; traces go to a private temp dir
  if (replays.length) {
    const work = mkdtempSync(join(tmpDir, 'dra-cat-'));
    try {
      await mapPool(replays, jobs, async (job, n) => {
        const traceTo = join(work, `${n}.csv`);
        job.play = await playDemo(job.item.abs, { exe: cfg.traceExe, traceTo });
        job.traceText = existsSync(traceTo) ? readFileSync(traceTo, 'utf8') : '';
      });
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }

  // classify each replay; failed replays get no index row (so they are retried next time)
  for (const job of replays) {
    const { group: g, play, base, item } = job;
    if (play.message) { outcomes[item.i] = { ...base, status: 'failed', failed: true, message: play.message }; continue; }
    const row = withReplay(job.row, play);
    const tics = Number(row.tics);
    if (play.finished) {
      job.row = row;
      g.finished.push(job);
      outcomes[item.i] = {
        ...base, status: 'finished', failed: false, time: play.time, timeTics: play.timeTics,
        category: play.category, categoryName: g.category.categoryName, newPb: false,
        run: `runs/${runFolderName(play.time, row.number)}`, sha1: row.sha1,
      };
    } else if (row.tics !== '' && tics >= g.category.attemptMinTics) {
      const summary = attemptSummary(job.traceText);
      if (summary.error) { outcomes[item.i] = { ...base, status: 'failed', failed: true, message: summary.error }; continue; }
      g.attempts.push(attemptRow(row, summary));
      outcomes[item.i] = { ...base, status: 'attempt', failed: false, ...summary };
    } else {
      outcomes[item.i] = { ...base, status: 'short', failed: false, time: formatTics(tics) };
    }
    g.newRows.push(row);
  }

  // 6: write each category with new rows; mark the demo that became the new PB
  const categories = [];
  for (const g of groups) {
    if (!g.newRows.length) continue;
    const pbSha = writeCategory(g, cfg, { traceBuild, timeZone });
    categories.push(g.dir);
    if (!pbSha) continue;
    const hit = g.finished.find(j => j.row.sha1 === pbSha);
    if (hit) outcomes[hit.item.i].newPb = true;
  }

  return { outcomes, categories, failed: outcomes.some(o => o.failed) };
}
