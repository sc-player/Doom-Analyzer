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
