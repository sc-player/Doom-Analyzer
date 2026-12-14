// BL24 AC18/AC19: the one table of renamed JSON/CSV fields (tic columns end in Tic / Tics, ammo columns in Spent /
// PickedUp / Held) and the checks that use it.
//
// RENAMES / AMMO_RENAMES: { '<command key>': { where, renames: [{ at, from, to, csv?, only? }] } }
//   at    path to the objects holding the field: 'rows[]', 'branches[].sides[]', 'total', 'rows[].a' ('[]' walks an array)
//   only  optional filter on the objects found (run outline: fight rows only)
//   csv   the CSV column holds the raw value and is renamed too
//   where 'sandbox' | 'sandbox-blocks' (the sandbox with a player's run that skips a region) | 'sandbox-ammo' | 'cli' | 'attempts-as-runs' | 'stats-ammo': which test fixture produces the command's output
import assert from 'node:assert/strict';

const R = (at, from, to, extra = {}) => ({ at, from, to, ...extra });
const isFight = o => o.kind === 'fight';

export const RENAMES = {
  'map deaths': { where: 'sandbox', renames: [R('rows[]', 'medianEnd', 'medianEndTic', { csv: true })] },
  'routes list': { where: 'sandbox', renames: [
    R('rows[]', 'best', 'bestTics'),
    R('rows[]', 'furthest', 'furthestTics'),
    R('branches[].sides[]', 'best', 'bestTics'),
  ] },
  'routes regions': { where: 'sandbox-blocks', renames: [
    R('rows[]', 'best', 'bestTics'),
    R('rows[]', 'sumOfBest', 'sumOfBestTics'),
    R('blocks[].variants[]', 'best', 'bestTics'),
    R('blocks[].variants[]', 'median', 'medianTics'),
  ] },
  'stats regions': { where: 'sandbox', renames: [
    R('rows[]', 'pbFirst', 'pbFirstTic', { csv: true }),
    R('rows[]', 'pb', 'pbTics', { csv: true }),
    R('rows[]', 'best', 'bestTics', { csv: true }),
    R('rows[]', 'median', 'medianTics', { csv: true }),
    R('rows[]', 'loss', 'lossTics', { csv: true }),
  ] },
  'stats sections': { where: 'sandbox', renames: [
    R('rows[]', 'pb', 'pbTics'),
    R('rows[]', 'best', 'bestTics'),
    R('rows[]', 'median', 'medianTics'),
    R('rows[]', 'pbLoss', 'pbLossTics'),
    R('pbRoute', 'pb', 'pbTics'),
    R('pbRoute', 'sumOfBest', 'sumOfBestTics'),
    R('pbRoute', 'loss', 'lossTics'),
  ] },
  'stats sections --route': { where: 'sandbox', renames: [
    R('rows[]', 'pb', 'pbTics'),
    R('rows[]', 'best', 'bestTics'),
    R('rows[]', 'median', 'medianTics'),
    R('rows[]', 'pbLoss', 'pbLossTics'),
    R('total', 'reference', 'referenceTics'),
    R('total', 'sumOfBest', 'sumOfBestTics'),
    R('total', 'loss', 'lossTics'),
  ] },
  'stats bursts': { where: 'cli', renames: [
    R('rows[].best', 'start', 'startTic'),
    R('rows[].pb', 'start', 'startTic'),
    R('rows[]', 'gain', 'gainTics'),
  ] },
  'stats fights': { where: 'sandbox', renames: [
    R('rows[]', 'start', 'startTic'),
    R('rows[]', 'end', 'endTic'),
  ] },
  'stats attempts': { where: 'sandbox', renames: [
    R('rows[]', 'best', 'bestTics'),
    R('rows[]', 'median', 'medianTics'),
    R('routes[].fights[]', 'best', 'bestTics'),
    R('routes[].fights[]', 'median', 'medianTics'),
    R('attempts[].through[]', 'start', 'startTic'),
    R('attempts[].through[]', 'end', 'endTic'),
  ] },
  'stats attempts endedIn': { where: 'attempts-as-runs', renames: [
    R('attempts[].endedIn', 'start', 'startTic'),
    R('attempts[].through[]', 'start', 'startTic'),
    R('attempts[].through[]', 'end', 'endTic'),
  ] },
  'run compare': { where: 'sandbox', renames: [
    R('rows[].a', 'start', 'startTic'),
    R('rows[].a', 'end', 'endTic'),
    R('rows[].b', 'start', 'startTic'),
    R('rows[].b', 'end', 'endTic'),
    R('rows[]', 'delta', 'deltaTics'),
    R('rows[]', 'cumulative', 'cumulativeTics'),
    R('total', 'a', 'aTics'),
    R('total', 'b', 'bTics'),
    R('total', 'delta', 'deltaTics'),
  ] },
  'run compare --by regions': { where: 'sandbox', renames: [
    R('rows[].a', 'start', 'startTic'),
    R('rows[].a', 'end', 'endTic'),
    R('rows[].b', 'start', 'startTic'),
    R('rows[].b', 'end', 'endTic'),
    R('rows[]', 'delta', 'deltaTics'),
    R('rows[]', 'cumulative', 'cumulativeTics'),
  ] },
  'run sectors': { where: 'sandbox', renames: [
    R('rows[]', 'a', 'aTic', { csv: true }),
    R('rows[]', 'b', 'bTic', { csv: true }),
    R('rows[]', 'delta', 'deltaTics', { csv: true }),
  ] },
  'run route': { where: 'sandbox', renames: [R('rows[]', 'enter', 'enterTic')] },
  'run ammo': { where: 'sandbox-ammo', renames: [
    R('rows[]', 'enter', 'enterTic'),
    R('rows[]', 'end', 'endTic'),
  ] },
  'run outline': { where: 'sandbox', renames: [
    R('rows[]', 'start', 'startTic', { only: isFight }),
    R('rows[]', 'end', 'endTic', { only: isFight }),
  ] },
};

export const AMMO_RENAMES = {
  'stats ammo': { where: 'stats-ammo', renames: [
    R('rows[]', 'pb', 'pbSpent', { csv: true }),
    R('rows[]', 'pb', 'pbPickedUp'),
    R('rows[]', 'pb', 'pbHeld'),
    R('rows[]', 'best', 'bestSpent', { csv: true }),
    R('rows[]', 'median', 'medianSpent', { csv: true }),
    R('rows[]', 'pickedUp', 'medianPickedUp', { csv: true }),
  ] },
  'run ammo': { where: 'sandbox-ammo', renames: [
    R('rows[]', 'entry', 'heldEntry'),
    R('rows[]', 'exit', 'heldExit'),
    R('total', 'entry', 'heldEntry'),
    R('total', 'exit', 'heldExit'),
  ] },
  'run compare --by regions': { where: 'sandbox-ammo', renames: [
    R('rows[].a', 'ammo', 'ammoSpent'),
    R('rows[].b', 'ammo', 'ammoSpent'),
  ] },
  'run outline': { where: 'attempts-as-runs', renames: [
    R('rows[].stats.ammo', 'entry', 'heldEntry'),
    R('rows[].stats.ammo', 'exit', 'heldExit'),
  ] },
};

// numbers under these names are the old, ambiguous tic names (AC18)
export const BARE = ['start', 'end', 'enter', 'leave', 'best', 'median', 'pb', 'loss', 'gain', 'delta', 'cumulative',
  'pbFirst', 'pbLoss', 'medianEnd', 'sumOfBest', 'furthest', 'reference', 'a', 'b'];
// numbers (or null) under these names are the old, ambiguous ammo names (AC19)
export const AMMO_BARE = ['pb', 'best', 'median', 'held', 'spent', 'pickedUp'];

// every property at any depth: { path, key, value }
// maps keyed by data (region ids), not by field names: their keys are not column names
const DATA_KEYED = ['byRegion'];
export function walk(value, path = '') {
  const out = [];
  if (Array.isArray(value)) value.forEach((v, i) => out.push(...walk(v, `${path}[${i}]`)));
  else if (value !== null && typeof value === 'object') {
    for (const [key, v] of Object.entries(value)) {
      const p = path ? `${path}.${key}` : key;
      out.push({ path: p, key, value: v });
      if (!DATA_KEYED.includes(key)) out.push(...walk(v, p));
    }
  }
  return out;
}

const fail = (label, path, what) => assert.fail(`${label} ${path}: ${what}`);

export function assertNoBareTicNames(out, label) {
  for (const { path, key, value } of walk(out)) {
    if (BARE.includes(key) && typeof value === 'number') fail(label, path, 'number under a bare tic name');
  }
}

export function assertNoBareAmmoNames(out, label) {
  for (const { path, key, value } of walk(out)) {
    if (AMMO_BARE.includes(key) && (typeof value === 'number' || value === null)) fail(label, path, 'number under a bare ammo name');
  }
}

// the objects at a path such as 'rows[]', 'branches[].sides[]', 'total', 'rows[].a'
export function objectsAt(out, at) {
  let cur = [out];
  for (const seg of at.split('.')) {
    const arr = seg.endsWith('[]');
    const name = arr ? seg.slice(0, -2) : seg;
    const next = [];
    for (const o of cur) {
      const v = o?.[name];
      if (v === undefined || v === null) continue;
      if (arr) { if (Array.isArray(v)) next.push(...v); } else next.push(v);
    }
    cur = next;
  }
  return cur.filter(o => o !== null && typeof o === 'object' && !Array.isArray(o));
}

// every object at `at` has `to` and not `from`; at least one object is found
export function assertRenamed(out, label, entry) {
  for (const { at, from, to, only } of entry.renames) {
    const objs = objectsAt(out, at).filter(o => !only || only(o));
    assert.ok(objs.length > 0, `${label} ${at}: no objects found`);
    for (const [i, o] of objs.entries()) {
      assert.ok(to in o, `${label} ${at}: missing ${to} (has ${Object.keys(o).join(',')})${objs.length > 1 ? ` [object ${i}]` : ''}`);
      assert.ok(!(from in o) || from === to, `${label} ${at}: old name ${from} is still there`);
    }
  }
}
