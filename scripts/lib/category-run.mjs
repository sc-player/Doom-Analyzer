// Process demo files into their map folders: replay the new ones, then write the map's index.csv, attempts.csv and
// runs/, and every view's category.json and analysis/{pb.json,progress.csv} (see docs/data-layout.html).
// The rules live in category.mjs (pure); this module does the I/O around them. It writes only under
// <runsDir>/<map dir>/ and its own temp dir (removed), and never modifies a source demo.
// A demo inside the demo dir belongs to its folder (the map key, e.g. strg/strg04); one outside it (or directly in
// the demo dir) is placed by the WAD/map recorded in it.
import {
  closeSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';

import {
  demoTarget, demoChecks, complevelCheck, groupByMap, defaultCategory, indexRow, withReplay, mergeIndex, stillRecording, attemptSummary, splitOwner,
  attemptRow, attemptsFile, runFolderName, runJson, pickPb, progressRows, countsFor, mapViews, attemptCutoff, demoKey, identityOf,
  ownerClashes, recordedOrder, folderKey, folderReference, mismatchOf, checkCategory, applyIntent, parseUnreachable, recomputeSatisfied,
  INDEX_COLUMNS, ATTEMPT_COLUMNS, PROGRESS_COLUMNS, CODE_ORDER,
} from './category.mjs';
import { parseDemo, parseCsv, toCsv, formatTics, parseHeader, findEndMarker } from './demo.mjs';
import { playDemo, mapPool } from './dsda.mjs';
import { getConfig } from './config.mjs';
import { milestoneCount } from './timeline.mjs';
import { readRegistryFile } from './wads-registry.mjs';
import { wadInspector, lumpComplevel } from './complevel.mjs';
import { footerWads } from './dsda.mjs';

const json = obj => JSON.stringify(obj, null, 2) + '\n';
const readCsvFile = p => existsSync(p) ? parseCsv(readFileSync(p, 'utf8')) : [];
const VIEW_CODES = ['', ...CODE_ORDER];
const lastSegment = key => key.split('/').pop();
// a view's folder and name: the map folder + code for the user ('' owner), the owner + code for a player (BL19 AC10)
const viewName = (g, code, owner = '') => (owner || lastSegment(g.dir)) + code;
const ownerOf = r => r.owner ?? '';

// Write via a temp file + rename, so an interrupted run never leaves a half-written file. A file whose bytes would
// not change is left alone (its mtime is kept).
function writeFile(p, data) {
  const bytes = Buffer.isBuffer(data) ? data : Buffer.from(data);
  if (existsSync(p) && readFileSync(p).equals(bytes)) return;
  const tmp = `${p}.tmp`;
  writeFileSync(tmp, bytes);
  renameRetry(tmp, p);
}

// On Windows a rename onto a file fails (EPERM, EACCES or EBUSY) while another process holds that file open without
// delete sharing, as a virus scanner or the search indexer does for a moment after a file is written (BL15: the flaky
// run-folder rebuild test). Such errors are retried, waiting a little longer each time (about 5 s in all by default);
// any other error, or one that lasts, is thrown. opts.rename for tests.
const TRANSIENT = new Set(['EPERM', 'EACCES', 'EBUSY']);
// removals retry the same way (Node retries EBUSY, EPERM, ENOTEMPTY and EMFILE/ENFILE for rmSync)
const RM_OPTS = { recursive: true, force: true, maxRetries: 10, retryDelay: 50 };
const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
export function renameRetry(from, to, { rename = renameSync, tries = 20, waitMs = 25 } = {}) {
  for (let n = 1; ; n++) {
    try { return rename(from, to); } catch (e) {
      if (!TRANSIENT.has(e?.code) || n >= tries) throw e;
      pause(waitMs * n);
    }
  }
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
  // inside the demo dir the demo's folder is its map ('' directly in the demo dir: placed like one outside); a player's
  // demo (<map>/others/<player>/) belongs to the map folder before 'others' (BL19 AC6: splitOwner gives that key)
  const source = sourceOf(abs, cfg.demoDir);
  const relative = source === abs ? '' : source;
  const split = relative ? splitOwner(relative) : { key: '', owner: '' };
  // an owner folder that is not valid, 'others' with no folder after it, or a demo nested below the owner folder: an
  // error with no index row and no group (never owner '', never a group named others)
  if (split.error) return { outcome: { ...base, status: 'error', failed: false, message: split.error } };
  const key = split.key;
  // a player whose view names clash with the map's folders or views: indexed with the error, never replayed (BL19 AC10)
  const clash = split.owner && key ? ownerClashes([split.owner], lastSegment(key)).get(split.owner) : null;
  if (clash) return { item: { ...item, dir: key, map: { dir: key, mapFolder: lastSegment(key), wad: '', map: '' }, problem: clash } };
  const target = demoTarget(abs, buf, registry, { folder: relative });
  // BL18: what the file and folder names say against the demo; a WAD or map that differs is an error like the others
  const checks = target.error ? { error: null, flags: [] } : demoChecks(abs, buf, registry, { folder: key });
  if (checks.error) target.error = checks.error;
  if (!target.error) return { item: { ...item, dir: target.dir, map: target, check: checks.flags.join('; ') } };
  // in a folder: indexed there with its error, never replayed
  if (key) {
    const map = { dir: key, mapFolder: lastSegment(key), wad: '', map: '' };
    return { item: { ...item, dir: key, map, problem: target.error } };
  }
  // outside: an unknown WAD is retryable once the registry knows it; every other error is final
  return { outcome: { ...base, status: 'error', failed: !!target.retry, message: target.error } };
}

// The COMPLVL lump of the map folder's WAD, read through the footer of a demo in this batch; null without one.
function groupLump(g, cfg) {
  const buf = g.demos?.find(d => d.buf)?.buf;
  const w = buf ? footerWads(buf) : null;
  if (!w) return null;
  try { return lumpComplevel(w.files, w.iwad, wadInspector([cfg.wadDir])); } catch { return null; }
}

// A view's category.json as written, else its default (written later by writeMap). A file that is not valid JSON or
// fails checkCategory gives warnings; the view then uses the default and the file is left as it is.
function loadView(dir, g, code, warnings, owner = '') {
  const name = viewName(g, code, owner);
  const path = join(dir, name, 'category.json');
  const ref = folderReference(g.merged ?? g.index) ?? g.demos.find(d => d.map.wad)?.map ?? { wad: '', map: '' };
  const view = defaultCategory({ wad: ref.wad, mapFolder: lastSegment(g.dir), map: ref.map, code, dir: g.dir, owner });
  if (!existsSync(path)) return { view, path, exists: false };
  const at = `${g.dir}/${name}/category.json`;
  let obj;
  try {
    obj = JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    warnings.push(`${at}: not valid JSON (${e.message})`);
    return { view, path, exists: true };
  }
  const problems = checkCategory(obj, code);
  if (problems.length) {
    for (const p of problems) warnings.push(`${at}: ${p}`);
    return { view, path, exists: true };
  }
  return { view: obj, path, exists: true };
}

// The run folder of a finished replay: demo.lmp, run.json (user keys and tags kept), trace.csv (the event log) and
// trace-detail.csv.gz (the detail trace, gzipped; user, 2026-12-06: both always kept).
function writeRun(dir, job, traceBuild) {
  const { row, play, item } = job;
  const folder = join(dir, 'runs', runFolderName(play.time, row.file, row.owner));
  mkdirSync(folder, { recursive: true });
  const rjPath = join(folder, 'run.json');
  let existing;
  try { existing = existsSync(rjPath) ? JSON.parse(readFileSync(rjPath, 'utf8')) : undefined; } catch {
    // BR4: a hand-edited run.json that no longer parses is kept (run.json.bak, .bak2, ...), never silently replaced
    let bak = `${rjPath}.bak`;
    for (let n = 2; existsSync(bak); n++) bak = `${rjPath}.bak${n}`;
    copyFileSync(rjPath, bak);
    console.error(`warning: ${rjPath} is not valid JSON: kept as ${basename(bak)} and rewritten`);
    existing = undefined;
  }
  writeFile(join(folder, 'demo.lmp'), item.buf);
  writeFile(rjPath, json(runJson(row, play, { traceBuild, port: parseDemo(item.buf).port, existing })));
  writeFile(join(folder, 'trace.csv'), job.traceText);
  const detail = join(folder, 'trace-detail.csv.gz');
  if (job.detailText) writeFile(detail, gzipSync(job.detailText));
  else if (existsSync(detail)) rmSync(detail, RM_OPTS);
}

// folder name -> 'owner/stem' ('' owner for a user's folder); null for a name that is not a run folder
const RUN_NAME = /^(?:([a-z0-9-]+)_)?\d+\.\d{2}_(.+)$/;
const runKey = name => { const m = RUN_NAME.exec(name); return m ? `${m[1] ?? ''}/${m[2]}` : null; };

// Retraced demos (a new row this batch): remove their run folders other than the one the new row names (none when it
// no longer finishes). Folders are matched by owner and stem (runKey). A failed replay has no new row: untouched.
function removeStaleRuns(dir, g) {
  const runsDir = join(dir, 'runs');
  if (!g.retraced.size || !existsSync(runsDir)) return;
  const keep = new Map();
  for (const r of g.newRows) {
    const key = identityOf(r);
    if (g.retraced.has(key)) keep.set(runKey(runFolderName('0:00.00', r.file, r.owner)), r.time ? runFolderName(r.time, r.file, r.owner) : null);
  }
  for (const name of readdirSync(runsDir)) {
    const key = runKey(name);
    if (key !== null && keep.has(key) && keep.get(key) !== name) rmSync(join(runsDir, name), RM_OPTS);
  }
}

// run.json of every finished run of the merged index: intended follows the index (intent.csv); other keys and their
// order are kept. A missing or unreadable run.json is skipped.
function syncRunIntents(dir, merged, syncSatisfied = false) {
  for (const r of merged) {
    if (r.time === '') continue;
    const p = join(dir, 'runs', runFolderName(r.time, r.file, r.owner), 'run.json');
    if (!existsSync(p)) continue;
    let obj;
    try { obj = JSON.parse(readFileSync(p, 'utf8')); } catch { continue; }
    if (obj === null || typeof obj !== 'object') continue;
    // with an allowance the satisfied codes follow the index too (they were recomputed from the analysis in this file)
    const satisfied = r.satisfied === '' ? [] : String(r.satisfied).split(';');
    const sameSat = !syncSatisfied || r.finished !== 'true' || JSON.stringify(obj.satisfied ?? []) === JSON.stringify(satisfied);
    if (obj.intended === r.intended && sameSat) continue;
    writeFile(p, json({ ...obj, intended: r.intended, ...(sameSat ? {} : { satisfied }) }));
  }
}

// view code order (unknown codes last)
const rank = c => { const i = VIEW_CODES.indexOf(c); return i === -1 ? VIEW_CODES.length : i; };

// Write one map: runs, attempts.csv, index.csv, run.json intents and every view of the merged index.
// Unchanged files are not rewritten.
function writeMap(g, cfg, { traceBuild, timeZone }) {
  const dir = join(cfg.runsDir, ...g.dir.split('/'));
  mkdirSync(dir, { recursive: true });
  for (const job of g.finished) writeRun(dir, job, traceBuild);
  removeStaleRuns(dir, g);
  // attempt traces, gzipped (attempts/<stem>.csv.gz, the event log, and <stem>.detail.csv.gz, the detail trace): kept for
  // every attempt so attempts can be analysed like runs; a demo that is short now or has finished (retraced) loses them
  const attDir = join(dir, 'attempts');
  // a player's traces sit in attempts/<owner>/ (BL19 AC8); the user's in attempts/
  const stemOf = file => basename(file).replace(/.lmp$/i, '').toLowerCase();
  const attDirOf = owner => owner ? join(attDir, owner) : attDir;
  const attTrace = row => join(attDirOf(ownerOf(row)), `${stemOf(row.file)}.csv.gz`);
  const attDetail = row => join(attDirOf(ownerOf(row)), `${stemOf(row.file)}.detail.csv.gz`);
  // traces of earlier builds named attempts/<owner>_<stem>.csv.gz (before BL19 AC8) are removed, for the owners this map
  // has rows of; the user's traces are never named that way
  const owners = new Set(['', ...g.merged.map(ownerOf), ...g.newRows.map(ownerOf)]);
  if (existsSync(attDir)) {
    for (const name of readdirSync(attDir)) {
      const legacy = /\.csv\.gz$/.test(name) && [...owners].some(x => x !== '' && name.startsWith(`${x}_`));
      if (legacy && statSync(join(attDir, name)).isFile()) rmSync(join(attDir, name), RM_OPTS);
    }
  }
  for (const job of g.unfinished) {
    if (!job.keepTrace) continue;
    mkdirSync(attDirOf(ownerOf(job.row)), { recursive: true });
    writeFile(attTrace(job.row), gzipSync(job.traceText));
    if (job.detailText) writeFile(attDetail(job.row), gzipSync(job.detailText));
    else if (existsSync(attDetail(job.row))) rmSync(attDetail(job.row), RM_OPTS);
  }
  for (const job of [...g.finished, ...g.unfinished.filter(j => !j.keepTrace)]) {
    for (const f of [attTrace(job.row), attDetail(job.row)]) if (existsSync(f)) rmSync(f, RM_OPTS);
  }
  syncRunIntents(dir, g.merged, g.allowance.kills > 0 || g.allowance.secrets > 0);

  // attempts.csv (the user's) and attempts/<owner>/attempts.csv (a player's): one row per file (intended as in the merged
  // index), ordered by the recorded time of the file's index row, then file. A player's file is written while the player
  // has an error-free row in the index, else removed; the user's is always written.
  for (const o of owners) {
    const path = join(dir, ...attemptsFile(o).split('/'));
    const ownerRows = g.merged.filter(r => ownerOf(r) === o);
    if (o !== '' && !ownerRows.some(r => r.error === '')) {
      if (existsSync(path)) rmSync(path, RM_OPTS);
      continue;
    }
    mkdirSync(dirname(path), { recursive: true });
    // this batch's attempts replace older rows of the same file; a retraced demo that now finished loses its row. The
    // file has no owner column, so its key is the owner's folder plus the file name; g.attempts holds every owner's
    const key = r => `${o}/${demoKey(r.file)}`;
    const byFile = new Map(readCsvFile(path).map(r => [key(r), r]));
    for (const r of g.newRows) if (ownerOf(r) === o) byFile.delete(key(r));
    for (const a of g.attempts) if (a.owner === o) byFile.set(key(a.row), a.row);
    const rows = new Map(ownerRows.map(r => [key(r), r]));
    const keyed = [...byFile.values()].map(r => {
      const m = rows.get(key(r));
      return { r: m ? { ...r, intended: m.intended } : r, recorded: m?.recorded ?? '', file: r.file };
    });
    writeFile(path, toCsv(keyed.sort(recordedOrder).map(k => k.r), ATTEMPT_COLUMNS));
  }

  writeFile(join(dir, 'index.csv'), toCsv(g.merged, INDEX_COLUMNS));

  // each owner's view set: the user's views (map folder + code), a player's <owner><code> beside them (BL19 AC10)
  for (const o of ownersOf(g)) {
    const rowsOk = g.merged.some(r => ownerOf(r) === o && r.error === '');
    if (o !== '' && !rowsOk) {
      // a player with no error-free row has no views (stale ones are removed); the user's are never removed here
      for (const c of VIEW_CODES) { const p = join(dir, viewName(g, c, o)); if (existsSync(p)) rmSync(p, RM_OPTS); }
      continue;
    }
    for (const code of mapViews(g.merged, o)) {
      const { view, path, exists } = g.viewOf(code, o);
      const anDir = join(dir, viewName(g, code, o), 'analysis');
      mkdirSync(anDir, { recursive: true });
      if (!exists) writeFile(path, json(view));
      writeFile(join(anDir, 'pb.json'), json(pickPb(g.merged, view, o)));
      writeFile(join(anDir, 'progress.csv'), toCsv(progressRows(g.merged, view, { timeZone, owner: o }), PROGRESS_COLUMNS));
    }
  }
}

// The owners whose views a map writes, in order: the user ('') first, then each player by name. A player whose view
// names clash (g.clashes) has no views (BL19 AC10).
function ownersOf(g) {
  const clashes = g.clashes ?? new Map();
  const players = [...new Set(g.merged.map(ownerOf))].filter(o => o !== '' && !clashes.has(o)).sort();
  return ['', ...players];
}

// The milestone count of a trace (BL24 AC8), as a string: '' when the map has no lines.json (or an unreadable one).
function milestonesOf(g, traceText) {
  const p = join(getConfig().runsDir, ...g.dir.split('/'), 'map', 'lines.json');
  if (!g.lines) {
    try { g.lines = { v: existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null }; } catch { g.lines = { v: null }; }
  }
  return g.lines.v == null ? '' : String(milestoneCount(traceText, g.lines.v));
}

// BR5: the existing output files of a map folder (index.csv, attempts.csv, a player's attempts.csv, each view's
// analysis/progress.csv and pb.json) that cannot be opened for writing, as paths relative to the map folder. On Windows a file
// open in another program (index.csv in Excel) fails the write after the run folders are already written. opts.open / close
// for tests; an error other than a lock is thrown.
export function lockedFiles(dir, { open = openSync, close = closeSync } = {}) {
  const found = [];
  const add = rel => { if (existsSync(join(dir, ...rel.split('/')))) found.push(rel); };
  add('index.csv'); add('attempts.csv');
  if (existsSync(dir)) {
    for (const d of readdirSync(dir, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      if (d.name === 'attempts') {
        for (const o of readdirSync(join(dir, d.name), { withFileTypes: true })) if (o.isDirectory()) add(`attempts/${o.name}/attempts.csv`);
      } else if (d.name !== 'runs') { add(`${d.name}/analysis/progress.csv`); add(`${d.name}/analysis/pb.json`); }
    }
  }
  return found.filter(rel => {
    try { close(open(join(dir, ...rel.split('/')), 'r+')); return false; } catch (e) {
      if (TRANSIENT.has(e.code)) return true;
      throw e;
    }
  });
}

// The map's unreachable.json (kills and secrets the map makes impossible; user, 2026-12-16) as an allowance. No file, a file
// that is not valid JSON or one with problems gives none (the last two with warnings).
function loadAllowance(dir, g, warnings) {
  const path = join(dir, 'unreachable.json');
  let obj = null;
  if (existsSync(path)) {
    try { obj = JSON.parse(readFileSync(path, 'utf8')); } catch (e) { warnings.push(`${g.dir}/unreachable.json: not valid JSON (${e.message})`); }
  }
  const { allowance, problems } = parseUnreachable(obj);
  for (const p of problems) warnings.push(`${g.dir}/unreachable.json: ${p}`);
  return allowance;
}

// A map group: its dir, demos (items) and existing index.csv; views are loaded on first use.
function mapGroup(g, cfg, warnings) {
  const dir = join(cfg.runsDir, ...g.dir.split('/'));
  const views = new Map();
  // one view per owner and code ('' = the user)
  g.viewOf = (code, owner = '') => {
    const k = `${owner}|${code}`;
    return views.get(k) ?? views.set(k, loadView(dir, g, code, warnings, owner)).get(k);
  };
  const locked = lockedFiles(dir);
  if (locked.length) throw Object.assign(new Error(`close ${locked.join(', ')} and run again`), { code: 'LOCKED' });
  g.index = readCsvFile(join(dir, 'index.csv'));
  g.allowance = loadAllowance(dir, g, warnings);
  return Object.assign(g, { newRows: [], finished: [], unfinished: [], attempts: [], retraced: new Set() });
}

// paths: demo files (any maps, any order). opts: { now, jobs, traceBuild, registry, timeZone, tmpDir, maps, retrace }.
// retrace (BL1): demos already indexed with the same bytes are replayed too; a successful replay replaces their index
// row, attempts row and run folder (a failed one keeps them).
// maps: map keys ('strg/strg04') refreshed after the demos (merge, intent.csv and views; no replay) when their
// index.csv exists. Returns { outcomes (one per path, input order), maps (map dirs written or refreshed), failed,
// warnings }.
export async function processDemos(paths, opts = {}) {
  const cfg = getConfig();
  const {
    now = Date.now(), jobs = 1, traceBuild = '', timeZone, tmpDir = tmpdir(),
    registry = readRegistryFile(cfg.dataDir), maps: refresh = [], retrace = false,
  } = opts;
  const outcomes = new Array(paths.length);
  const warnings = [];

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
    mapGroup(g, cfg, warnings);
    const seen = new Map(g.index.map(r => [identityOf(r), r.sha1]));
    for (const it of g.demos) {
      const row = indexRow({
        path: sourceOf(it.abs, cfg.demoDir), buf: it.buf, mtime: it.stat.mtime, wad: it.map.wad, map: it.map.map, check: it.check ?? '',
      });
      const base = { ...it.base, dir: g.dir, owner: row.owner };
      const key = identityOf(row);
      const indexed = g.index.some(r => identityOf(r) === key && r.sha1 === row.sha1);
      if (seen.has(key) && !(retrace && indexed && !g.retraced.has(key))) {
        outcomes[it.i] = seen.get(key) === row.sha1
          ? { ...base, status: 'indexed', failed: false }
          : { ...base, status: 'error', failed: false, message: 'changed since it was indexed' };
        continue;
      }
      if (indexed) g.retraced.add(key);
      seen.set(key, row.sha1);
      if (it.problem) {
        // unreadable but placed by its folder: indexed with its error, never replayed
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
        // both traces from one replay: the event log (read by default) and the detail trace (movement, inputs)
        const traceTo = join(work, `${n}.csv`), traceDetailTo = join(work, `${n}.detail.csv`);
        job.play = await playDemo(job.item.abs, { exe: cfg.traceExe, traceTo, traceDetailTo });
        job.traceText = existsSync(traceTo) ? readFileSync(traceTo, 'utf8') : '';
        job.detailText = existsSync(traceDetailTo) ? readFileSync(traceDetailTo, 'utf8') : '';
      });
    } finally {
      rmSync(work, RM_OPTS);
    }
  }

  // failed replays get no index row (so they are retried next time)
  for (const job of replays) {
    const { group: g, play, base, item } = job;
    if (play.message) { outcomes[item.i] = { ...base, status: 'failed', failed: true, message: play.message }; continue; }
    job.row = withReplay(job.row, play, g.allowance);
    const count = milestonesOf(g, job.traceText);
    if (play.finished) { job.row.milestones = count; g.finished.push(job); }
    else {
      job.summary = { ...attemptSummary(job.traceText), milestones: count === '' ? null : Number(count) };
      // no tic rows: indexed with the error and not retried (a 0-tic demo would be retried forever)
      if (job.summary.error) {
        job.row.error = job.row.error || job.summary.error;
        outcomes[item.i] = { ...base, status: 'error', failed: false, message: job.summary.error };
      } else g.unfinished.push(job);
    }
    g.newRows.push(job.row);
  }

  // 6: classify against the merged map index (intent.csv applied), then write each map with new rows, then refresh
  // the listed maps not written yet
  const written = [];
  const toWrite = groups.filter(g => g.newRows.length);
  const done = new Set(toWrite.map(g => g.dir));
  for (const key of refresh.map(folderKey)) {
    if (!key || done.has(key) || !existsSync(join(cfg.runsDir, ...key.split('/'), 'index.csv'))) continue;
    done.add(key);
    toWrite.push(mapGroup({ dir: key, demos: [] }, cfg, warnings));
  }
  for (const g of toWrite) {
    const intentRows = readCsvFile(join(cfg.runsDir, ...g.dir.split('/'), 'intent.csv'));
    // retraced demos: their new rows replace the old ones (a failed replay added no row, so its old row stays)
    const fresh = new Set(g.newRows.map(identityOf));
    const applied = applyIntent(mergeIndex(g.index.filter(r => !fresh.has(identityOf(r))), g.newRows), intentRows);
    // the map's impossible kills and secrets: finished rows are judged again from the analysis flags in their run.json
    const mapDir = join(cfg.runsDir, ...g.dir.split('/'));
    const analysisOf = r => {
      try { return JSON.parse(readFileSync(join(mapDir, 'runs', runFolderName(r.time, r.file, r.owner), 'run.json'), 'utf8')).analysis ?? null; } catch { return null; }
    };
    applied.index = recomputeSatisfied(applied.index, g.allowance, analysisOf);
    for (const w of applied.warnings) warnings.push(`${g.dir}/intent.csv: ${w}`);
    // BL18: complevel per map folder, the WAD's COMPLVL lump (read from this batch's first demo's footer WADs) first
    g.merged = complevelCheck(applied.index, groupLump(g, cfg));
    // BL19 AC10: an owner whose view names clash is refused; each of its error-free rows gets the clash as its error
    g.clashes = ownerClashes(g.merged.map(ownerOf), lastSegment(g.dir));
    g.merged = g.merged.map(r => g.clashes.has(ownerOf(r)) && r.error === '' ? { ...r, error: g.clashes.get(ownerOf(r)) } : r);
    const byKey = new Map(g.merged.map(r => [identityOf(r), r]));
    for (const job of [...g.finished, ...g.unfinished]) job.row = byKey.get(identityOf(job.row)) ?? job.row;
    // a refused player's replayed demos get no run folder and no attempt: their outcome is the error
    const refused = job => g.clashes.has(ownerOf(job.row));
    for (const job of [...g.finished, ...g.unfinished].filter(refused)) {
      outcomes[job.item.i] = { ...job.base, status: 'error', failed: false, message: job.row.error };
    }
    g.finished = g.finished.filter(job => !refused(job));
    g.unfinished = g.unfinished.filter(job => !refused(job));
    const ref = folderReference(g.merged);
    const mismatch = row => { const m = mismatchOf(row, ref); return m ? { mismatch: m } : {}; };
    // every unfinished demo goes into attempts.csv; 'attempt' only from its intended view's cutoff on (an unknown
    // intent has no view, so it is always an attempt, counted nowhere). Each owner's attempt takes that owner's cutoff.
    for (const job of g.unfinished) {
      const { row, summary, base, item } = job;
      // every owner's attempt: writeMap puts it in that owner's attempts file (the owner is not an ATTEMPT_COLUMNS column)
      const owner = ownerOf(row);
      g.attempts.push({ owner, row: attemptRow(row, summary) });
      const tics = Number(row.tics);
      const attempt = row.intended === '?'
        || (row.tics !== '' && tics >= attemptCutoff(g.merged, g.viewOf(row.intended, owner).view, owner));
      job.keepTrace = attempt;
      outcomes[item.i] = attempt
        ? { ...base, status: 'attempt', failed: false, intended: row.intended, ...summary, ...mismatch(row) }
        : { ...base, status: 'short', failed: false, time: formatTics(tics), ...mismatch(row) };
    }
    // newPb: views whose PB changed to a demo of this batch (compared by file: two names may share a SHA1);
    // intended view first, then view code order. Per owner: a player's PB is the PB of the player's own view
    // (BL19 AC10), so it names that view (player4m); the user's names the map's views.
    const pbs = [];   // [owner, code, file key]
    for (const o of ownersOf(g)) {
      if (o !== '' && !g.merged.some(r => ownerOf(r) === o && r.error === '')) continue;
      for (const code of mapViews(g.merged, o)) {
        const { view } = g.viewOf(code, o);
        const before = pickPb(g.index, view, o), after = pickPb(g.merged, view, o);
        if (after.pb && (!before.pb || demoKey(after.file) !== demoKey(before.file))) pbs.push([o, code, demoKey(after.file)]);
      }
    }
    for (const { row, play, base, item } of g.finished) {
      const owner = ownerOf(row);
      const hits = pbs.filter(([o, , file]) => o === owner && file === demoKey(row.file)).map(([, c]) => c)
        .sort((a, b) => (b === row.intended) - (a === row.intended) || rank(a) - rank(b));
      outcomes[item.i] = {
        ...base, status: 'finished', failed: false, time: play.time, timeTics: play.timeTics, category: play.category,
        intended: row.intended, counts: VIEW_CODES.filter(c => countsFor(row, c)),
        newPb: hits.map(c => viewName(g, c, owner)), run: `runs/${runFolderName(play.time, row.file, row.owner)}`, sha1: row.sha1,
        ...mismatch(row),
      };
    }
    writeMap(g, cfg, { traceBuild, timeZone });
    written.push(g.dir);
  }

  return { outcomes, maps: written, failed: outcomes.some(o => o.failed), warnings };
}
