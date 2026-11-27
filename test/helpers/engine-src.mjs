// Real engine tables from the dsda-doom submodule source (read only, never written).
// Shared by the DEHACKED / thing-table unit tests.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as lib from '../../scripts/lib/wad/engine-info.mjs';

export const SRC = fileURLToPath(new URL('../../dsda-doom/prboom2/src/', import.meta.url));
export const MISSING = 'dsda-doom submodule not checked out (git submodule update --init)';

let cached = null;

// -> { engine: { entries, flags, states }, spriteNames }. Callers must not mutate the result.
export function realEngine() {
  if (cached) return cached;
  const infoPath = join(SRC, 'info.c');
  const mobjPath = join(SRC, 'p_mobj.h');
  if (!existsSync(infoPath) || !existsSync(mobjPath)) throw new Error(MISSING);
  const info = readFileSync(infoPath, 'latin1');
  const mobj = readFileSync(mobjPath, 'latin1');
  const engine = lib.parseMobjInfo(info, lib.parseMobjFlags(mobj));
  cached = { engine, spriteNames: lib.parseSpriteNames(info) };
  return cached;
}

const sourceCache = new Map();

// Raw text of SRC/<file> (latin1). Throws MISSING if the submodule (or file) is absent.
export function engineSource(file) {
  if (sourceCache.has(file)) return sourceCache.get(file);
  const path = join(SRC, file);
  if (!existsSync(path)) throw new Error(MISSING);
  const text = readFileSync(path, 'latin1');
  sourceCache.set(file, text);
  return text;
}

// Every `#define NAME <int>` (hex 0x.. or decimal) in SRC/<file>, as numbers. Other defines are skipped.
export function engineDefines(file) {
  const out = {};
  const re = /^[ \t]*#define[ \t]+([A-Za-z_]\w*)[ \t]+(0[xX][0-9A-Fa-f]+|\d+)[uUlL]*[ \t]*(?:\/\/.*|\/\*.*)?$/gm;
  for (const m of engineSource(file).matchAll(re)) out[m[1]] = Number(m[2]);
  return out;
}
