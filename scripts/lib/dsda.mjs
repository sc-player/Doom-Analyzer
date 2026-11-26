// Running dsda-doom headless: replay a demo, collect levelstat / analysis / trace output.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, existsSync, rmSync, copyFileSync } from 'node:fs';
import { join, resolve, basename, dirname, isAbsolute } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

import { parseCmdline, parseLevelstat, parseAnalysis, parseFooter, parseHeader, DEMOMARKER } from './demo.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

export const PATHS = {
  // the user's own build (what demos are recorded with)
  userExe: 'C:\\Users\\phili\\source\\repos\\dsda-doom\\build\\Release\\dsda-doom.exe',
  userWadDir: 'C:\\Users\\phili\\source\\repos\\dsda-doom\\build\\Release\\wads',
  // the analyzer's trace build (submodule)
  traceExe: join(repo, 'dsda-doom', 'build', 'Release', 'dsda-doom.exe'),
  dataDir: join(repo, 'data'),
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
  const stride = h.ticSize * Math.max(1, h.players.filter(Boolean).length);
  let p = h.headerSize;
  while (p < demoBuf.length && demoBuf[p] !== DEMOMARKER) p += stride;
  if (p >= demoBuf.length) return null;
  const f = parseFooter(demoBuf, p + 1);
  return f.cmdline ? parseCmdline(f.cmdline) : null;
}

function run(exe, args, cwd, timeoutMs) {
  return new Promise((resolvePromise) => {
    const child = spawn(exe, args, { cwd, windowsHide: true });
    let stdout = '', stderr = '';
    child.stdout.on('data', d => { stdout += d; });
    child.stderr.on('data', d => { stderr += d; });
    const timer = setTimeout(() => { child.kill(); stderr += `\ntimeout after ${timeoutMs / 1000}s`; }, timeoutMs);
    child.on('close', code => { clearTimeout(timer); resolvePromise({ code, stdout, stderr }); });
    child.on('error', err => { clearTimeout(timer); resolvePromise({ code: -1, stdout, stderr: String(err) }); });
  });
}

// Replays one demo. opts: { exe, wadDirs, iwad, pwads, traceTo, timeoutMs, keepWorkDir }
// Returns { file, finished, map, time, timeTics, kills, items, secrets, category, message, trace? }
export async function playDemo(demoPath, opts = {}) {
  const exe = opts.exe || PATHS.userExe;
  const wadDirs = opts.wadDirs || [PATHS.userWadDir];
  const path = resolve(demoPath);
  const r = { file: basename(path), finished: false, map: '', time: '', timeTics: null,
    kills: '', items: '', secrets: '', category: '', message: '' };
  const work = mkdtempSync(join(tmpdir(), 'dra-play-'));
  try {
    let iwad = opts.iwad, pwads = opts.pwads, deh = [];
    if (!iwad) {
      const fw = footerWads(readFileSync(path));
      if (!fw || !fw.iwad) throw new Error('no footer CMDLINE; pass iwad/pwads explicitly');
      iwad = fw.iwad; pwads = pwads || fw.files; deh = fw.deh;
    }
    const args = ['-iwad', resolveWad(iwad, wadDirs)];
    if (pwads?.length) args.push('-file', ...pwads.map(w => resolveWad(w, wadDirs)));
    if (deh.length) args.push('-deh', ...deh.map(w => resolveWad(w, wadDirs)));
    args.push('-fastdemo', path, '-nodraw', '-nosound', '-nomusic', '-levelstat', '-analysis');
    if (opts.traceTo) args.push('-trace', 'trace.csv');

    const res = await run(exe, args, work, opts.timeoutMs || 120000);
    const ls = join(work, 'levelstat.txt');
    if (existsSync(ls)) {
      const st = parseLevelstat(readFileSync(ls, 'latin1'));
      if (st) Object.assign(r, st, { finished: true });
      else r.message = 'unparsed levelstat';
    }
    const an = join(work, 'analysis.txt');
    if (existsSync(an)) r.category = parseAnalysis(readFileSync(an, 'latin1')).category || '';
    if (opts.traceTo) {
      const tr = join(work, 'trace.csv');
      if (existsSync(tr)) { copyFileSync(tr, opts.traceTo); r.trace = opts.traceTo; }
      else r.message ||= 'no trace written (is this the trace build?)';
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
