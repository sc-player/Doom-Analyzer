// A WAD's COMPLVL lump (moved from scripts/demo.mjs for BL18: triage and processing both read it).
import { readWad } from './wad/wad.mjs';
import { resolveWad } from './dsda.mjs';

// inspect for identifyWad: the footer name's leaf, looked up in dirs; null if absent or unreadable.
// Only the leaf is passed, so an absolute footer path is never read directly.
export function wadInspector(dirs) {
  const cache = new Map();
  return f => {
    const leaf = f.split(/[\\/]/).pop();
    const key = leaf.toLowerCase();
    if (!cache.has(key)) {
      let w = null;
      try { w = readWad(resolveWad(leaf, dirs)); } catch { /* not found or not a WAD */ }
      cache.set(key, w);
    }
    return cache.get(key);
  };
}

// The complevel a WAD asks for in its COMPLVL lump, as dsda-doom reads it (dsda/settings.c): vanilla = 2 for Doom II,
// 4 for TNT and Plutonia, 3 for Doom; boom 9, mbf 11, mbf21 21. The last PWAD with the lump wins; null without one.
export function lumpComplevel(pwads, iwad, inspect) {
  let level = null;
  for (const f of pwads ?? []) {
    const w = inspect(f);
    const lump = w?.find('COMPLVL');
    if (!lump) continue;
    const v = w.text(lump).trim().toLowerCase();
    const iw = String(iwad ?? '').split(/[\\/]/).pop().toLowerCase().replace(/\.wad$/, '');
    level = v === 'vanilla' ? (iw === 'tnt' || iw === 'plutonia' ? 4 : iw.startsWith('doom2') || iw === 'freedoom2' ? 2 : 3)
      : { boom: 9, mbf: 11, mbf21: 21 }[v] ?? level;
  }
  return level;
}
