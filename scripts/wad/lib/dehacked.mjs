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

export function parseDehacked(text) {
  const things = new Map(); // DEH thing number (1-based) → { name, fields }
  const frames = new Map(); // state index → { sprite }
  let cur = null;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    let m;
    if ((m = line.match(/^Thing\s+(\d+)\s*(?:\((.*)\))?\s*$/i))) {
      cur = { kind: 'thing', n: Number(m[1]) };
      things.set(cur.n, { name: m[2] ? m[2].trim() : null, fields: {} });
      continue;
    }
    if ((m = line.match(/^Frame\s+(\d+)\s*$/i))) {
      cur = { kind: 'frame', n: Number(m[1]) };
      frames.set(cur.n, frames.get(cur.n) || {});
      continue;
    }
    if (/^(Pointer|Sound|Ammo|Weapon|Cheat|Misc|Text|Sprite|Patch|Doom)\b|^\[/i.test(line)) {
      cur = null;
      continue;
    }
    if (!cur || !(m = line.match(/^([^=]+?)\s*=\s*(.*)$/))) continue;
    const key = m[1].toLowerCase(), value = m[2].trim();
    if (cur.kind === 'thing' && THING_FIELDS[key]) things.get(cur.n).fields[THING_FIELDS[key]] = value;
    if (cur.kind === 'frame' && key === 'sprite number') frames.get(cur.n).sprite = Number(value);
  }
  return { things, frames };
}

// Applies a parsed patch to a copy of the engine mobjinfo entries.
export function applyDehacked(engine, patch, spriteNames) {
  const entries = engine.entries.map(e => ({ ...e, dehName: null, dehModified: false }));
  const flagByName = {};
  for (const [k, v] of Object.entries(engine.flags)) flagByName[k.replace(/^MF_/, '')] = v;

  for (const [n, t] of patch.things) {
    const e = entries[n - 1];
    if (!e) continue;
    e.dehName = t.name;
    for (const [field, value] of Object.entries(t.fields)) {
      e.dehModified = true;
      if (field === 'flags') {
        e.flags = /^\d+$/.test(value)
          ? BigInt(value)
          : value.split(/[+|,\s]+/).filter(Boolean).reduce((acc, f) => acc | (flagByName[f.toUpperCase()] ?? 0n), 0n);
      } else if (field === 'radius' || field === 'height') {
        e[field] = Number(value) / 65536; // DEH stores fixed point
      } else if (field === 'speed') {
        const v = Number(value);
        e.speed = v >= 65536 ? v / 65536 : v; // missiles use fixed point
      } else {
        e[field] = Number(value);
      }
    }
  }
  // resolve spawn sprite, honouring Frame "Sprite number" overrides
  for (const e of entries) {
    if (e.spawnstate == null) continue;
    const fr = patch.frames.get(e.spawnstate);
    if (fr && fr.sprite != null && spriteNames[fr.sprite]) e.sprite = spriteNames[fr.sprite];
    else if (engine.states[e.spawnstate]) e.sprite = engine.states[e.spawnstate].sprite;
  }
  return entries;
}
