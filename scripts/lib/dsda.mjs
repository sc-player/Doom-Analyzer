// Running dsda-doom headless: replay a demo, collect levelstat / analysis / trace output.
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, existsSync, rmSync, copyFileSync } from 'node:fs';
import { join, resolve, basename, isAbsolute } from 'node:path';
import { tmpdir } from 'node:os';

import { parseCmdline, parseLevelstat, parseAnalysis, parseFooter, parseHeader, findEndMarker, parseDemo } from './demo.mjs';
import { getConfig } from './config.mjs';

// Deprecated view over getConfig() kept for output/analysis/ one-off scripts.
export const PATHS = {
  get userExe() { return getConfig().dsdaExe; },
  get userWadDir() { return getConfig().wadDir; },
  get traceExe() { return getConfig().traceExe; },
  get dataDir() { return getConfig().dataDir; },
};

// Case-insensitive lookup of a WAD by name across directories.
export function resolveWad(name, dirs) {
  if (isAbsolute(name) && existsSync(name)) return name;
  const leaf = basename(name).toLowerCase();
  for (const dir of dirs) {
    if (!dir || !existsSync(dir)) continue;
    const hit = readdirSync(dir).find(f => f.toLowerCase() === leaf);
    if (hit) return join(dir, hit);
  }
  throw new Error(`WAD not found: ${name} (looked in ${dirs.filter(Boolean).join(', ')})`);
}

// IWAD/PWAD/DEH from the demo's own footer CMDLINE.
export function footerWads(demoBuf) {
  const h = parseHeader(demoBuf);
  if (!h) return null;
  const end = findEndMarker(demoBuf, h);
  if (end < 0) return null;
  const f = parseFooter(demoBuf, end + 1);
  return f.cmdline ? parseCmdline(f.cmdline) : null;
}

// How to launch an exe setting: a .mjs/.js script runs under the current node (used by the
// test stub); anything else is spawned directly. No shell, no command-string parsing.
export function exeCommand(exe, args) {
  return /\.(mjs|js)$/i.test(exe)
    ? { command: process.execPath, args: [exe, ...args] }
    : { command: exe, args };
}

function run(exe, args, cwd, timeoutMs) {
  return new Promise((resolvePromise) => {
    const cmd = exeCommand(exe, args);
    let child;
    try {
      child = spawn(cmd.command, cmd.args, { cwd, windowsHide: true });
    } catch (err) {
      // spawn can throw synchronously (e.g. EFTYPE/ENOENT on Windows); report it like 'error'.
      resolvePromise({ code: -1, stdout: '', stderr: String(err) });
      return;
    }
    let stdout = '', stderr = '';
    child.stdout.on('data', d => { stdout += d; });
    child.stderr.on('data', d => { stderr += d; });
    const timer = setTimeout(() => { child.kill(); stderr += `\ntimeout after ${timeoutMs / 1000}s`; }, timeoutMs);
    child.on('close', code => { clearTimeout(timer); resolvePromise({ code, stdout, stderr }); });
    child.on('error', err => { clearTimeout(timer); resolvePromise({ code: -1, stdout, stderr: String(err) }); });
  });
}

// dsda-doom arguments for one headless replay (iwad/pwads/deh already resolved to paths).
// Config, data and save all live in the replay's work folder, so a replay never writes next to
// the exe and parallel replays never share files.
// trace: the event log (-trace trace.csv); traceDetail: the detail trace, a row per tic with movement and inputs too
// (-trace_detail trace-detail.csv), written by the same replay (user, 2026-12-06: both always; which is read is the choice).
export function replayArgs({ demo, iwad, pwads = [], deh = [], workDir, trace = false, traceDetail = false }) {
  const args = ['-iwad', iwad];
  if (pwads?.length) args.push('-file', ...pwads);
  if (deh?.length) args.push('-deh', ...deh);
  args.push('-config', join(workDir, 'dsda-doom.cfg'), '-data', join(workDir, 'data'),
    '-save', join(workDir, 'save'));
  args.push('-fastdemo', demo, '-nodraw', '-nosound', '-nomusic', '-levelstat', '-analysis');
  if (trace) args.push('-trace', 'trace.csv');
  if (traceDetail) args.push('-trace_detail', 'trace-detail.csv');
  return args;
}

// BB3: the replay time limit for a demo of this many tics: 120 s at least, else 60 s plus 10 ms a tic (a fixed limit killed
// long demos in a parallel batch). Unknown length = the floor.
export const replayTimeoutMs = (tics) => Math.max(120000, 60000 + 10 * (Number.isFinite(tics) ? tics : 0));

// Replays one demo. opts: { exe, wadDirs, iwad, pwads, traceTo, traceDetailTo, timeoutMs, keepWorkDir }
// Returns { file, finished, map, time, timeTics, kills, items, secrets, category, message, trace? }
export async function playDemo(demoPath, opts = {}) {
  const cfg = getConfig();
  const exe = opts.exe || cfg.dsdaExe;
  const wadDirs = opts.wadDirs || [cfg.wadDir];
  const path = resolve(demoPath);
  const r = { file: basename(path), finished: false, map: '', time: '', timeTics: null,
    kills: '', items: '', secrets: '', category: '', analysis: null, message: '' };
  const work = mkdtempSync(join(tmpdir(), 'dra-play-'));
  try {
    let iwad = opts.iwad, pwads = opts.pwads, deh = [];
    if (!iwad) {
      const fw = footerWads(readFileSync(path));
      if (!fw || !fw.iwad) throw new Error('no footer CMDLINE; pass iwad/pwads explicitly');
      iwad = fw.iwad; pwads = pwads || fw.files; deh = fw.deh;
    }
    const args = replayArgs({
      demo: path,
      iwad: resolveWad(iwad, wadDirs),
      pwads: (pwads || []).map(w => resolveWad(w, wadDirs)),
      deh: (deh || []).map(w => resolveWad(w, wadDirs)),
      workDir: work,
      trace: !!opts.traceTo,
      traceDetail: !!opts.traceDetailTo,
    });
    mkdirSync(join(work, 'data'), { recursive: true });
    mkdirSync(join(work, 'save'), { recursive: true });

    const res = await run(exe, args, work, opts.timeoutMs || replayTimeoutMs(parseDemo(readFileSync(path)).tics));
    const ls = join(work, 'levelstat.txt');
    if (existsSync(ls)) {
      const st = parseLevelstat(readFileSync(ls, 'latin1'));
      if (st) Object.assign(r, st, { finished: true });
      else r.message = 'unparsed levelstat';
    }
    const an = join(work, 'analysis.txt');
    if (existsSync(an)) {
      r.analysis = parseAnalysis(readFileSync(an, 'latin1')); // all flags, for satisfiedCategories
      r.category = r.analysis.category || '';
    }
    if (opts.traceTo) {
      const tr = join(work, 'trace.csv');
      if (existsSync(tr)) { copyFileSync(tr, opts.traceTo); r.trace = opts.traceTo; }
      // after a non-zero exit, the exit message (below) says more than 'no trace written'
      else if (res.code === 0) r.message ||= 'no trace written (is this the trace build?)';
    }
    if (opts.traceDetailTo) {
      const td = join(work, 'trace-detail.csv');
      if (existsSync(td)) { copyFileSync(td, opts.traceDetailTo); r.traceDetail = opts.traceDetailTo; }
    }
    if (res.code !== 0 && !r.message) r.message = `exit ${res.code}: ${res.stderr.trim().slice(0, 300)}`;
  } catch (e) {
    r.message = e.message;
  } finally {
    if (!opts.keepWorkDir) rmSync(work, { recursive: true, force: true });
  }
  return r;
}

// Runs fn over items with at most `jobs` in flight; preserves input order in the result.
export async function mapPool(items, jobs, fn, onDone) {
  const out = new Array(items.length);
  let next = 0, done = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
      onDone?.(++done, items.length, out[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(jobs, items.length)) }, worker));
  return out;
}
