import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { autoNames, catalogueRoutes, unnamedUnits } from '../../scripts/lib/routecatalogue.mjs';

// BL28 AC5: the real STRG MAP04 catalogue (data/runs/strg/strg04/fights.json), read only and in memory: auto names have no
// raw milestone key, no trailing bare number, are unique per category, and the unnamed list is exactly the units no name
// covers. Skips when the file is missing; nothing is written.
const FIGHTS = fileURLToPath(new URL('../../data/runs/strg/strg04/fights.json', import.meta.url));
const RAW = /\b(got|key|secret|tag|line):/;
const TRAILING_NUMBER = /\s\d+$/;

describe('STRG MAP04 route names (BL28 AC5)', { skip: existsSync(FIGHTS) ? false : `missing ${FIGHTS}` }, () => {
  const doc = existsSync(FIGHTS) ? JSON.parse(readFileSync(FIGHTS, 'utf8')) : { routes: [] };
  const routes = catalogueRoutes(doc).filter(r => !r.noUnits);
  const milestoneName = k => doc.milestones?.[k];
  const storedUnitNames = doc.unitNames ?? {};
  const unnamed = unnamedUnits(routes, { milestoneName, unitNames: storedUnitNames });
  const byCat = (names) => {
    const m = new Map();
    for (const r of routes) {
      const n = names.get(r.id);
      if (n === undefined) continue;
      const k = r.cat ?? '';
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(n);
    }
    return m;
  };
  // every unit gets a stand-in label made from its milestone names, as if Claude had named them all
  const allNamed = Object.fromEntries(unnamedUnits(routes, { milestoneName, unitNames: {} }).map(u => [u.unit, u.parts.join(' + ')]));

  test('the catalogue has routes', () => {
    assert.ok(routes.length > 0);
  });

  test('with the stored names no auto name has a raw key or a trailing number, and names are unique per category', () => {
    const names = autoNames(routes, { milestoneName, unitNames: storedUnitNames });
    for (const [cat, list] of byCat(names)) {
      for (const n of list) {
        assert.ok(!RAW.test(n), `${cat}: "${n}" has a raw key`);
        assert.ok(!TRAILING_NUMBER.test(n), `${cat}: "${n}" ends in a number`);
      }
      assert.equal(new Set(list).size, list.length, `${cat}: names repeat`);
    }
  });

  test('with every unit named all auto names are unique per category, with no raw key, and every route gets one', () => {
    const names = autoNames(routes, { milestoneName, unitNames: { ...allNamed, ...storedUnitNames } });
    assert.equal(names.size, routes.filter(r => !(r.name && !r.autoName && r.hasName !== false)).length);
    for (const [cat, list] of byCat(names)) {
      for (const n of list) assert.ok(!RAW.test(n), `${cat}: "${n}" has a raw key`);
      assert.equal(new Set(list).size, list.length, `${cat}: names repeat`);
    }
  });

  test('the unnamed list is exactly the units that neither unitNames nor a milestone name covers', () => {
    const used = new Set(routes.flatMap(r => r.units));
    const expected = [...used].filter(u => !(storedUnitNames[u] || milestoneName(u))).sort();
    assert.deepEqual(unnamed.map(u => u.unit), expected);
  });
});
