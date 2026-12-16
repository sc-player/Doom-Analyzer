// Map-level demo index with categories as views (pure functions: no fs, no clock, no env).
// A map folder (data/runs/strg/strg04/) holds every demo of the map; a view is one category of it, e.g.
// data/runs/strg/strg04/strg04m/ (see docs/data-layout.html).
import { createHash } from 'node:crypto';
import { parseDemo, parseCmdline, parseHeader, findEndMarker, formatTics } from './demo.mjs';
import { identifyWad } from './wads-registry.mjs';

// DSDA base categories (docs/data-layout.html). Type modifiers (x, c, tu …) are not supported yet.
export const CATEGORIES = {
  '': { name: 'UV Speed', skill: 4 }, m: { name: 'UV Max', skill: 4 }, f: { name: 'UV Fast', skill: 4 },
  r: { name: 'UV Respawn', skill: 4 }, t: { name: 'UV Tyson', skill: 4 }, p: { name: 'Pacifist', skill: 4 },
  n: { name: 'NM Speed', skill: 5 }, s: { name: 'NM 100S', skill: 5 }, o: { name: 'NoMo', skill: 4 },
  os: { name: 'NoMo 100S', skill: 4 }, str: { name: 'Stroller', skill: 4 },
};

export const INDEX_COLUMNS = ['file', 'owner', 'intended', 'source', 'sha1', 'recorded', 'wad', 'map', 'complevel', 'tics', 'finished',
  'time', 'timeTics', 'kills', 'items', 'secrets', 'category', 'satisfied', 'error', 'check', 'milestones'];

// view category.json keys, in the order they are written
export const CATEGORY_KEYS = ['name', 'wad', 'mapFolder', 'map', 'category', 'categoryName', 'skill', 'source',
  'attemptMinTics'];

const ATTEMPT_MIN_TICS = 350; // cap of the automatic attempt cutoff (10 s)
const baseName = p => String(p).split(/[\\/]/).pop();
const isCategory = code => typeof code === 'string' && Object.hasOwn(CATEGORIES, code);

// Lower-case stem of a file name, stem or path ('.lmp' stripped, the name otherwise as written).
const fileStem = stemOrFile => baseName(stemOrFile).replace(/\.lmp$/i, '').toLowerCase();

// Intended category code of a demo from its name: the letters after the map number (two digits or ExMy) at the end
// of the part before the first '-' ('strg04m-00189' → 'm', 'strg04' → ''). null when there is no map number or the
// letters are not a DSDA code (type modifiers, the legacy 'col').
export function intendedCode(name) {
  const part = fileStem(name).split('-')[0];
  const m = /(?:\d\d|e\dm\d)([a-z]*)$/.exec(part);
  return m && isCategory(m[1]) ? m[1] : null;
}

// MAP04 → '04', E1M1 → 'e1m1' (the part after the WAD id in a map folder name)
const mapSuffix = map => /^MAP(\d+)$/i.test(map) ? map.slice(3) : map.toLowerCase();

// A path outside the demo dir is kept absolute (drive letter, or a leading '/' or '\'): it never has an owner.
const isAbsolutePath = path => /^([a-z]:)?[\\/]/i.test(String(path ?? ''));

// Map key of a demo folder relative to the demo dir: lower case, '/' separators, no leading or trailing '/'
// ('Strg\Strg04\' → 'strg/strg04'). '' for no folder.
export const folderKey = folder => String(folder ?? '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').toLowerCase();

// Owner of a demo from its path (relative to the demo dir, '/' or '\' separators). A demo under <map>/others/<player>/
// belongs to <player> (lower case, [a-z0-9-]+); its key is the folder before the nearest 'others' segment. A demo with no
// 'others' has owner '' and key = its folder. The owner folder must sit directly after 'others' and the demo directly
// inside it: an owner folder outside the charset, 'others' with no folder after it (the file name is never the owner), or
// a demo nested below the owner folder gives { error } and no key. -> { key, owner } | { error }
export function splitOwner(path) {
  const parts = String(path ?? '').replace(/\\/g, '/').split('/').filter(Boolean);
  const file = parts.length - 1;
  const at = parts.slice(0, file).findLastIndex(part => part.toLowerCase() === 'others');
  if (at < 0) return { key: folderKey(parts.slice(0, file).join('/')), owner: '' };
  if (at === file - 1) return { error: `no owner folder after others in ${path}` };
  const name = parts[at + 1];
  const owner = name.toLowerCase();
  if (!/^[a-z0-9-]+$/.test(owner)) return { error: `owner folder ${name} is not [a-z0-9-]+` };
  if (file !== at + 2) return { error: `demo nested below the owner folder in ${path}` };
  return { key: folderKey(parts.slice(0, at).join('/')), owner };
}

// Which map folder a demo belongs to. With a folder (relative to the demo dir) the folder is the map key; the WAD/map
// recorded in the demo are only a check (wad = the identified id, known or not). Without a folder the map comes from
// the lmp, the WAD id from the footer via the registry. The intended category code comes from the file name ('?' when
// unknown: the name never fails). retry is true only for an unknown WAD without a folder (adding it to data/wads.json
// fixes the demo); every other error is final.
export function demoTarget(fileName, buf, registry, { folder } = {}) {
  const fail = (error, retry = false) => ({ error, retry });
  const file = baseName(fileName);
  const intended = intendedCode(file) ?? '?';
  const d = parseDemo(buf);
  if (d.error) return fail(d.error);
  if (!d.cmdline) return fail('no dsda-doom footer (cannot tell the WAD)');
  const { iwad, files } = parseCmdline(d.cmdline);
  const w = identifyWad({ iwad, pwads: files }, registry);
  if (!w.id) return fail('footer names no WAD');
  // folder = the demo's path relative to the demo dir (file name included); the owner folder is not part of the map key
  const split = splitOwner(folder ?? '');
  if (split.error) return fail(split.error);
  const key = split.key;
  if (key) {
    return { wad: w.id.toLowerCase(), mapFolder: key.split('/').pop(), map: d.map, intended, stem: fileStem(file), dir: key };
  }
  if (!w.known) return fail(`unknown WAD ${w.id} (add it to data/wads.json)`, true);
  // folder names are always lower case (registry ids are kept as written elsewhere)
  const wad = w.id.toLowerCase();
  const mapFolder = wad + mapSuffix(d.map);
  return { wad, mapFolder, map: d.map, intended, stem: fileStem(file), dir: `${wad}/${mapFolder}` };
}

// Split demoTarget results into groups by dir (first-seen order) and errors; items are kept as given.
function groupByDir(items) {
  const byDir = new Map(), errors = [];
  for (const it of items) {
    if (it.error) { errors.push(it); continue; }
    if (!byDir.has(it.dir)) byDir.set(it.dir, { dir: it.dir, demos: [] });
    byDir.get(it.dir).demos.push(it);
  }
  return { groups: [...byDir.values()], errors };
}

// One group per map folder.
export const groupByMap = groupByDir;

// Default view category.json for a map and a code (other keys are ignored).
// attemptMinTics null = automatic cutoff (attemptCutoff); a number written by the user overrides it.
// source = the map key (dir) when given, else '<wad>/<mapFolder>'.
export function defaultCategory({ wad, mapFolder, map, code, dir, owner = '' }) {
  if (!isCategory(code)) return { error: `unsupported category '${code}'` };
  return {
    name: (owner || mapFolder) + code, wad, mapFolder, map, category: code, categoryName: CATEGORIES[code].name,
    skill: CATEGORIES[code].skill, source: dir ?? `${wad}/${mapFolder}`, attemptMinTics: null,
  };
}


// The demo files of a map folder (BL12): every name ending in .lmp, any case, as written; no subfolders.
export function folderDemos(names) {
  return names.filter(n => /.lmp$/i.test(n));
}

// The demo files update reads (BL19 AC9): the map folder's own .lmp files, then the .lmp files directly in the
// others/ folder (strays, reported for processDemos to refuse), then each direct child folder's .lmp files (one
// level). With rel (a player folder, e.g. 'others/alpha') only that folder's files. list(rel) returns [{ name, file }]
// for a folder under the map folder ('' = the map folder); paths come back relative to the map folder, '/' separators.
export function mapDemoFiles(list, rel = '') {
  const join2 = (a, b) => (a ? `${a}/${b}` : b);
  const lmps = folder => folderDemos(list(folder).filter(e => e.file).map(e => e.name)).map(n => join2(folder, n));
  if (rel) return lmps(rel);
  const out = lmps('');
  for (const o of list('').filter(e => !e.file && e.name.toLowerCase() === 'others').map(e => e.name)) {
    out.push(...lmps(o));
    for (const c of list(o).filter(e => !e.file)) out.push(...lmps(join2(o, c.name)));
  }
  return out;
}

const str = v => v == null ? '' : String(v);

// index.csv row for a demo file, before replay. Every value is a string so rows survive a CSV round trip.
// file keeps the name as written; intended is the code from the file name ('?' when unknown); wad/map are the WAD id
// and map recorded in the demo, as given ('' when they could not be read); complevel is the level the demo was recorded at
// (a Boom/MBF header's, else the footer -complevel, else the vanilla level; '' when unknown; per demo, user 2026-12-06).
export function indexRow({ path, buf, mtime, wad = '', map = '', check = '' }) {
  const file = baseName(path);
  const d = parseDemo(buf);
  const row = Object.fromEntries(INDEX_COLUMNS.map(c => [c, '']));
  // owner: from a demo-dir-relative path only; an absolute path (a demo outside the demo dir) has no owner
  const owner = isAbsolutePath(path) ? '' : splitOwner(path).owner ?? '';
  return Object.assign(row, {
    file, owner, intended: intendedCode(file) ?? '?', source: path, sha1: createHash('sha1').update(buf).digest('hex'),
    recorded: mtime.toISOString(), wad: str(wad), map: str(map), complevel: str(d.complevel), tics: str(d.tics), error: d.error || '',
    check: str(check),
  });
}

const REPLAY_COLUMNS = ['finished', 'time', 'timeTics', 'kills', 'items', 'secrets', 'category'];

// Copy of row with the playDemo result filled in; satisfied = the lettered codes a finished run satisfies
// (from play.analysis and the level totals in play.kills / play.secrets), joined with ';'.
export function withReplay(row, play, allowance = NO_ALLOWANCE) {
  const out = { ...row };
  for (const c of REPLAY_COLUMNS) out[c] = str(play[c]);
  // dsda-doom's -analysis label means nothing for a run that did not finish
  if (!play.finished) out.category = '';
  out.satisfied = play.finished ? satisfiedCategories(play.analysis, play, allowance).join(';') : '';
  // BL18: a finished run that does not satisfy the lettered category its name gives (UV Speed and unknown codes: none;
  // a replay without dsda-doom's analysis can't tell)
  if (play.finished && play.analysis && row.intended && row.intended !== '?' && !out.satisfied.split(';').includes(row.intended)) {
    out.check = addCheck(row.check, categoryNote(row.intended, out.satisfied));
  }
  return out;
}

const addCheck = (check, note) => [check, note].filter(Boolean).join('; ');

const CATEGORY_NOTE = 'category: the finished run does not satisfy ';
const categoryNote = (intended, satisfied) => `${CATEGORY_NOTE}${intended} (satisfied: ${satisfied || 'none'})`;

// R8: check with its category note recomputed for the row's (new) intended code.
function recheckCategory(row) {
  const parts = str(row.check).split('; ').filter(Boolean);
  const kept = parts.filter(p => !p.startsWith(CATEGORY_NOTE));
  const hadNote = kept.length !== parts.length;
  const satisfied = str(row.satisfied);
  const i = row.intended;
  if (str(row.finished) === 'true' && i && i !== '?' && !satisfied.split(';').includes(i) && (satisfied !== '' || hadNote)) {
    kept.push(categoryNote(i, satisfied));
  }
  return kept.join('; ');
}

// BL18 (user, 2026-12-06): what a demo's names say against what the demo records, from the widest setting down:
// complevel (complevelCheck, per map folder), WAD, map, category. The file name and the folders on its path can name a
// WAD (a registry id, a WAD file name or an alias) and a map (a map number ending the file name's first part, or the map
// folder's name); the file name names a category. A WAD or map that differs from the demo is an error: the demo is
// indexed with it and not replayed. A category that doesn't fit the header is a flag. Names that say nothing (no map
// number, not a WAD's name) are not checked. The folder means the map folder (the segments before 'others'); the owner
// folder names nothing. -> { error: string | null, flags: [string] }
const NAME_MAP = /^(.*?)(\d\d|e\dm\d)([a-z]*)$/i;
const mapOfNumber = n => (/^\d\d$/.test(n) ? `MAP${n}` : n.toUpperCase());
export function demoChecks(fileName, buf, registry, { folder } = {}) {
  const d = parseDemo(buf), h = parseHeader(buf);
  if (d.error || !d.cmdline || !h) return { error: null, flags: [] };
  const { iwad, files } = parseCmdline(d.cmdline);
  const w = identifyWad({ iwad, pwads: files }, registry);
  const wadOf = name => {
    const b = String(name).toLowerCase().replace(/\.wad$/, '');
    return registry.entries.find(e => e.id.toLowerCase() === b)?.id ?? registry.owner.get(b) ?? null;
  };
  const stem = fileStem(fileName), first = stem.split('-')[0];
  // BL19 AC4: the map folder's segments are those before the nearest 'others' (the owner folder is never a claim);
  // with no 'others' every segment is the map folder's, as before
  const folderSegments = folderKey(folder).split('/').filter(Boolean);
  const at = folderSegments.findLastIndex(s => s === 'others');
  const segments = at < 0 ? folderSegments : folderSegments.slice(0, at);
  const problems = [];
  // WAD: the file name's prefix (before its map number) and every folder that is a WAD's name
  // a map number counts only when the letters after it are a category code or none (30uv is D2ALL: 30 maps, UV)
  const fm0 = NAME_MAP.exec(first);
  const fm = fm0 && (fm0[3] === '' || isCategory(fm0[3].toLowerCase())) ? fm0 : null;
  const wadClaims = [...(fm && fm[1] ? [[`file name ${baseName(fileName).replace(/\.lmp$/i, '')}`, wadOf(fm[1])]] : []),
    ...segments.map(s => [`folder ${s}`, wadOf(s)])].filter(([, id]) => id);
  // only against a known WAD: an unregistered one may be another version of the named WAD (BB4 names those)
  for (const [where, id] of wadClaims) if (w.known && w.id && id.toLowerCase() !== w.id.toLowerCase()) problems.push(`${where} says ${id}, but the demo's footer names ${w.id}`);
  // map: the file name's map number and the map folder's (its last folder, unless that is a WAD's name); a MAPxx name
  // is compared with a MAPxx demo and an ExMy name with an ExMy demo
  const mapClaims = [];
  if (fm) mapClaims.push([`file name ${baseName(fileName).replace(/\.lmp$/i, '')}`, mapOfNumber(fm[2])]);
  const last = segments.at(-1);
  const lm = last && !wadOf(last) ? NAME_MAP.exec(last) : null;
  if (lm && !lm[3]) mapClaims.push([`folder ${last}`, mapOfNumber(lm[2])]);
  const form = m => (/^MAP/.test(m) ? 'map' : 'exmy');
  for (const [where, m] of mapClaims) if (form(m) === form(d.map) && m !== d.map.toUpperCase()) problems.push(`${where} says ${m}, but the demo is on ${d.map}`);
  // category: skill, players and the nomonsters / fast / respawn settings (vanilla header, else the footer's command line)
  const flags = [];
  const code = intendedCode(fileName);
  if (code != null && Object.hasOwn(CATEGORIES, code)) {
    const args = new Set(String(d.cmdline).split(/\s+/).map(t => t.toLowerCase()));
    const on = k => (h[k] !== undefined && h[k] !== null ? !!h[k] : args.has(`-${k}`));
    const want = CATEGORIES[code].skill === 5 ? 'NM' : 'UV';
    if (d.skill !== want) flags.push(`category: ${code} needs ${want}, the demo is ${d.skill}`);
    if (d.players !== 1) flags.push(`category: ${code} is single player, the demo has ${d.players} players`);
    const needs = { nomonsters: code === 'o' || code === 'os', fast: code === 'f', respawn: code === 'r' };
    for (const [k, need] of Object.entries(needs)) {
      if (need && !on(k)) flags.push(`category: ${code} needs -${k}`);
      if (!need && on(k)) flags.push(`category: ${code} must not use -${k}`);
    }
  }
  return { error: problems.length ? problems.join('; ') : null, flags };
}

// BL18: complevel, per map folder. The expected complevel is the WAD's COMPLVL lump's (lump: a number, or null), else the
// one most of the rows were recorded at (none on a tie). Rows at another complevel get a complevel note in check (an
// earlier complevel note is replaced, so rerunning never repeats it); rows without a complevel are left alone.
export function complevelCheck(rows, lump = null) {
  let expected = lump, by = `the WAD's COMPLVL: ${lump}`;
  // the user's rows decide when they have a unique majority (BL19 AC10); else every row
  const majority = rs => {
    const n = new Map();
    for (const r of rs) if (r.complevel !== '' && r.complevel != null) n.set(String(r.complevel), (n.get(String(r.complevel)) ?? 0) + 1);
    const top = [...n].sort((a, b) => b[1] - a[1]);
    return top.length && (top.length === 1 || top[0][1] > top[1][1]) ? top[0][0] : null;
  };
  if (expected == null) {
    const m = majority(rows.filter(r => str(r.owner) === '')) ?? majority(rows);
    if (m != null) { expected = m; by = `most demos here: ${expected}`; }
  }
  return rows.map(r => {
    const rest = String(r.check ?? '').split('; ').filter(x => x && !x.startsWith('complevel '));
    const off = expected != null && r.complevel !== '' && r.complevel != null && String(r.complevel) !== String(expected);
    return { ...r, check: [...rest, ...(off ? [`complevel ${r.complevel} (${by})`] : [])].join('; ') };
  });
}


// The file name's key: its lower-case base name ('a.lmp' and 'A.LMP' are the same file). Not a demo's identity
// (two owners can have one file name): see identityOf.
export const demoKey = file => baseName(file).toLowerCase();
// Identity of a demo: its owner ('' for the user's demos) and its lower-case base name. Two players may own demos
// with one file name; the user's and a player's demo with one file name are two demos.
export const identityOf = row => `${str(row.owner)}/${demoKey(row.file)}`;
const cmpStr = (a, b) => a < b ? -1 : a > b ? 1 : 0;
// recorded time (ISO strings), then file as written
export const recordedOrder = (a, b) => cmpStr(str(a.recorded), str(b.recorded)) || cmpStr(str(a.file), str(b.file));

// The folder's reference recorded WAD/map: the most common (wad, map) among error-free rows that have both; a tie
// goes to the pair recorded earliest. null when no row qualifies. Does not mutate.
// The user's rows first (BL19 AC10): a unique reference among them wins; else the reference of every row.
export function folderReference(rows) {
  return referenceOf(rows.filter(r => str(r.owner) === '')) ?? referenceOf(rows);
}

function referenceOf(rows) {
  const pairs = new Map();
  for (const r of rows) {
    if (r.error !== '' || !r.wad || !r.map) continue;
    const k = JSON.stringify([r.wad, r.map]);
    const p = pairs.get(k) ?? { wad: r.wad, map: r.map, n: 0, first: str(r.recorded) };
    p.n++;
    if (str(r.recorded) < p.first) p.first = str(r.recorded);
    pairs.set(k, p);
  }
  const best = [...pairs.values()]
    .sort((a, b) => b.n - a.n || cmpStr(a.first, b.first) || cmpStr(a.wad, b.wad) || cmpStr(a.map, b.map))[0];
  return best ? { wad: best.wad, map: best.map } : null;
}

// Report text when an error-free row was recorded on another WAD/map than its folder's reference, else ''.
export function mismatchOf(row, reference) {
  if (!reference || row.error !== '' || !row.wad || !row.map) return '';
  if (row.wad === reference.wad && row.map === reference.map) return '';
  return `recorded ${row.wad} ${row.map}; folder is ${reference.wad} ${reference.map}`;
}

// Index rows with intent.csv overrides ({ file, code } rows): every row's intended is recomputed from its file name,
// then the last valid line for each owner's file wins (code '' = UV Speed). A plain line ('strg04m-00189') names the
// user's demo; an owner-qualified line ('someplayer/strg04m-00189') names that player's demo (owner matched
// case-insensitively). A line matches a file case-insensitively, with or without '.lmp'. Returns { index, warnings };
// inputs are not mutated.
export function applyIntent(index, intentRows) {
  const override = new Map(), warnings = [];
  for (const line of intentRows) {
    const raw = str(line.file).trim(), code = str(line.code).trim().toLowerCase();
    const slash = raw.indexOf('/');
    const owner = slash < 0 ? '' : raw.slice(0, slash).trim().toLowerCase();
    const file = slash < 0 ? raw : raw.slice(slash + 1).trim();
    // a malformed owner ('/x', 'a/b/x') names no demo; checked before any lookup so it never matches by basename
    if (slash >= 0 && (owner === '' || file.includes('/'))) { warnings.push(`no demo named ${raw}`); continue; }
    const keys = new Set(index.filter(r => str(r.owner) === owner).map(r => demoKey(r.file)));
    const key = [demoKey(file), demoKey(file + '.lmp')].find(k => keys.has(k));
    if (key === undefined) { warnings.push(`no demo named ${raw}`); continue; }
    if (!isCategory(code)) { warnings.push(`unknown category code "${code}" for ${raw} (ignored)`); continue; }
    override.set(`${owner}|${key}`, code);
  }
  const out = index.map(r => {
    const k = `${str(r.owner)}|${demoKey(r.file)}`;
    const next = { ...r, intended: override.has(k) ? override.get(k) : intendedCode(r.file) ?? '?' };
    if (override.has(k)) next.check = recheckCategory(next);
    return next;
  });
  return { index: out, warnings };
}

// Index + new rows, one row per demo (an existing row wins, then the first new row with that identity), sorted by
// recorded time, then file. Inputs are not mutated.
export function mergeIndex(index, newRows) {
  const byId = new Map();
  for (const r of [...index, ...newRows]) if (!byId.has(identityOf(r))) byId.set(identityOf(r), r);
  return [...byId.values()].sort(recordedOrder);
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
export const ATTEMPT_COLUMNS = ['file', 'intended', 'sha1', 'endTic', 'endTime', 'endSector', 'health', 'cause',
  'kills', 'items', 'secrets', 'deathTic', 'killer', 'inflictor', 'damage', 'endX', 'endY', 'deathX', 'deathY', 'milestones'];
export const RUN_KEYS = ['source', 'file', 'intended', 'sha1', 'recorded', 'time', 'timeTics', 'kills', 'items',
  'secrets', 'category', 'satisfied', 'analysis', 'port', 'traceBuild', 'tags'];
export const PROGRESS_COLUMNS = ['date', 'attempts', 'finishes', 'finishRate', 'bestTime', 'pbSoFar'];

const SUMMARY_FIELDS = ['sector', 'health', 'kills', 'items', 'secrets'];

// End state of an unfinished run from its fork -trace CSV: the last 'tic' row of a detail trace, or the event log's
// 'end' row (the last state, written when the trace closed), or failing that its last 'state' row (other event rows
// are ignored, even later ones). Columns are found by header name. endTime is the time at the end of that tic (tic + 1).
// cause: 'death' when the trace has a 'death' event (BL1; its tic, killer, inflictor and damage are returned), else
// health <= 0 on the last tic row (traces from builds before the death event), else 'reset'. Without a death event
// deathTic/killer/inflictor/damage are null. endX/endY: position on the last tic row; deathX/deathY: on the death row
// (null without one).
export function attemptSummary(traceText) {
  const lines = String(traceText).split(/\r?\n/).filter(l => l.trim() !== '');
  const cols = (lines[0] ?? '').split(',');
  const at = Object.fromEntries(['tic', 'type', ...SUMMARY_FIELDS].map(c => [c, cols.indexOf(c)]));
  const detailAt = cols.indexOf('detail');
  const num = (row, c) => (cols.indexOf(c) < 0 ? null : Number(row[cols.indexOf(c)]));
  let last = null, death = null, end = null, state = null;
  for (let i = 1; i < lines.length; i++) {
    const f = lines[i].split(',');
    if (f[at.type] === 'tic') last = f;
    else if (f[at.type] === 'end') end = f;
    else if (f[at.type] === 'state') state = f;
    else if (f[at.type] === 'death' && !death) death = f; // the first death (later rows: after a respawn)
  }
  last ??= end ?? state;
  if (!last) return { error: 'trace has no tic rows' };   // (nor an end or state row)
  const n = c => Number(last[at[c]]);
  const endTic = n('tic'), health = n('health');
  const d = death ? Object.fromEntries((death[detailAt] ?? '').split(';').filter(Boolean)
    .map(kv => { const i = kv.indexOf('='); return i < 0 ? [kv, ''] : [kv.slice(0, i), kv.slice(i + 1)]; })) : null;
  return {
    endTic, endTime: formatTics(endTic + 1), endSector: n('sector'), health,
    cause: death || health <= 0 ? 'death' : 'reset', kills: n('kills'), items: n('items'), secrets: n('secrets'),
    deathTic: death ? Number(death[at.tic]) : null, killer: d?.killer ?? null, inflictor: d?.inflictor ?? null,
    damage: d?.damage != null ? Number(d.damage) : null,
    endX: num(last, 'x'), endY: num(last, 'y'), deathX: death ? num(death, 'x') : null, deathY: death ? num(death, 'y') : null,
  };
}

const ROW_FIELDS = new Set(['file', 'intended', 'sha1']);

// attempts.csv row (all strings) from an index row and its attemptSummary.
export function attemptRow(row, summary) {
  return Object.fromEntries(ATTEMPT_COLUMNS.map(c => [c, str(ROW_FIELDS.has(c) ? row[c] : summary[c])]));
}

// The attempts file of an owner, relative to the map folder (BL19 AC8): 'attempts.csv' for the user, 'attempts/<owner>/
// attempts.csv' for a player. Forward slashes; split on '/' before joining. A bad owner is refused (as runFolderName).
export function attemptsFile(owner) {
  const o = str(owner);
  if (o === '') return 'attempts.csv';
  if (!/^[a-z0-9-]+$/.test(o)) throw new Error(`owner ${o} is not [a-z0-9-]+`);
  return `attempts/${o}/attempts.csv`;
}

// runs/ folder name: 'm:ss.cc' + demo stem → 'mmss.cc_<stem>' (time padded, never truncated). The second argument
// may be a stem, a file name or a path; the stem is the name as written, lower case, without '.lmp'.
// An owner (a player, [a-z0-9-]) goes first: '<owner>_<mmss.cc>_<stem>'. The user's runs have no owner.
export function runFolderName(time, stemOrFile, owner = '') {
  const [m, s] = String(time).split(':');
  if (owner && !/^[a-z0-9-]+$/.test(owner)) throw new Error(`owner ${owner} is not [a-z0-9-]+`);
  return `${owner ? `${owner}_` : ''}${m.padStart(2, '0')}${s.padStart(5, '0')}_${fileStem(stemOrFile)}`;
}

// The owner of a run folder name ('<owner>_mmss.cc_<stem>' or 'mmss.cc_<stem>') and its stem. null for another name.
export function parseRunFolder(name) {
  const m = /^(?:([a-z0-9-]+)_)?\d+\.\d{2}_(.+)$/.exec(String(name));
  return m ? { owner: m[1] ?? '', stem: m[2] } : null;
}

// Folders the map folder holds besides its views (a view named like one of them would be written over it).
const MAP_ENTRIES = ['attempts', 'map', 'others', 'runs'];

// Owners whose view names clash (BL19 AC10, choice 2; the name is the key, no owner wins by sort order). An owner is
// refused when one of its view names (owner + code) is a folder of the map, is one of the map's own views (the map
// folder + code), or is also a view name of another owner. A refused owner names no view. -> Map(owner → message).
// The user ('') is never refused.
export function ownerClashes(owners, mapFolder) {
  const out = new Map();
  const candidates = [...new Set(owners.map(str).filter(o => o !== ''))];
  const codes = viewCodes();
  const claimedBy = new Map();   // view name → the owners that would name it
  for (const o of candidates) for (const c of codes) claimedBy.set(o + c, [...(claimedBy.get(o + c) ?? []), o]);
  for (const o of candidates) {
    for (const c of codes) {
      const name = o + c;
      const others = claimedBy.get(name).filter(x => x !== o);
      let why = null;
      if (MAP_ENTRIES.includes(name)) why = `a folder of the map`;
      else if (name.startsWith(mapFolder) && codes.includes(name.slice(mapFolder.length))) why = `the map's own view`;
      else if (others.length) why = `also the view of owner ${others[0]}`;
      if (why) { out.set(o, `owner ${o} would name a view ${name}, ${why}`); break; }
    }
  }
  return out;
}

// run.json: standard keys in RUN_KEYS order (fresh values win over the existing file), then the existing
// file's own (user) keys in their original order. Only tags survive from the standard keys; a legacy 'number' key
// (a standard key before BL12) is dropped.
export function runJson(row, play, { traceBuild, port = '', existing } = {}) {
  const out = {
    source: row.source, file: row.file, intended: row.intended, sha1: row.sha1,
    recorded: row.recorded, time: play.time, timeTics: play.timeTics, kills: play.kills, items: play.items,
    secrets: play.secrets, category: play.category, satisfied: satisfiedOf(row),
    analysis: play.analysis ? structuredClone(play.analysis) : null, port, traceBuild,
    tags: Array.isArray(existing?.tags) ? structuredClone(existing.tags) : [],
  };
  if (row.owner) out.owner = row.owner;
  for (const [k, v] of Object.entries(existing ?? {})) if (!RUN_KEYS.includes(k) && k !== 'number' && k !== 'owner') out[k] = structuredClone(v);
  return out;
}

// ---- views (BL11): a view is one category code of a map; '' = UV Speed ----

// Codes that are never UV Speed runs (NoMo, -fast, -respawn, nightmare)
const NOT_SPEED = new Set(['o', 'os', 'f', 'r', 'n', 's']);
function satisfiedOf(row) { return str(row.satisfied).split(';').filter(Boolean); }

// Does an index row count for the view `code`? Only finished runs count. UV Speed: dsda-doom labelled the run
// (not 'Other') and it satisfied no NoMo/fast/respawn/nightmare code. Lettered codes: listed in satisfied.
export function countsFor(row, code) {
  if (row.finished !== 'true' || !viewCodes().includes(code)) return false;
  const sat = satisfiedOf(row);
  if (code === '') return row.category !== '' && row.category !== 'Other' && !sat.some(c => NOT_SPEED.has(c));
  return sat.includes(code);
}

// The map's views in view code order: every intended code, every satisfied code of a finished run, and UV Speed
// when any run counts for it; rows with an error add nothing. Unknown codes are ignored. Does not mutate the index.
export function mapViews(index, owner = '') {
  const set = new Set();
  for (const r of index) {
    if (r.error !== '' || str(r.owner) !== owner) continue;
    set.add(r.intended);
    if (r.finished === 'true') for (const c of satisfiedOf(r)) set.add(c);
    if (countsFor(r, '')) set.add('');
  }
  return viewCodes().filter(c => set.has(c));
}

// Faster first; a tie goes to the earlier recorded run, then to the file name.
const faster = (a, b) => Number(a.timeTics) - Number(b.timeTics) || recordedOrder(a, b);

// The user's runs have no owner; a player's demo is not one of them (BL19 AC5).
export const isUserRun = r => !r.owner;

// The view's PB: the fastest error-free run of the owner ('' = the user) with a time that counts for the view (any
// intent). An owner's run is never the user's PB, and a player's run is never the user's (user, 2026-12-07; BL19 AC10).
export function pickPb(index, view, owner = '') {
  const best = index.filter(r => str(r.owner) === owner && r.error === '' && r.timeTics !== '' && countsFor(r, view.category))
    .sort(faster)[0];
  if (!best) return { pb: null };
  return {
    pb: `runs/${runFolderName(best.time, best.file, str(best.owner))}`, file: best.file, sha1: best.sha1,
    time: best.time, timeTics: Number(best.timeTics),
  };
}

// Minimum length (tics) of an unfinished demo to count as an attempt of the view. A number in category.json
// (attemptMinTics) wins; else 25% of the view's PB or, without a PB, of the longest error-free demo of the owner
// intended for the view (0 when there is none), capped at 10 s. The owner's own rows only (BL19 AC10).
export function attemptCutoff(index, view, owner = '') {
  if (typeof view.attemptMinTics === 'number') return view.attemptMinTics;
  const pb = pickPb(index, view, owner);
  const reference = pb.pb !== null ? pb.timeTics : Math.max(0, ...index
    .filter(r => str(r.owner) === owner && r.intended === view.category && r.error === '' && r.tics !== '').map(r => Number(r.tics)));
  return Math.min(ATTEMPT_MIN_TICS, Math.floor(reference * 0.25));
}

// One progress.csv row per local day (in timeZone) with at least one counted run. A run counts when it has no
// error and counts for the view (a finish of any intent), or was intended for the view and finished or lasted at
// least the attempt cutoff (computed once from the whole index). finishes = runs counting for the view. Only the
// rows of the owner ('' = the user) count (BL19 AC10).
export function progressRows(index, view, { timeZone, owner = '' } = {}) {
  const code = view.category;
  const cutoff = attemptCutoff(index, view, owner);
  const day = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  // the owner's runs only: a player's demo adds no progress row to the user's view (user, 2026-12-07)
  const counted = index.filter(r => str(r.owner) === owner && r.error === '' && (countsFor(r, code) || (r.intended === code
    && (r.finished === 'true' || (r.tics !== '' && Number(r.tics) >= cutoff)))));
  const byDate = new Map();
  for (const r of counted) {
    const d = day.format(new Date(r.recorded));
    if (!byDate.has(d)) byDate.set(d, []);
    byDate.get(d).push(r);
  }
  let pb = null;
  return [...byDate.keys()].sort().map(date => {
    const dayRows = byDate.get(date);
    const finishes = dayRows.filter(r => countsFor(r, code));
    const best = finishes.filter(r => r.timeTics !== '').sort(faster)[0];
    if (best && (!pb || faster(best, pb) < 0)) pb = best;
    return {
      date, attempts: String(dayRows.length), finishes: String(finishes.length),
      finishRate: (finishes.length / dayRows.length).toFixed(3), bestTime: best ? best.time : '', pbSoFar: pb ? pb.time : '',
    };
  });
}

// '  (recorded as <X>, counts as <Y>)' when a finished run does not count for its intended code;
// '  (intended unknown, counts as <Y>)' always for an unknown intent ('?').
function countsNote(o) {
  const unknown = o.intended === '?';
  if (!unknown && (!Array.isArray(o.counts) || o.counts.includes(o.intended))) return '';
  const counts = Array.isArray(o.counts) ? o.counts : [];
  const letters = counts.filter(c => c !== '');
  const as = letters.length ? letters.join(', ') : counts.includes('') ? 'speed only' : 'nothing';
  return `  (${unknown ? 'intended unknown' : `recorded as ${o.intended === '' ? 'speed' : o.intended}`}, counts as ${as})`;
}

// One console line per demo: '<base name>  <text>'. Newlines inside messages become spaces.
export function reportLine(outcome) {
  const o = outcome;
  const texts = {
    finished: () => `finished ${o.time}${countsNote(o)}`
      + (Array.isArray(o.newPb) && o.newPb.length ? `  NEW PB: ${o.newPb.join(', ')}` : ''),
    attempt: () => `attempt  ended ${o.endTime}  sector ${o.endSector}  hp ${o.health}  ${o.cause}`
      + (o.intended === '?' ? '  (intended unknown: not counted)' : ''),
    short: () => `short ${o.time}`,
    indexed: () => 'already indexed',
    recording: () => 'still recording',
    incomplete: () => 'incomplete (no end marker yet; picked up on a later run)',
    error: () => `error: ${o.message}`,
    failed: () => `replay failed: ${o.message}`,
  };
  const text = (Object.hasOwn(texts, o.status) ? texts[o.status]() : str(o.status))
    + (typeof o.mismatch === 'string' && o.mismatch ? `  (${o.mismatch})` : '');
  // a player's demo is named with its owner: 'someplayer/strg04m-00189.lmp'
  return `${o.owner ? `${o.owner}/` : ''}${baseName(o.file)}  ${text}`.replace(/\r\n|[\r\n]/g, ' ');
}

// ---- satisfied categories (BL11) ----

// Lettered DSDA codes in index order. UV Speed has no letter and is never listed: see countsFor(row, '').
export const CODE_ORDER = ['m', 't', 'str', 'p', 'f', 'r', 'o', 'os', 'n', 's'];
// View code order: UV Speed first, then the lettered codes (a function: CODE_ORDER is defined after its users).
function viewCodes() { return ['', ...CODE_ORDER]; }
const LABEL_CODE = { 'UV Max': 'm', 'UV Tyson': 't', Stroller: 'str', Pacifist: 'p', 'UV Fast': 'f', 'UV Respawn': 'r',
  NoMo: 'o', 'NoMo 100S': 'os', 'NM Speed': 'n', 'NM 100S': 's' };
const total = v => {
  if (typeof v === 'number') return v;
  const m = /\/\s*(\d+)/.exec(String(v ?? ''));
  return m ? Number(m[1]) : 0;
};
// '<got>/<total>' -> [got, total], null when it is not that
const gotOf = v => { const m = /^\s*(\d+)\s*\/\s*(\d+)/.exec(String(v ?? '')); return m ? [Number(m[1]), Number(m[2])] : null; };
const NO_ALLOWANCE = { kills: 0, secrets: 0, monsters: [] };
const isOther = f => f.category === 'Other' || !!(f.turbo || f.coop_spawns || f.solo_net || f.reborn);

// Every lettered category a run satisfies, from dsda-doom's analysis.txt flags (parseAnalysis) and the level totals
// ({ kills, secrets } as '<got>/<total>' or numbers). Mirrors dsda/analysis.c dsda_DetectCategory without its early
// returns, so a run counts for all categories it satisfies. any_secrets, any_counted_monsters and any_monsters are
// printed by the trace fork since BL1 and used as printed; each one missing (analysis from an older build) is
// approximated: any secrets = secret total > 0, any counted monsters = kill total > 0, any monsters = any counted
// monsters (under-counts maps whose only monsters are uncounted; the printed label's own code is always added).
// allowance ({ kills, secrets } from the map's unreachable.json, see parseUnreachable): that many kills and secrets
// the map makes impossible, so a max-style run may miss them (user, 2026-12-16); the engine's flags count them as missed.
export function satisfiedCategories(flags, totals = {}, allowance = NO_ALLOWANCE) {
  if (!flags || !Object.keys(flags).length || isOther(flags)) return [];
  const f = flags, set = new Set();
  const printed = (k, fallback) => (f[k] === undefined || f[k] === '' ? fallback : !!Number(f[k]));
  const anySecrets = printed('any_secrets', total(totals?.secrets) > 0);
  const anyCounted = printed('any_counted_monsters', total(totals?.kills) > 0);
  const anyMonsters = printed('any_monsters', anyCounted);
  const missed0 = Number(f.missed_monsters) <= allowance.kills;
  // all secrets the map allows: the engine's 100s flag, or all but the impossible ones (counts from '<got>/<total>')
  const secrets = gotOf(totals?.secrets), kills = gotOf(totals?.kills);
  const secretsOk = !!f['100s'] || (allowance.secrets > 0 && secrets !== null && secrets[0] >= secrets[1] - allowance.secrets);
  const killsOk = !!f['100k'] || (allowance.kills > 0 && kills !== null && kills[0] >= kills[1] - allowance.kills);
  const maxRule = missed0 && secretsOk && (anySecrets || anyCounted);
  if (f.skill === 4) {
    const mods = [f.nomonsters, f.fast, f.respawn].filter(Boolean).length;
    if (mods > 1) return [];
    if (f.nomonsters) { set.add('o'); if (anySecrets && secretsOk) set.add('os'); }
    else if (f.respawn) { if (secretsOk && killsOk && anyMonsters && (anySecrets || anyCounted)) set.add('r'); }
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
    if (anySecrets && secretsOk) set.add('s');
  } else return [];
  // label union: the engine saw values we only approximate
  const code = LABEL_CODE[f.category];
  if (code) { set.add(code); if (code === 'str') set.add('p'); }
  return CODE_ORDER.filter(c => set.has(c));
}

// A map's unreachable.json (user, 2026-12-16): the kills and secrets the map itself makes impossible (Holy Hell MAP01: 24
// barons in closets the mapper sealed, and a secret only MAP02 and MAP05 reach). { kills, secrets, monsters, note }:
// counts, the THINGS lump ids of the impossible monsters (a record; the count is what the check uses) and a note.
// null (no file) is no allowance. A file with problems gives no allowance, so a broken file never passes a run.
// -> { allowance: { kills, secrets, monsters }, problems: [string] }
export const UNREACHABLE_KEYS = ['kills', 'secrets', 'monsters', 'note'];
export function parseUnreachable(obj) {
  const none = { allowance: { ...NO_ALLOWANCE, monsters: [] }, problems: [] };
  if (obj === null || obj === undefined) return none;
  if (typeof obj !== 'object' || Array.isArray(obj)) return { ...none, problems: ['must be a JSON object'] };
  const problems = [];
  for (const k of Object.keys(obj)) if (!UNREACHABLE_KEYS.includes(k)) problems.push(`unknown key "${k}"`);
  const count = k => {
    if (obj[k] === undefined) return null;
    if (Number.isInteger(obj[k]) && obj[k] >= 0) return obj[k];
    problems.push(`${k} must be a whole number >= 0 (got ${JSON.stringify(obj[k])})`);
    return null;
  };
  let kills = count('kills');
  const secrets = count('secrets');
  let monsters = [];
  if (obj.monsters !== undefined) {
    if (Array.isArray(obj.monsters) && obj.monsters.every(x => Number.isInteger(x) && x >= 0)) monsters = [...obj.monsters];
    else problems.push('monsters must be whole thing ids (a list of numbers >= 0)');
  }
  if (monsters.length) {
    if (kills === null) kills = monsters.length;
    else if (kills !== monsters.length) problems.push(`kills ${kills} but ${monsters.length} monsters listed`);
  }
  if (problems.length) return { ...none, problems };
  return { allowance: { kills: kills ?? 0, secrets: secrets ?? 0, monsters }, problems };
}

// The index rows with satisfied (and the category note of check) recomputed for the map's allowance, from each finished
// row's stored analysis flags (analysisOf(row), run.json's analysis; null = none stored, the row is kept). With no
// allowance the rows come back as they are (the same array). Inputs are not mutated.
export function recomputeSatisfied(index, allowance, analysisOf) {
  if (!allowance || (allowance.kills === 0 && allowance.secrets === 0)) return index;
  return index.map(r => {
    if (str(r.finished) !== 'true') return r;
    const flags = analysisOf(r);
    if (!flags) return r;
    const next = { ...r, satisfied: satisfiedCategories(flags, { kills: r.kills, secrets: r.secrets }, allowance).join(';') };
    next.check = recheckCategory(next);
    return next.satisfied === r.satisfied && next.check === r.check ? r : next;
  });
}

// Problems of a view's category.json for the view code (one readable string each; [] when valid). Missing keys are
// allowed (a missing attemptMinTics = automatic); only the code, unknown keys and attemptMinTics are checked.
export function checkCategory(obj, code) {
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) return ['must be a JSON object'];
  const out = [];
  if (obj.category !== code) out.push(`category must be "${code}" (got ${JSON.stringify(obj.category)})`);
  for (const k of Object.keys(obj)) if (!CATEGORY_KEYS.includes(k)) out.push(`unknown key "${k}"`);
  const t = obj.attemptMinTics;
  if (t !== undefined && t !== null && !(Number.isInteger(t) && t >= 0)) {
    out.push(`attemptMinTics must be null or a whole number >= 0 (got ${JSON.stringify(t)})`);
  }
  return out;
}
