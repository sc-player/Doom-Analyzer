// Ammo across a run (BL16 step 2): held, spent and picked up per stretch of a run, fires and time per weapon. Pure: works on
// parseTrace rows (scripts/lib/trace.mjs: every row in file order with tic, type, weapon, ammo, detail).

// generic ammo keys (the trace's ammo_* columns); a WAD's DEHACKED may rename what they hold
export const AMMO_TYPES = ['clip', 'shell', 'misl', 'cell'];

// readyweapon numbers in the trace's weapon column and fire rows (vanilla names; per-WAD weapon data is BL16 step 3)
export const WEAPON_NAMES = {
  0: 'fist', 1: 'pistol', 2: 'shotgun', 3: 'chaingun', 4: 'rocket launcher', 5: 'plasma rifle', 6: 'bfg9000',
  7: 'chainsaw', 8: 'super shotgun',
};

const VANILLA_LABELS = {
  long: { clip: 'bullets', shell: 'shells', misl: 'rockets', cell: 'cells' },
  short: { clip: 'bul', shell: 'sh', misl: 'rkt', cell: 'cel' },
};
// per WAD id (data/wads.json), only where the slots hold something else
const WAD_LABELS = {
  strg: { long: { clip: 'bullets', shell: 'shells', misl: '40mm', cell: '.223' }, short: { clip: 'bul', shell: 'sh', misl: '40mm', cell: '.223' } },
};

// Names for the ammo keys in text output: { long, short } (vanilla unless the WAD has its own).
export function ammoLabels(wad) {
  return WAD_LABELS[String(wad ?? '').toLowerCase()] ?? VANILLA_LABELS;
}

const zero = () => Object.fromEntries(AMMO_TYPES.map(k => [k, 0]));
const bump = (obj, key) => { obj[key] = (obj[key] ?? 0) + 1; };

// Ammo in a stretch of a run, start <= tic < end (rows: parseTrace rows in file order). Each drop between consecutive
// rows that carry ammo is spent, each rise picked up (event rows are steps of their own, so a pickup and a shot in one
// tic both count). entry: the ammo on the last row before the stretch (the first row's when there is none); exit: the
// last row inside it (entry when it has none), so entry + pickedUp - spent = exit. fires: 'fire' rows per weapon
// (detail.weapon); weaponTics: 'tic' rows per weapon column. Rows without ammo (traces before BL16) are skipped for ammo.
// -> { entry, exit, spent, pickedUp, fires: { weapon: n }, weaponTics: { weapon: n } }
export function ammoStretch(rows, start, end) {
  const spent = zero(), pickedUp = zero(), fires = {}, weaponTics = {};
  let prev = null, entry = null, inside = false;
  for (const r of rows ?? []) {
    if (r.tic >= end) break;
    if (r.tic >= start && !inside) {
      inside = true;
      entry = prev ?? r.ammo ?? null;
    }
    if (inside) {
      if (r.ammo && prev) {
        for (const k of AMMO_TYPES) {
          const d = r.ammo[k] - prev[k];
          if (d > 0) pickedUp[k] += d;
          else if (d < 0) spent[k] -= d;
        }
      }
      if (r.type === 'tic') bump(weaponTics, r.weapon);
      else if (r.type === 'fire') bump(fires, r.detail?.weapon ?? r.weapon);
      if (!entry && r.ammo) entry = r.ammo;
    }
    if (r.ammo) prev = r.ammo;
  }
  if (!inside) entry = prev;
  const copy = a => (a ? { ...a } : null);
  return { entry: copy(entry), exit: copy(prev), spent, pickedUp, fires, weaponTics };
}

// Ammo per region visit (visits: regionRoute's [{ region, enter, tics }] in order). A visit's stretch runs from its entry
// to the next visit's entry (end; the last one to the end of the run, end null), so the visits cover the run after the
// first entry and a visit's exit is the next one's entry. total: the whole run.
// -> { visits: [{ ...visit, end, entry, exit, spent, pickedUp, fires, weaponTics }], total }
export function ammoByVisit(rows, visits) {
  const out = (visits ?? []).map((v, i) => {
    const end = visits[i + 1]?.enter ?? null;
    return { ...v, end, ...ammoStretch(rows, v.enter, end ?? Infinity) };
  });
  return { visits: out, total: ammoStretch(rows, -Infinity, Infinity) };
}
