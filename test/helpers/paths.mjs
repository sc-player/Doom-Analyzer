// Integration test helper: real locations (fork exe, the user's WADs and demos), skip-unless-present,
// a sandbox spec for real runs, the renamed-WAD footer check and a read-only mtime snapshot of the
// user's dsda-doom config/data. The user's folder is only ever read (stat/readdir/readFile).
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { getConfig, USER_RELEASE } from '../../scripts/lib/config.mjs';
import { footerWads } from '../../scripts/lib/dsda.mjs';
import { withSandbox } from './sandbox.mjs';

const WADS_JSON = fileURLToPath(new URL('../../data/wads.json', import.meta.url));

// Fixed strg04m demos with their triage values (checked 2026-11-26).
export const STRG04M_KNOWN = [
  { file: 'strg04m-00002.lmp', number: 2, tics: 191, time: '0:05.46' },
  { file: 'strg04m-00100.lmp', number: 100, tics: 4158, time: '1:58.80' },
  { file: 'strg04m-00189.lmp', number: 189, tics: 13331, time: '6:20.89' },
  { file: 'strg04m-00257.lmp', number: 257, tics: 3249, time: '1:32.83' },
  { file: 'strg04m-00500.lmp', number: 500, tics: 7874, time: '3:44.97' },
  { file: 'strg04m-00688.lmp', number: 688, tics: 19508, time: '9:17.37' },
];

// Renamed WADs (matched case-insensitively on the leaf name). Original names such as
// MSCP_v1a.wad or SODfinal.wad are not excluded.
export const EXCLUDED_FOOTER_WADS = ['sod.wad', 'mscp.wad'];

// Real locations, read from getConfig() at call time so DRA_* overrides apply.
export function realPaths() {
  const { dsdaExe, wadDir, demoDir } = getConfig();
  const strg04Dir = join(demoDir, 'strg', 'strg04');
  return {
    exe: dsdaExe,
    wadDir,
    demoDir,
    strg04Dir,
    userDsdaDir: dirname(wadDir),
    wad(name) {
      const leaf = name.toLowerCase();
      const hit = existsSync(wadDir) ? readdirSync(wadDir).find((f) => f.toLowerCase() === leaf) : undefined;
      return join(wadDir, hit ?? name);
    },
    demo(file) {
      return join(strg04Dir, file);
    },
  };
}

// Skips t (one t.skip call naming every missing 'what: path') and returns false unless every
// entry exists; returns true otherwise.
export function skipUnless(t, entries) {
  const missing = entries.filter((e) => !existsSync(e.path));
  if (missing.length === 0) return true;
  t.skip(`missing ${missing.map((e) => `${e.what}: ${e.path}`).join(', ')}`);
  return false;
}

export function need({ exe, iwad, pwad, demos = [], dirs = [] } = {}) {
  const out = [];
  if (exe) out.push({ what: 'dsda-doom exe', path: exe });
  if (iwad) out.push({ what: `IWAD ${basename(iwad)}`, path: iwad });
  if (pwad) out.push({ what: `PWAD ${basename(pwad)}`, path: pwad });
  for (const d of demos) out.push({ what: `demo ${basename(d)}`, path: d });
  for (const d of dirs) out.push({ what: 'dir', path: d });
  return out;
}

// The footer -file name that is a renamed WAD (as written), or null.
export function excludedFooterWad(buf) {
  const w = footerWads(buf);
  if (!w) return null;
  return w.files.find((f) => EXCLUDED_FOOTER_WADS.includes(basename(f.replace(/\\/g, '/')).toLowerCase())) ?? null;
}

// Sandbox spec for real runs: the fork exe (replay and trace), the user's WAD and demo dirs, and the sandbox's own data
// dir holding a copy of the tracked wads.json. realPaths() is read before the sandbox exists.
export function realSandboxSpec() {
  const p = realPaths();
  return {
    dsdaExe: p.exe,
    traceExe: getConfig().traceExe,
    env: { DRA_WAD_DIR: p.wadDir, DRA_DEMO_DIR: p.demoDir },
    data: { 'wads.json': readFileSync(WADS_JSON, 'utf8') },
  };
}

export function realSandbox(t) {
  return withSandbox(t, realSandboxSpec());
}

// The user's dsda-doom folders: the fixed user Release folder (never derived from DRA_* settings) plus the
// folder above the configured wad dir, if different.
export function userDsdaDirs() {
  const dirs = [USER_RELEASE, dirname(getConfig().wadDir)];
  return dirs.filter((d, i) => dirs.findIndex((x) => norm(x) === norm(d)) === i);
}

const norm = (p) => resolve(p).toLowerCase().replace(/[\\/]+$/, '') + sep;

// True if path is inside one of the user's dsda-doom folders (case-insensitive, whole folder names).
export function insideUserDsda(path) {
  return userDsdaDirs().some((d) => norm(path).startsWith(norm(d)));
}

// path -> mtimeMs over each dir's top-level entries (a file written next to an exe shows up), its
// dsda-doom.cfg (null if absent) and everything under its dsda_doom_data.
export function snapshotUserDsda(dirs) {
  const snap = {};
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const abs = join(dir, e.name);
      snap[abs] = statSync(abs).mtimeMs;
      if (e.isDirectory()) walk(abs);
    }
  };
  for (const dir of dirs) {
    if (existsSync(dir)) for (const e of readdirSync(dir)) snap[join(dir, e)] = statSync(join(dir, e)).mtimeMs;
    const cfg = join(dir, 'dsda-doom.cfg');
    snap[cfg] = existsSync(cfg) ? statSync(cfg).mtimeMs : null;
    const data = join(dir, 'dsda_doom_data');
    if (existsSync(data)) {
      snap[data] = statSync(data).mtimeMs;
      walk(data);
    }
  }
  return snap;
}
