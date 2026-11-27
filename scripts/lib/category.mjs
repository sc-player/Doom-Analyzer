// Category folders and their demo index (pure functions: no fs, no clock, no env).
// A category is one <wad><map#><code> folder, e.g. data/strg/strg04/strg04m/ (see docs/data-layout.html).
import { createHash } from 'node:crypto';
import { parseDemo, parseCmdline, demoCategory, demoNumber, parseHeader, findEndMarker } from './demo.mjs';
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
  const mapFolder = w.id + mapSuffix(d.map);
  const name = mapFolder + code;
  return { number, wad: w.id, mapFolder, map: d.map, code, name, dir: `${w.id}/${mapFolder}/${name}` };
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
