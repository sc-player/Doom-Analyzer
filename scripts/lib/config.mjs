// External locations (dsda-doom exes, WADs, demos, data dir) with DRA_* environment overrides.
// Read at call time so tests (and sandboxes) can repoint config without re-importing modules.
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
// the user's own dsda-doom build (what demos are recorded with), its WADs and demos
const USER_RELEASE = 'C:\\Users\\phili\\source\\repos\\dsda-doom\\build\\Release';

const DEFAULTS = {
  dataDir: join(repo, 'data'),
  dsdaExe: join(USER_RELEASE, 'dsda-doom.exe'),
  // the analyzer's trace build (submodule)
  traceExe: join(repo, 'dsda-doom', 'build', 'Release', 'dsda-doom.exe'),
  wadDir: join(USER_RELEASE, 'wads'),
  demoDir: join(USER_RELEASE, 'demos'),
};
const ENV = { dataDir: 'DRA_DATA_DIR', dsdaExe: 'DRA_DSDA_EXE', traceExe: 'DRA_TRACE_EXE',
  wadDir: 'DRA_WAD_DIR', demoDir: 'DRA_DEMO_DIR' };

// Returns { dataDir, dsdaExe, traceExe, wadDir, demoDir }; an unset or empty DRA_* means default.
export function getConfig() {
  return Object.fromEntries(Object.entries(DEFAULTS).map(([k, def]) => [k, process.env[ENV[k]] || def]));
}
