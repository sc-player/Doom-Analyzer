// Process demo files into their map folders: replay the new ones, then write the map's index.csv, attempts.csv and
// runs/, and every view's category.json and analysis/{pb.json,progress.csv} (see docs/data-layout.html).
// The rules live in category.mjs (pure); this module does the I/O around them. It writes only under
// <dataDir>/<map dir>/ and its own temp dir (removed), and never modifies a source demo.
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';

import {
  demoTarget, groupByMap, resolveMap, defaultCategory, indexRow, withReplay, mergeIndex, stillRecording,
  attemptSummary, attemptRow, runFolderName, runJson, pickPb, progressRows, countsFor, mapViews, attemptCutoff,
  demoKey, recordedOrder, INDEX_COLUMNS, ATTEMPT_COLUMNS, PROGRESS_COLUMNS, CODE_ORDER,
} from './category.mjs';
import { parseDemo, parseCsv, toCsv, formatTics, parseHeader, findEndMarker } from './demo.mjs';
import { playDemo, mapPool } from './dsda.mjs';
import { getConfig } from './config.mjs';
import { readRegistryFile } from './wads-registry.mjs';

const json = obj => JSON.stringify(obj, null, 2) + '\n';
const readCsvFile = p => existsSync(p) ? parseCsv(readFileSync(p, 'utf8')) : [];
const isDir = p => existsSync(p) && statSync(p).isDirectory();
const VIEW_CODES = ['', ...CODE_ORDER];
const viewName = (map, code) => map.mapFolder + code;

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

// Read the demo and decide where it goes. Returns an outcome (done) or an item for groupByMap.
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
  if (!target.error) return { item: { ...item, dir: target.dir, map: target } };
  // unknown WAD: retryable once the registry knows it
  if (target.retry) return { outcome: { ...base, status: 'error', failed: true, message: target.error } };
  // cannot be placed: fall back to the map named by the file name, if its demo folder exists
  const name = base.file.toLowerCase().replace(/\.lmp$/, '').split('-')[0];
  const map = resolveMap(name, { folderExists: rel => isDir(join(cfg.demoDir, rel)) });
  if (map.error) {
    return { outcome: { ...base, status: 'error', failed: false, message: `${target.error} (${map.error})` } };
  }
  return { item: { ...item, dir: map.dir, map, problem: target.error } };
}

// A view's category.json as written, else its default (written later by writeMap).
function loadView(dir, map, code) {
  const path = join(dir, viewName(map, code), 'category.json');
  if (existsSync(path)) return { view: JSON.parse(readFileSync(path, 'utf8')), path, exists: true };
  const view = defaultCategory({ wad: map.wad, mapFolder: map.mapFolder, map: map.map, code });
  return { view, path, exists: false };
}

// The run folder of a finished replay: demo.lmp, run.json (user keys and tags kept), trace.csv.
function writeRun(dir, job, traceBuild) {
  const { row, play, item } = job;
  const folder = join(dir, 'runs', runFolderName(play.time, row.file));
  mkdirSync(folder, { recursive: true });
  const rjPath = join(folder, 'run.json');
  let existing;
  try { existing = existsSync(rjPath) ? JSON.parse(readFileSync(rjPath, 'utf8')) : undefined; } catch { existing = undefined; }
  writeFile(join(folder, 'demo.lmp'), item.buf);
  writeFile(rjPath, json(runJson(row, play, { traceBuild, port: parseDemo(item.buf).port, existing })));
  writeFile(join(folder, 'trace.csv'), job.traceText);
}

// view code order (unknown codes last)
const rank = c => { const i = VIEW_CODES.indexOf(c); return i === -1 ? VIEW_CODES.length : i; };

// Write one map that got new index rows: runs, attempts.csv, index.csv and every view of the merged index.
function writeMap(g, cfg, { traceBuild, timeZone }) {
  const dir = join(cfg.dataDir, ...g.dir.split('/'));
  mkdirSync(dir, { recursive: true });
  for (const job of g.finished) writeRun(dir, job, traceBuild);

  // attempts.csv: always present; rewritten only when there is something new. One row per file, ordered by the
  // recorded time of the file's index row, then file.
  const attPath = join(dir, 'attempts.csv');
  if (g.attempts.length || !existsSync(attPath)) {
    const byFile = new Map(readCsvFile(attPath).map(r => [demoKey(r.file), r]));
    for (const r of g.attempts) if (!byFile.has(demoKey(r.file))) byFile.set(demoKey(r.file), r);
    const recorded = new Map(g.merged.map(r => [demoKey(r.file), r.recorded]));
    const keyed = [...byFile.values()].map(r => ({ r, recorded: recorded.get(demoKey(r.file)) ?? '', file: r.file }));
    writeFile(attPath, toCsv(keyed.sort(recordedOrder).map(k => k.r), ATTEMPT_COLUMNS));
  }

  writeFile(join(dir, 'index.csv'), toCsv(g.merged, INDEX_COLUMNS));

  for (const code of mapViews(g.merged)) {
    const { view, path, exists } = g.viewOf(code);
    const anDir = join(dir, viewName(g.map, code), 'analysis');
    mkdirSync(anDir, { recursive: true });
    if (!exists) writeFile(path, json(view));
    writeFile(join(anDir, 'pb.json'), json(pickPb(g.merged, view)));
    writeFile(join(anDir, 'progress.csv'), toCsv(progressRows(g.merged, view, { timeZone }), PROGRESS_COLUMNS));
  }
}

// paths: demo files (any maps, any order). opts: { now, jobs, traceBuild, registry, timeZone, tmpDir }.
// Returns { outcomes (one per path, input order), maps (map dirs written), failed }.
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

  // 4: per map, load index.csv; a demo is identified by its file: skip files already indexed (or repeated) with the
  // same bytes, and report a known file whose bytes changed
  const { groups } = groupByMap(items);
  const replays = [];
  for (const g of groups) {
    const dir = join(cfg.dataDir, ...g.dir.split('/'));
    const views = new Map();
    g.map = g.demos[0].map;
    g.viewOf = code => views.get(code) ?? views.set(code, loadView(dir, g.map, code)).get(code);
    g.index = readCsvFile(join(dir, 'index.csv'));
    Object.assign(g, { newRows: [], finished: [], unfinished: [], attempts: [] });
    const seen = new Map(g.index.map(r => [demoKey(r.file), r.sha1]));
    for (const it of g.demos) {
      const row = indexRow({ path: sourceOf(it.abs, cfg.demoDir), buf: it.buf, mtime: it.stat.mtime });
      const base = { ...it.base, dir: g.dir };
      const key = demoKey(row.file);
      if (seen.has(key)) {
        outcomes[it.i] = seen.get(key) === row.sha1
          ? { ...base, status: 'indexed', failed: false }
          : { ...base, status: 'error', failed: false, message: 'changed since it was indexed' };
        continue;
      }
      seen.set(key, row.sha1);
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

  // failed replays get no index row (so they are retried next time)
  for (const job of replays) {
    const { group: g, play, base, item } = job;
    if (play.message) { outcomes[item.i] = { ...base, status: 'failed', failed: true, message: play.message }; continue; }
    job.row = withReplay(job.row, play);
    if (play.finished) g.finished.push(job);
    else {
      job.summary = attemptSummary(job.traceText);
      // no tic rows: indexed with the error and not retried (a 0-tic demo would be retried forever)
      if (job.summary.error) {
        job.row.error = job.row.error || job.summary.error;
        outcomes[item.i] = { ...base, status: 'error', failed: false, message: job.summary.error };
      } else g.unfinished.push(job);
    }
    g.newRows.push(job.row);
  }

  // 6: classify against the merged map index, then write each map with new rows
  const maps = [];
  for (const g of groups) {
    if (!g.newRows.length) continue;
    g.merged = mergeIndex(g.index, g.newRows);
    // every unfinished demo goes into attempts.csv; 'attempt' only from its intended view's cutoff on (an unknown
    // intent has no view, so it is always an attempt, counted nowhere)
    for (const { row, summary, base, item } of g.unfinished) {
      g.attempts.push(attemptRow(row, summary));
      const tics = Number(row.tics);
      const attempt = row.intended === '?'
        || (row.tics !== '' && tics >= attemptCutoff(g.merged, g.viewOf(row.intended).view));
      outcomes[item.i] = attempt
        ? { ...base, status: 'attempt', failed: false, intended: row.intended, ...summary }
        : { ...base, status: 'short', failed: false, time: formatTics(tics) };
    }
    // newPb: views whose PB changed to a demo of this batch (compared by file: two names may share a SHA1);
    // intended view first, then view code order
    const pbs = [];
    for (const code of mapViews(g.merged)) {
      const { view } = g.viewOf(code);
      const before = pickPb(g.index, view), after = pickPb(g.merged, view);
      if (after.pb && (!before.pb || demoKey(after.file) !== demoKey(before.file))) pbs.push([code, demoKey(after.file)]);
    }
    for (const { row, play, base, item } of g.finished) {
      const hits = pbs.filter(([, file]) => file === demoKey(row.file)).map(([c]) => c)
        .sort((a, b) => (b === row.intended) - (a === row.intended) || rank(a) - rank(b));
      outcomes[item.i] = {
        ...base, status: 'finished', failed: false, time: play.time, timeTics: play.timeTics, category: play.category,
        intended: row.intended, counts: VIEW_CODES.filter(c => countsFor(row, c)),
        newPb: hits.map(c => viewName(g.map, c)), run: `runs/${runFolderName(play.time, row.file)}`, sha1: row.sha1,
      };
    }
    writeMap(g, cfg, { traceBuild, timeZone });
    maps.push(g.dir);
  }

  return { outcomes, maps, failed: outcomes.some(o => o.failed) };
}
