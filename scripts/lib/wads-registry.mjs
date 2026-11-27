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
    // optional complevel (a non-negative integer); an IWAD-only run is a plain entry with files: []
    let complevel = null;
    if (e && Object.hasOwn(e, 'complevel')) {
      if (!Number.isInteger(e.complevel) || e.complevel < 0)
        throw new Error(`wads registry: '${id}' has an invalid complevel ${JSON.stringify(e.complevel)} (expected an integer >= 0)`);
      complevel = e.complevel;
    }
    entries.push({ id, files: new Set(files.map(base)), aliases: new Set(aliases.map(base)), complevel });
  }
  const cosmetic = new Set();
  for (const c of raw?.cosmetic ?? []) {
    if (owner.has(base(c))) throw new Error(`wads registry: ${c} is both cosmetic and in '${owner.get(base(c))}'`);
    cosmetic.add(base(c));
  }
  return { entries, owner, cosmetic };
}

// The complevel of the registry entry with exactly this id, or null (no complevel, unknown or missing id).
export function wadComplevel(registry, id) {
  return registry.entries.find(e => e.id === id)?.complevel ?? null;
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
