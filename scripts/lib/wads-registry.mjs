// WAD identity from a demo's footer -file list, via the registry in data/wads.json (pure, apart from the
// thin readRegistryFile wrapper).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { wadBase as base } from './demo.mjs';

// <dataDir>/wads.json → registry; a missing file is an empty registry, an invalid one an error naming it.
export function readRegistryFile(dataDir) {
  const p = join(dataDir, 'wads.json');
  if (!existsSync(p)) return loadRegistry({});
  try { return loadRegistry(readFileSync(p, 'utf8')); }
  catch (e) { throw new Error(`${p}: ${e.message}`); }
}

const MAP_MARKER = /^(MAP\d\d|E\dM\d)$/;
// DSDHACKED is not listed: it has 9 characters and a lump name holds at most 8.
export const GAMEPLAY_LUMPS = new Set([
  'DEHACKED', 'MAPINFO', 'UMAPINFO', 'ZMAPINFO', 'EMAPINFO', 'DMAPINFO', 'DECORATE', 'ZSCRIPT',
  'OPTIONS', 'COMPLVL', 'GAMECONF',
  'THINGS', 'LINEDEFS', 'SIDEDEFS', 'VERTEXES', 'SECTORS', 'SEGS', 'SSECTORS', 'NODES', 'TEXTMAP', 'BEHAVIOR',
]);

// True when a parsed WAD has a map or any lump that changes gameplay.
export function isGameplayWad(wad) {
  return wad.lumps.some(l => {
    const n = l.name.toUpperCase();
    return GAMEPLAY_LUMPS.has(n) || MAP_MARKER.test(n);
  });
}

// Registry from JSON text or an object: { wads: { id: { files, aliases? } }, cosmetic: [] }.
export function loadRegistry(input) {
  let raw = input;
  if (typeof input === 'string') {
    try { raw = JSON.parse(input); }
    catch (e) { throw new Error(`wads registry: invalid JSON (${e.message})`); }
  }
  const owner = new Map(); // base name -> id
  const entries = [];
  for (const [id, e] of Object.entries(raw?.wads ?? {})) {
    const files = e?.files ?? [], aliases = e?.aliases ?? [];
    for (const name of [...files, ...aliases]) {
      const b = base(name);
      if (owner.has(b) && owner.get(b) !== id)
        throw new Error(`wads registry: ${name} is listed in both '${owner.get(b)}' and '${id}'`);
      owner.set(b, id);
    }
    // identity only (user, 2026-12-06): the complevel is per demo (index.csv), not per WAD; an IWAD-only run is a plain
    // entry with files: []
    if (e && Object.hasOwn(e, 'complevel'))
      throw new Error(`wads registry: '${id}' has a complevel; the registry holds identity only (complevel is per demo, in index.csv): remove it`);
    entries.push({ id, files: new Set(files.map(base)), aliases: new Set(aliases.map(base)) });
  }
  const cosmetic = new Set();
  for (const c of raw?.cosmetic ?? []) {
    if (owner.has(base(c))) throw new Error(`wads registry: ${c} is both cosmetic and in '${owner.get(base(c))}'`);
    cosmetic.add(base(c));
  }
  return { entries, owner, cosmetic };
}

// { iwad, pwads } (footer, as written) → { id, known, cosmetic, unknownFiles }.
// inspect(file) → parsed WAD or null; only called for PWADs the registry does not list.
export function identifyWad({ iwad, pwads = [] }, registry, { inspect } = {}) {
  const cosmetic = [], unknownFiles = [], gameplay = []; // gameplay = base names, footer order
  for (const f of pwads) {
    const b = base(f);
    if (registry.cosmetic.has(b)) cosmetic.push(f);
    else if (registry.owner.has(b)) gameplay.push(b);
    else {
      const w = inspect ? inspect(f) : null;
      if (!w) { unknownFiles.push(f); gameplay.push(b); } // never guessed cosmetic
      else if (isGameplayWad(w)) gameplay.push(b);
      else cosmetic.push(f);
    }
  }
  const out = (id, known) => ({ id, known, cosmetic, unknownFiles });
  if (!gameplay.length) return iwad ? out(base(iwad), true) : out(null, false);
  const set = new Set(gameplay);
  for (const e of registry.entries) {
    if (set.size === e.files.size && [...set].every(b => e.files.has(b))) return out(e.id, true);
    if (set.size === 1 && e.aliases.has(gameplay[0])) return out(e.id, true);
  }
  return out(gameplay[0], false);
}

// Registering a WAD from its file (the WAD ingest's registry step; user, 2026-12-06): raw = the parsed data/wads.json,
// file = the WAD's file name, gameplay = isGameplayWad of it. A gameplay WAD becomes entry <file name, lower case, no
// extension> = { files: [file] }; any other WAD joins the cosmetic list. Already listed: nothing changes. A file another
// entry owns (as a file or an alias), or an id that names other files, is an error. The input is not changed.
// -> { raw, id, kind: 'gameplay' | 'cosmetic', changed }
export function registerWad(raw, { file, gameplay }) {
  const name = String(file).split(/[\\/]/).pop();
  const id = base(name);
  const reg = loadRegistry(raw);
  const owner = reg.owner.get(id);
  if (!gameplay) {
    if (reg.cosmetic.has(id)) return { raw, id, kind: 'cosmetic', changed: false };
    if (owner) throw new Error(`${name} is a file of the '${owner}' entry, not cosmetic`);
    return { raw: { ...raw, cosmetic: [...(raw.cosmetic ?? []), name] }, id, kind: 'cosmetic', changed: true };
  }
  if (owner && owner !== id) throw new Error(`${name} is already listed in the '${owner}' entry`);
  if (reg.cosmetic.has(id)) throw new Error(`${name} is listed as cosmetic`);
  const entry = raw.wads?.[id];
  if (entry) {
    if ([...(entry.files ?? []), ...(entry.aliases ?? [])].some(f => base(f) === id)) return { raw, id, kind: 'gameplay', changed: false };
    throw new Error(`the id '${id}' is taken by other files (${(entry.files ?? []).join(', ') || 'none'}); add ${name} by hand (an alias?)`);
  }
  return { raw: { ...raw, wads: { ...raw.wads, [id]: { files: [name] } } }, id, kind: 'gameplay', changed: true };
}

// data/wads.json text in its layout: one entry per line, { "files": [...], "aliases": [...] }; the cosmetic list last.
export function formatRegistry(raw) {
  const value = v => JSON.stringify(v).replace(/","/g, '", "');
  const entry = e => `{ ${Object.entries(e).map(([k, v]) => `"${k}": ${value(v)}`).join(', ')} }`;
  const rows = Object.entries(raw.wads ?? {}).map(([id, e]) => `    ${JSON.stringify(id)}: ${entry(e)}`);
  return `{\n  "wads": {\n${rows.join(',\n')}\n  },\n  "cosmetic": ${value(raw.cosmetic ?? [])}\n}\n`;
}
