// Engine defaults read straight from the dsda-doom submodule source, so thing stats/flags
// always match the engine we replay demos with.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

function stripComments(s) {
  return s.replace(/\/\*[\s\S]*?\*\//g, '');
}

const readSrc = (srcDir, name) => readFileSync(join(srcDir, name), 'latin1');
const lf = text => text.replace(/\r/g, '');

// MF_* flag name → bit value (BigInt) from p_mobj.h text (LF or CRLF)
export function parseMobjFlags(text) {
  const flags = {};
  for (const m of lf(text).matchAll(/^#define\s+(MF_\w+)\s+\(?\s*(0x[0-9a-fA-F]+)ull/gm)) flags[m[1]] = BigInt(m[2]);
  return flags;
}

export const readMobjFlags = srcDir => parseMobjFlags(readSrc(srcDir, 'p_mobj.h'));

function evalFlags(expr, flags) {
  let v = 0n;
  for (const part of expr.split('|').map(s => s.trim()).filter(Boolean)) {
    if (part === '0') continue;
    if (/^0x[0-9a-f]+$/i.test(part) || /^\d+$/.test(part)) v |= BigInt(part);
    else if (flags[part] !== undefined) v |= flags[part];
  }
  return v;
}

// Doom states: state name → sprite name (via SPR_ index into sprnames).
function readStates(text) {
  const states = []; // index → { name, sprite }
  const start = text.indexOf('state_t doom_states');
  const end = text.indexOf('};', start);
  const body = text.slice(start, end);
  for (const m of body.matchAll(/\{\s*(SPR_\w+)\s*,[^}]*\}\s*,?\s*\/\/\s*(S_\w+)/g)) {
    states.push({ name: m[2], sprite: m[1].slice(4) });
  }
  return states;
}

const MOBJINFO_FIELDS = ['doomednum', 'spawnstate', 'spawnhealth', 'seestate', 'seesound',
  'reactiontime', 'attacksound', 'painstate', 'painchance', 'painsound', 'meleestate',
  'missilestate', 'deathstate', 'xdeathstate', 'deathsound', 'speed', 'radius', 'height', 'mass',
  'damage', 'activesound', 'flags', 'raisestate'];

// Sprite names in SPR_ order (index used by DEH "Sprite number") from info.c text.
export function parseSpriteNames(infoText) {
  const raw = lf(infoText);
  const start = raw.indexOf('doom_sprnames[]');
  const body = raw.slice(start, raw.indexOf('};', start));
  return [...body.matchAll(/"([A-Z0-9]{4})"/g)].map(m => m[1]);
}

export const readSpriteNames = srcDir => parseSpriteNames(readSrc(srcDir, 'info.c'));

// Doom mobjinfo table in engine order: index = MT index (DEH "Thing N" = index + 1).
// infoText = info.c text (LF or CRLF); flags = parseMobjFlags(p_mobj.h text).
export function parseMobjInfo(infoText, flags) {
  const raw = lf(infoText);
  const states = readStates(raw);
  const stateIndex = new Map(states.map((s, i) => [s.name, i]));

  const start = raw.indexOf('mobjinfo_t doom_mobjinfo');
  const end = raw.indexOf('\n};', start);
  const body = raw.slice(start, end);
  const entries = [];
  // each entry: "{   // MT_NAME" followed by "value, // field" lines
  for (const block of body.split(/\n\s*\{\s*\/\/\s*/).slice(1)) {
    const mt = block.match(/^(MT_\w+)/);
    if (!mt) continue;
    // fields are positional, one per line: value before the first "//", trailing comma dropped
    const values = block.split('\n').slice(1)
      .map(l => stripComments(l).replace(/\/\/.*$/, '').trim().replace(/,$/, '').trim())
      .filter(v => v && v !== '}' && v !== '},');
    const fields = {};
    MOBJINFO_FIELDS.forEach((f, i) => { fields[f] = values[i]; });
    const num = v => {
      if (v === undefined) return 0;
      const f = v.match(/^(-?\d+)\s*\*\s*FRACUNIT$/);
      if (f) return Number(f[1]);
      return /^-?\d+$/.test(v) ? Number(v) : 0;
    };
    const spawn = fields.spawnstate;
    const st = stateIndex.has(spawn) ? stateIndex.get(spawn) : null;
    entries.push({
      mt: mt[1],
      doomednum: num(fields.doomednum),
      health: num(fields.spawnhealth),
      speed: num(fields.speed),
      radius: num(fields.radius),
      height: num(fields.height),
      mass: num(fields.mass),
      painchance: num(fields.painchance),
      flags: evalFlags(fields.flags || '0', flags),
      spawnstate: st,
      sprite: st != null ? states[st].sprite : null,
    });
  }
  return { entries, flags, states };
}

export const readMobjInfo = srcDir => parseMobjInfo(readSrc(srcDir, 'info.c'), readMobjFlags(srcDir));
