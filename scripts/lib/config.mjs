// External locations (dsda-doom exes, WADs, demos, data dir) with DRA_* environment overrides.
// Read at call time so tests (and sandboxes) can repoint config without re-importing modules.
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
// the user's dsda-doom folder: read-only source of WADs and demos (never replayed with, never written)
export const USER_RELEASE = 'C:\\Users\\phili\\source\\repos\\dsda-doom\\build\\Release';

// the analyzer's fork (submodule build): replays use it unless DRA_DSDA_EXE says otherwise
const FORK_EXE = join(repo, 'dsda-doom', 'build', 'Release', 'dsda-doom.exe');

const DEFAULTS = {
  dataDir: join(repo, 'data'),
  dsdaExe: FORK_EXE,
  traceExe: FORK_EXE,
  wadDir: join(USER_RELEASE, 'wads'),
  demoDir: join(USER_RELEASE, 'demos'),
};
const ENV = { dataDir: 'DRA_DATA_DIR', dsdaExe: 'DRA_DSDA_EXE', traceExe: 'DRA_TRACE_EXE',
  wadDir: 'DRA_WAD_DIR', demoDir: 'DRA_DEMO_DIR' };

// Returns { dataDir, dsdaExe, traceExe, wadDir, demoDir, runsDir, gameDir, profileDir }; an unset or empty DRA_* means
// default. Under dataDir: runs/<wad>/ run data per WAD, game/ game data per source (doom2/ ...), profile/ player data;
// wads.json (the WAD registry) and reports/ stay at the top.
export function getConfig() {
  const cfg = Object.fromEntries(Object.entries(DEFAULTS).map(([k, def]) => [k, process.env[ENV[k]] || def]));
  return { ...cfg, runsDir: join(cfg.dataDir, 'runs'), gameDir: join(cfg.dataDir, 'game'), profileDir: join(cfg.dataDir, 'profile') };
}
