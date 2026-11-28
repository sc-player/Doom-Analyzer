// Category folders and their demo index (pure functions: no fs, no clock, no env).
// A category is one <wad><map#><code> folder, e.g. data/strg/strg04/strg04m/ (see docs/data-layout.html).
import { createHash } from 'node:crypto';
import { parseDemo, parseCmdline, demoCategory, demoNumber, parseHeader, findEndMarker, formatTics } from './demo.mjs';
import { identifyWad } from './wads-registry.mjs';

// DSDA base categories (docs/data-layout.html). Type modifiers (x, c, tu …) are not supported yet.
export const CATEGORIES = {
  '': { name: 'UV Speed', skill: 4 }, m: { name: 'UV Max', skill: 4 }, f: { name: 'UV Fast', skill: 4 },
  r: { name: 'UV Respawn', skill: 4 }, t: { name: 'UV Tyson', skill: 4 }, p: { name: 'Pacifist', skill: 4 },
  n: { name: 'NM Speed', skill: 5 }, s: { name: 'NM 100S', skill: 5 }, o: { name: 'NoMo', skill: 4 },
  os: { name: 'NoMo 100S', skill: 4 }, str: { name: 'Stroller', skill: 4 }, col: { name: 'Collector', skill: 4 },
};

export const INDEX_COLUMNS = ['number', 'source', 'sha1', 'recorded', 'tics', 'finished', 'time', 'timeTics',
  'kills', 'items', 'secrets', 'category', 'error'];

// category.json keys, in the order they are written
export const CATEGORY_KEYS = ['name', 'wad', 'mapFolder', 'map', 'category', 'categoryName', 'skill',
  'source', 'pattern', 'attemptMinTics'];

const ATTEMPT_MIN_TICS = 350;
const baseName = p => String(p).split(/[\\/]/).pop();
const isCategory = code => typeof code === 'string' && Object.hasOwn(CATEGORIES, code);

// MAP04 → '04', E1M1 → 'e1m1' (the part after the WAD id in a map folder name)
const mapSuffix = map => /^MAP(\d+)$/i.test(map) ? map.slice(3) : map.toLowerCase();

// Which category folder a demo belongs to. The map comes from the lmp (not the file name), the WAD id from the
// footer via the registry; the category code from the file name. retry is true only for an unknown WAD (adding
// it to data/wads.json fixes the demo); every other error is final.
export function demoTarget(fileName, buf, registry) {
  const fail = (error, retry = false) => ({ error, retry });
  const file = baseName(fileName);
  const number = demoNumber(file);
  if (number === null) return fail(`no demo number in file name ${file}`);
  const code = demoCategory(file);
  if (!isCategory(code)) return fail(`unsupported category in file name ${file}`);
  const d = parseDemo(buf);
  if (d.error) return fail(d.error);
  if (!d.cmdline) return fail('no dsda-doom footer (cannot tell the WAD)');
  const { iwad, files } = parseCmdline(d.cmdline);
  const w = identifyWad({ iwad, pwads: files }, registry);
  if (!w.id) return fail('footer names no WAD');
  if (!w.known) return fail(`unknown WAD ${w.id} (add it to data/wads.json)`, true);
  // folder names are always lower case (registry ids are kept as written elsewhere)
  const wad = w.id.toLowerCase();
  const mapFolder = wad + mapSuffix(d.map);
  const name = mapFolder + code;
  return { number, wad, mapFolder, map: d.map, code, name, dir: `${wad}/${mapFolder}/${name}` };
}

// Split demoTarget results into category groups (first-seen order) and errors; items are kept as given.
export function groupByCategory(items) {
  const byDir = new Map(), errors = [];
  for (const it of items) {
    if (it.error) { errors.push(it); continue; }
    if (!byDir.has(it.dir)) byDir.set(it.dir, { dir: it.dir, demos: [] });
    byDir.get(it.dir).demos.push(it);
  }
  return { groups: [...byDir.values()], errors };
}

// Candidate { wad, mapFolder, map, code } splits of a category name such as 'strg04m' or 'doome1m1m':
// the code is the trailing letters, the rest ends in two digits (MAPxx) or e<d>m<d> (ExMy).
function splitName(name) {
  const m = /^(.*?)([a-z]*)$/i.exec(name);
  const rest = m[1], code = m[2].toLowerCase();
  const out = [];
  const exmy = /^(.+)(e(\d)m(\d))$/i.exec(rest);
  if (exmy) out.push({ wad: exmy[1], mapFolder: rest, map: `E${exmy[3]}M${exmy[4]}`, code });
  const mapxx = /^(.+)(\d\d)$/.exec(rest);
  if (mapxx) out.push({ wad: mapxx[1], mapFolder: rest, map: `MAP${mapxx[2]}`, code });
  return out;
}

function categoryJson({ wad, mapFolder, map, code }) {
  if (!isCategory(code)) return { error: `unsupported category '${code}'` };
  const name = mapFolder + code;
  return {
    name, wad, mapFolder, map, category: code, categoryName: CATEGORIES[code].name, skill: CATEGORIES[code].skill,
    source: `${wad}/${mapFolder}`, pattern: `${name}-*.lmp`, attemptMinTics: ATTEMPT_MIN_TICS,
  };
}

// Default category.json, from a demoTarget result or from a name ('strg04m'). For a name, the WAD id is
// ambiguous (scythe201 = scythe2 + 01), so each split is checked with folderExists('<wad>/<mapFolder>').
export function defaultCategory(target, { folderExists } = {}) {
  if (typeof target !== 'string') return categoryJson(target);
  target = target.toLowerCase(); // category names and folders are always lower case
  const cands = splitName(target);
  if (!cands.length) return { error: `cannot read a map number from '${target}'` };
  if (!isCategory(cands[0].code)) return { error: `unsupported category '${cands[0].code}' in '${target}'` };
  const tried = [];
  for (const c of cands) {
    const rel = `${c.wad}/${c.mapFolder}`;
    tried.push(rel);
    if (folderExists?.(rel)) return categoryJson(c);
  }
  return { error: `no demo folder for '${target}' (tried ${tried.join(', ')})` };
}

// Glob with '*' only → case-insensitive anchored regex
const globRe = glob => new RegExp(`^${glob.split('*').map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 'i');

// The category's demo files (relative to the demo dir, '/' separators) from the base names in its source folder
// and in <source>/Success/<name>/. Sorted by demo number, source copy before Success copy; unnumbered last.
export function categoryDemos(category, { source = [], success = [] } = {}) {
  const re = globRe(category.pattern);
  const keep = f => re.test(f) && demoCategory(f) === category.category;
  const items = [
    ...source.filter(keep).map(f => ({ f, rank: 0, path: `${category.source}/${f}` })),
    ...success.filter(keep).map(f => ({ f, rank: 1, path: `${category.source}/Success/${category.name}/${f}` })),
  ].map(it => ({ ...it, n: demoNumber(it.f) }));
  const cmp = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  items.sort((a, b) => {
    if (a.n === null || b.n === null) return (a.n === null) - (b.n === null) || cmp(a.f, b.f) || a.rank - b.rank;
    return a.n - b.n || a.rank - b.rank || cmp(a.f, b.f);
  });
  return items.map(it => it.path);
}

const str = v => v == null ? '' : String(v);

// index.csv row for a demo file, before replay. Every value is a string so rows survive a CSV round trip.
export function indexRow({ path, buf, mtime }) {
  const number = demoNumber(baseName(path));
  const d = parseDemo(buf);
  const row = Object.fromEntries(INDEX_COLUMNS.map(c => [c, '']));
  return Object.assign(row, {
    number: str(number), source: path, sha1: createHash('sha1').update(buf).digest('hex'),
    recorded: mtime.toISOString(), tics: str(d.tics),
    error: d.error || (number === null ? 'no demo number in file name' : ''),
  });
}

const REPLAY_COLUMNS = ['finished', 'time', 'timeTics', 'kills', 'items', 'secrets', 'category'];

// Copy of row with the playDemo result filled in.
export function withReplay(row, play) {
  const out = { ...row };
  for (const c of REPLAY_COLUMNS) out[c] = str(play[c]);
  // dsda-doom's -analysis label means nothing for a run that did not finish
  if (!play.finished) out.category = '';
  return out;
}

// Candidates whose SHA1 is not indexed yet (first of any repeated SHA1 only), in input order.
export function newDemos(candidates, index) {
  const seen = new Set(index.map(r => r.sha1));
  return candidates.filter(r => !seen.has(r.sha1) && seen.add(r.sha1));
}

// Index + new rows, one row per SHA1 (an existing row wins), sorted by number then source; unnumbered last.
export function mergeIndex(index, newRows) {
  const bySha = new Map();
  for (const r of [...index, ...newRows]) if (!bySha.has(r.sha1)) bySha.set(r.sha1, r);
  const none = r => r.number === '';
  return [...bySha.values()].sort((a, b) =>
    none(a) - none(b) || (none(a) ? 0 : Number(a.number) - Number(b.number))
    || (a.source < b.source ? -1 : a.source > b.source ? 1 : 0));
}

// True while dsda-doom is probably still writing the demo: modified within graceMs and no end marker yet.
// A file shorter than a vanilla header (13 bytes) has not got its header yet and counts as open.
export function stillRecording({ buf, mtimeMs, now, graceMs = 60000 }) {
  if (now - mtimeMs >= graceMs) return false;
  if (buf.length < 13) return true;
  const h = parseHeader(buf);
  return !!h && findEndMarker(buf, h) === -1;
}

// attempts/attempts.csv columns, run.json key order, analysis/progress.csv columns
export const ATTEMPT_COLUMNS = ['number', 'sha1', 'endTic', 'endTime', 'endSector', 'health', 'cause',
  'kills', 'items', 'secrets'];
export const RUN_KEYS = ['source', 'number', 'sha1', 'recorded', 'time', 'timeTics', 'kills', 'items',
  'secrets', 'category', 'port', 'traceBuild', 'tags'];
export const PROGRESS_COLUMNS = ['date', 'attempts', 'finishes', 'finishRate', 'bestTime', 'pbSoFar'];

const SUMMARY_FIELDS = ['sector', 'health', 'kills', 'items', 'secrets'];

// End state of an unfinished run from its fork -trace CSV: the last 'tic' row (event rows are ignored, even
// later ones). Columns are found by header name. endTime is the time at the end of that tic (tic + 1).
export function attemptSummary(traceText) {
  const lines = String(traceText).split(/\r?\n/).filter(l => l.trim() !== '');
  const cols = (lines[0] ?? '').split(',');
  const at = Object.fromEntries(['tic', 'type', ...SUMMARY_FIELDS].map(c => [c, cols.indexOf(c)]));
  let last = null;
  for (let i = 1; i < lines.length; i++) {
    const f = lines[i].split(',');
    if (f[at.type] === 'tic') last = f;
  }
  if (!last) return { error: 'trace has no tic rows' };
  const n = c => Number(last[at[c]]);
  const endTic = n('tic'), health = n('health');
  return {
    endTic, endTime: formatTics(endTic + 1), endSector: n('sector'), health,
    cause: health <= 0 ? 'death' : 'reset', kills: n('kills'), items: n('items'), secrets: n('secrets'),
  };
}

// attempts.csv row (all strings) from an index row and its attemptSummary.
export function attemptRow(row, summary) {
  return Object.fromEntries(ATTEMPT_COLUMNS.map(c =>
    [c, c === 'number' || c === 'sha1' ? str(row[c]) : str(summary[c])]));
}

// runs/ folder name: 'm:ss.cc' + number → 'mmss.cc_nnnnn' (padded, never truncated).
export function runFolderName(time, number) {
  const [m, s] = String(time).split(':');
  return `${m.padStart(2, '0')}${s.padStart(5, '0')}_${String(Number(number)).padStart(5, '0')}`;
}

// run.json: standard keys in RUN_KEYS order (fresh values win over the existing file), then the existing
// file's own (user) keys in their original order. Only tags survive from the standard keys.
export function runJson(row, play, { traceBuild, port = '', existing } = {}) {
  const out = {
    source: row.source, number: Number(row.number), sha1: row.sha1, recorded: row.recorded,
    time: play.time, timeTics: play.timeTics, kills: play.kills, items: play.items, secrets: play.secrets,
    category: play.category, port, traceBuild,
    tags: Array.isArray(existing?.tags) ? structuredClone(existing.tags) : [],
  };
  for (const [k, v] of Object.entries(existing ?? {})) if (!RUN_KEYS.includes(k)) out[k] = structuredClone(v);
  return out;
}

// Finished runs of the category's own name with a time (a UV Speed finish is not a UV Max run).
const isFinish = (r, category) => r.finished === 'true' && r.category === category.categoryName && r.timeTics !== '';
// Faster first; a tie goes to the lower demo number.
const faster = (a, b) => Number(a.timeTics) - Number(b.timeTics) || Number(a.number) - Number(b.number);

export function pickPb(rows, category) {
  const best = rows.filter(r => isFinish(r, category)).sort(faster)[0];
  if (!best) return { pb: null };
  return {
    pb: `runs/${runFolderName(best.time, best.number)}`, number: Number(best.number), sha1: best.sha1,
    time: best.time, timeTics: Number(best.timeTics),
  };
}

// One progress.csv row per local day (in timeZone) with at least one counted run. A run counts when it has no
// error and finished or lasted at least attemptMinTics. finishes = category finishes only (approval decision).
export function progressRows(rows, category, { timeZone } = {}) {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const counted = rows.filter(r => r.error === ''
    && (r.finished === 'true' || (r.tics !== '' && Number(r.tics) >= category.attemptMinTics)));
  const byDate = new Map();
  for (const r of counted) {
    const d = day.format(new Date(r.recorded));
    if (!byDate.has(d)) byDate.set(d, []);
    byDate.get(d).push(r);
  }
  let pb = null;
  return [...byDate.keys()].sort().map(date => {
    const dayRows = byDate.get(date);
    const finishes = dayRows.filter(r => isFinish(r, category));
    const best = finishes.sort(faster)[0];
    if (best && (!pb || faster(best, pb) < 0)) pb = best;
    return {
      date, attempts: String(dayRows.length), finishes: String(finishes.length),
      finishRate: (finishes.length / dayRows.length).toFixed(3), bestTime: best ? best.time : '', pbSoFar: pb ? pb.time : '',
    };
  });
}

// One console line per demo: '<base name>  <text>'. Newlines inside messages become spaces.
export function reportLine(outcome) {
  const o = outcome;
  const texts = {
    // a finish in another category than the folder's is noted (approval decision)
    finished: () => `finished ${o.time}`
      + (o.category && o.categoryName && o.category !== o.categoryName ? `  (${o.category}, not ${o.categoryName})` : '')
      + (o.newPb ? '  NEW PB' : ''),
    attempt: () => `attempt  ended ${o.endTime}  sector ${o.endSector}  hp ${o.health}  ${o.cause}`,
    short: () => `short ${o.time}`,
    indexed: () => 'already indexed',
    recording: () => 'still recording',
    incomplete: () => 'incomplete (no end marker yet; picked up on a later run)',
    error: () => `error: ${o.message}`,
    failed: () => `replay failed: ${o.message}`,
  };
  const text = Object.hasOwn(texts, o.status) ? texts[o.status]() : str(o.status);
  return `${baseName(o.file)}  ${text}`.replace(/\r\n|[\r\n]/g, ' ');
}

// ---- satisfied categories (BL11) ----

// Lettered DSDA codes in index order. UV Speed has no letter and is never listed: see countsForSpeed.
export const CODE_ORDER = ['m', 't', 'str', 'p', 'f', 'r', 'o', 'os', 'n', 's'];
const LABEL_CODE = { 'UV Max': 'm', 'UV Tyson': 't', Stroller: 'str', Pacifist: 'p', 'UV Fast': 'f', 'UV Respawn': 'r',
  NoMo: 'o', 'NoMo 100S': 'os', 'NM Speed': 'n', 'NM 100S': 's' };
const total = v => {
  if (typeof v === 'number') return v;
  const m = /\/\s*(\d+)/.exec(String(v ?? ''));
  return m ? Number(m[1]) : 0;
};
const isOther = f => f.category === 'Other' || !!(f.turbo || f.coop_spawns || f.solo_net || f.reborn);

// Every lettered category a run satisfies, from dsda-doom's analysis.txt flags (parseAnalysis) and the level totals
// ({ kills, secrets } as '<got>/<total>' or numbers). Mirrors dsda/analysis.c dsda_DetectCategory without its early
// returns, so a run counts for all categories it satisfies. Values the engine does not print are approximated:
// any secrets = secret total > 0, any counted monsters = kill total > 0, any monsters = any counted monsters (maps whose
// only monsters are uncounted are under-counted; the printed label's own code is always added to cover that).
export function satisfiedCategories(flags, totals = {}) {
  if (!flags || !Object.keys(flags).length || isOther(flags)) return [];
  const f = flags, set = new Set();
  const anySecrets = total(totals?.secrets) > 0, anyCounted = total(totals?.kills) > 0, anyMonsters = anyCounted;
  const missed0 = Number(f.missed_monsters) === 0;
  const maxRule = missed0 && !!f['100s'] && (anySecrets || anyCounted);
  if (f.skill === 4) {
    const mods = [f.nomonsters, f.fast, f.respawn].filter(Boolean).length;
    if (mods > 1) return [];
    if (f.nomonsters) { set.add('o'); if (anySecrets && f['100s']) set.add('os'); }
    else if (f.respawn) { if (f['100s'] && f['100k'] && anyMonsters && (anySecrets || anyCounted)) set.add('r'); }
    else if (f.fast) { if (maxRule) set.add('f'); }
    else {
      if (maxRule) set.add('m');
      if (missed0 && f.tyson_weapons && anyCounted) set.add('t');
      const stroller = !!f.stroller && !!f.pacifist; // the engine clears stroller when not pacifist
      if (anyMonsters && stroller) set.add('str');
      if (anyMonsters && f.pacifist) set.add('p');
    }
  } else if (f.skill === 5) {
    if (f.nomonsters) return [];
    set.add('n');
    if (anySecrets && f['100s']) set.add('s');
  } else return [];
  // label union: the engine saw values we only approximate
  const code = LABEL_CODE[f.category];
  if (code) { set.add(code); if (code === 'str') set.add('p'); }
  return CODE_ORDER.filter(c => set.has(c));
}

// UV Speed is implicit: a finished run counts for it when played on UV without -nomonsters/-fast/-respawn and not
// "Other" (whether it finished is the caller's concern).
export function countsForSpeed(flags) {
  if (!flags || !Object.keys(flags).length || isOther(flags)) return false;
  return flags.skill === 4 && !flags.nomonsters && !flags.fast && !flags.respawn;
}
