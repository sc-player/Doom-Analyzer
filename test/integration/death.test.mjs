import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { playDemo } from '../../scripts/lib/dsda.mjs';
import { parseTrace } from '../../scripts/lib/trace.mjs';
import { realPaths, realSandboxSpec, skipUnless, need, snapshotUserDsda, insideUserDsda, userDsdaDirs } from '../helpers/paths.mjs';

// BL1 AC1 + AC2: the analyzer's fork writes a 'death' event when the player dies, and analysis.txt prints the
// values category detection uses (any_secrets, any_counted_monsters, any_monsters).
// strg04m-00004 dies on tic 937 and the demo runs on to tic 968 (its last tic row) before the reset;
// strg04m-00189 finishes 6:10.17 with no death. any_secrets / any_counted_monsters are set by the engine only when
// a map is completed, so an unfinished demo prints 0 for them.
// The user's dsda-doom folder (cfg, data) must stay untouched.
describe('BL1: death event and printed category values (fork)', () => {
  const p = realPaths();
  const traceExe = realSandboxSpec().traceExe;
  const d4 = p.demo('strg04m-00004.lmp');
  const d189 = p.demo('strg04m-00189.lmp');
  const needed = need({ exe: traceExe, iwad: p.wad('DOOM2.WAD'), pwad: p.wad('STRG.wad'), demos: [d4, d189] });
  let refused = null, tmp, r4, r189, ev4 = [], ev189 = [], rows4 = [], snapBefore, snapAfter;

  const ready = (t) => {
    if (refused) { t.skip(refused); return false; }
    return skipUnless(t, needed);
  };

  before(async () => {
    if (traceExe && insideUserDsda(traceExe)) { refused = `refusing to trace with the user build: ${traceExe}`; return; }
    if (!skipUnless({ skip() {} }, needed)) return;
    const dirs = [...userDsdaDirs(), dirname(traceExe)];
    snapBefore = snapshotUserDsda(dirs);
    tmp = mkdtempSync(join(tmpdir(), 'dra-bl1-'));
    const env = { exe: traceExe, wadDirs: [p.wadDir] };
    [r4, r189] = await Promise.all([
      playDemo(d4, { ...env, traceTo: join(tmp, 't4.csv') }),
      playDemo(d189, { ...env, traceTo: join(tmp, 't189.csv') }),
    ]);
    snapAfter = snapshotUserDsda(dirs);
    const text4 = r4.trace ? readFileSync(r4.trace, 'latin1') : '';
    ev4 = parseTrace(text4);
    rows4 = text4.split(/\r?\n/).filter(Boolean);
    ev189 = r189.trace ? parseTrace(readFileSync(r189.trace, 'latin1')) : [];
  });
  after(() => { if (tmp) rmSync(tmp, { recursive: true, force: true }); });

  test('strg04m-00004 trace has one death event with killer, inflictor and damage', (t) => {
    if (!ready(t)) return;
    const deaths = ev4.filter((e) => e.type === 'death');
    assert.equal(deaths.length, 1, `death events: ${deaths.length}`);
    const d = deaths[0];
    assert.equal(d.tic, 937);
    for (const k of ['killer', 'inflictor', 'damage']) assert.ok(k in d.detail, `${k} missing: ${JSON.stringify(d.detail)}`);
    assert.match(d.detail.damage, /^[1-9]\d*$/);
    assert.match(d.detail.killer, /^[A-Za-z0-9]+$/);
    assert.match(d.detail.inflictor, /^[A-Za-z0-9]+$/);
  });

  test('the death row shows health 0 and follows the killing damage row on the same tic', (t) => {
    if (!ready(t)) return;
    const header = rows4[0].split(',');
    const at = (row, c) => row.split(',')[header.indexOf(c)];
    const i = rows4.findIndex((r) => at(r, 'type') === 'death');
    assert.ok(i > 1, 'no death row');
    assert.equal(at(rows4[i], 'health'), '0');
    const prev = rows4[i - 1];
    assert.equal(at(prev, 'type'), 'damage');
    assert.equal(at(prev, 'tic'), at(rows4[i], 'tic'));
    const pd = parseTrace([rows4[0], prev].join('\n'))[0].detail;
    const dd = parseTrace([rows4[0], rows4[i]].join('\n'))[0].detail;
    assert.equal(dd.damage, pd.amount);
    assert.equal(dd.killer, pd.source);
    assert.equal(dd.inflictor, pd.inflictor);
  });

  test('strg04m-00189 still finishes 6:10.17 and has no death event', (t) => {
    if (!ready(t)) return;
    assert.equal(r189.finished, true, r189.message);
    assert.equal(r189.time, '6:10.17');
    assert.equal(ev189.filter((e) => e.type === 'death').length, 0);
  });

  test('analysis prints any_secrets, any_counted_monsters and any_monsters', (t) => {
    if (!ready(t)) return;
    assert.ok(r189.analysis, `no analysis for 00189: ${r189.message}`);
    for (const k of ['any_secrets', 'any_counted_monsters', 'any_monsters']) assert.equal(r189.analysis[k], 1, `00189 ${k}`);
    assert.ok(r4.analysis, `no analysis for 00004: ${r4.message}`);
    assert.deepEqual([r4.analysis.any_secrets, r4.analysis.any_counted_monsters, r4.analysis.any_monsters], [0, 0, 1]);
  });

  test('the user dsda-doom folder is unchanged', (t) => {
    if (!ready(t)) return;
    assert.deepEqual(snapAfter, snapBefore);
  });
});
