// Minimal DEHACKED reader: Thing and Frame blocks (enough to get thing stats, flags,
// spawn sprite and the patch author's thing names). Applies on top of engine defaults.

const THING_FIELDS = {
  'id #': 'doomednum',
  'hit points': 'health',
  'speed': 'speed',
  'width': 'radius',
  'height': 'height',
  'mass': 'mass',
  'pain chance': 'painchance',
  'bits': 'flags',
  'initial frame': 'spawnstate',
};

// Integer value as the engine reads it (M_StrToInt, m_misc.c): leading 0x hex, 0 octal or decimal;
// trailing text ignored; anything else is 0.
export function dehInt(text) {
  const s = String(text);
  let m;
  if ((m = /^\s*0[xX]([0-9a-fA-F]+)/.exec(s))) return parseInt(m[1], 16);
  if ((m = /^\s*0([0-7]+)/.exec(s))) return parseInt(m[1], 8);
  if ((m = /^\s*([+-]?\d+)/.exec(s))) return parseInt(m[1], 10);
  return 0;
}

export function parseDehacked(text) {
  const things = new Map(); // DEH thing number (1-based) → { name, fields }
  const frames = new Map(); // state index → { sprite }
  let cur = null;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    // only a line starting with # is a comment ("ID # = 3001" is a field)
    if (!line || line.startsWith('#')) continue;
    let m;
    // headers: the engine reads "%s %i" and ignores the rest (e.g. "Thing 12 (Imp) # faster"); a "key = value"
    // line is never a header
    const header = !line.includes('=');
    if (header && (m = line.match(/^Thing\s+(\d+)\b\s*(?:\(([^)]*)\))?/i))) {
      cur = { kind: 'thing', n: Number(m[1]) };
      things.set(cur.n, { name: m[2] ? m[2].trim() : null, fields: {} });
      continue;
    }
    if (header && (m = line.match(/^Frame\s+(\d+)\b/i))) {
      cur = { kind: 'frame', n: Number(m[1]) };
      frames.set(cur.n, frames.get(cur.n) || {});
      continue;
    }
    // a "key = value" line is a field ("Sprite number = 42"), never a block header ("Sprite 3")
    if (!line.includes('=') && /^(Pointer|Sound|Ammo|Weapon|Cheat|Misc|Text|Sprite|Patch|Doom)\b|^\[/i.test(line)) {
      cur = null;
      continue;
    }
    if (!cur || !(m = line.match(/^([^=]+?)\s*=\s*(.*)$/))) continue;
    const key = m[1].toLowerCase(), value = m[2].trim();
    if (cur.kind === 'thing' && THING_FIELDS[key]) things.get(cur.n).fields[THING_FIELDS[key]] = value;
    if (cur.kind === 'frame' && key === 'sprite number') frames.get(cur.n).sprite = dehInt(value);
  }
  return { things, frames };
}

// Applies a parsed patch to a copy of engine.entries: the engine defaults, or the result of an earlier
// applyDehacked (patches accumulate: names, fields and spawn sprites survive unless this patch sets them).
export function applyDehacked(engine, patch, spriteNames) {
  const entries = engine.entries.map(e => ({ ...e, dehName: e.dehName ?? null, dehModified: e.dehModified ?? false }));
  const flagByName = {};
  for (const [k, v] of Object.entries(engine.flags)) flagByName[k.replace(/^MF_/, '')] = v;

  for (const [n, t] of patch.things) {
    const e = entries[n - 1];
    if (!e) continue;
    if (t.name) e.dehName = t.name;
    for (const [field, value] of Object.entries(t.fields)) {
      e.dehModified = true;
      if (field === 'flags') {
        e.flags = /^[+-]?\d/.test(value)
          ? BigInt(dehInt(value))
          : value.split(/[+|,\s]+/).filter(Boolean).reduce((acc, f) => acc | (flagByName[f.toUpperCase()] ?? 0n), 0n);
      } else if (field === 'radius' || field === 'height') {
        e[field] = dehInt(value) / 65536; // DEH stores fixed point
      } else if (field === 'speed') {
        const v = dehInt(value);
        e.speed = v >= 65536 ? v / 65536 : v; // missiles use fixed point
      } else {
        e[field] = dehInt(value);
      }
    }
  }
  // resolve spawn sprite, honouring Frame "Sprite number" overrides; an entry keeps its current sprite unless
  // this patch overrides its spawn frame or sets its Initial frame
  for (const [i, e] of entries.entries()) {
    if (e.spawnstate == null) continue;
    const fr = patch.frames.get(e.spawnstate);
    const setsFrame = patch.things.get(i + 1)?.fields.spawnstate != null;
    if (e.sprite != null && !setsFrame && !(fr && fr.sprite != null)) continue;
    if (fr && fr.sprite != null && spriteNames[fr.sprite]) e.sprite = spriteNames[fr.sprite];
    else if (engine.states[e.spawnstate]) e.sprite = engine.states[e.spawnstate].sprite;
  }
  return entries;
}
