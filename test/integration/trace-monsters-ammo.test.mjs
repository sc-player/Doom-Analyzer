import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { playDemo } from '../../scripts/lib/dsda.mjs';
import { parseTrace } from '../../scripts/lib/trace.mjs';
import { realPaths, realSandboxSpec, skipUnless, need, snapshotUserDsda, insideUserDsda, userDsdaDirs } from '../helpers/paths.mjs';

// BL13 + BL16 step 1: the fork's trace carries the monster's thing id on kill rows, 'hit' rows for damage dealt to
// things other than the player, per-row ammo counts and 'fire' rows. Traces strg04m-00189 once with the analyzer's
// fork; the user's dsda-doom folder (cfg, data) must stay untouched.
const THINGS = fileURLToPath(new URL('../../data/runs/strg/strg04/map/things.json', import.meta.url));
const AMMO_COLS = ['ammo_clip', 'ammo_shell', 'ammo_misl', 'ammo_cell'];
const HEADER = 'tic,type,x,y,z,angle,speed,sector,health,armor,weapon,kills,items,secrets,fwd,side,turn,buttons,' +
  `${AMMO_COLS.join(',')},detail`;

describe('BL13 + BL16: thing ids, hits, ammo and fire events in the trace (fork)', () => {
  const p = realPaths();
  const traceExe = realSandboxSpec().traceExe;
  const d189 = p.demo('strg04m-00189.lmp');
  const needed = [...need({ exe: traceExe, iwad: p.wad('DOOM2.WAD'), pwad: p.wad('STRG.wad'), demos: [d189] }),
    { what: 'things.json', path: THINGS }];
  let refused = null, tmp, r189, text = '', ev = [], snapBefore, snapAfter;

  const ready = (t) => {
    if (refused) { t.skip(refused); return false; }
    return skipUnless(t, needed);
  };

  before(async () => {
    if (traceExe && insideUserDsda(traceExe)) { refused = `refusing to trace with the user build: ${traceExe}`; return; }
    if (!skipUnless({ skip() {} }, needed)) return;
    const dirs = [...userDsdaDirs(), dirname(traceExe)];
    snapBefore = snapshotUserDsda(dirs);
    tmp = mkdtempSync(join(tmpdir(), 'dra-bl13-'));
    r189 = await playDemo(d189, { exe: traceExe, wadDirs: [p.wadDir], traceTo: join(tmp, 't189.csv') });
    snapAfter = snapshotUserDsda(dirs);
    text = r189.trace && existsSync(r189.trace) ? readFileSync(r189.trace, 'latin1') : '';
    ev = parseTrace(text);
  });
  after(() => { if (tmp) rmSync(tmp, { recursive: true, force: true }); });

  test('strg04m-00189 still finishes 6:10.17 with no death', (t) => {
    if (!ready(t)) return;
    assert.equal(r189.finished, true, r189.message);
    assert.equal(r189.time, '6:10.17');
    assert.equal(ev.filter((e) => e.type === 'death').length, 0);
  });

  test('the trace header has the four ammo columns before detail', (t) => {
    if (!ready(t)) return;
    assert.equal(text.split(/\r?\n/)[0], HEADER);
  });

  test('every kill of a placed monster has an id naming a things.json entry of the same engine type', (t) => {
    if (!ready(t)) return;
    const things = new Map(JSON.parse(readFileSync(THINGS, 'utf8')).map((th) => [th.id, th]));
    const kills = ev.filter((e) => e.type === 'kill');
    assert.equal(kills.length, 224);
    assert.ok(kills.every((k) => /^(\d+|-)$/.test(k.detail.id ?? '')), 'a kill row without id=<n> or id=-');
    const placed = kills.filter((k) => k.detail.id !== '-');
    const bad = placed.filter((k) => String(things.get(+k.detail.id)?.mtIndex) !== k.detail.type);
    assert.equal(bad.length, 0, `mismatches: ${bad.slice(0, 5).map((k) => JSON.stringify(k.detail)).join('; ')}`);
    // STRG MAP04 places all 224 counted monsters (no pain elementals, so no lost souls spawned during play)
    assert.equal(placed.length, 224);
    assert.ok(placed.every((k) => things.get(+k.detail.id).countKill), 'a kill id names a thing that does not count');
  });

  test('hit rows record damage dealt to monsters with target, id, amount, source and inflictor', (t) => {
    if (!ready(t)) return;
    const hits = ev.filter((e) => e.type === 'hit');
    assert.ok(hits.length > 224, `only ${hits.length} hit rows`);
    for (const k of ['target', 'id', 'amount', 'source', 'inflictor', 'target_health']) {
      assert.ok(hits.every((h) => k in h.detail), `a hit row without ${k}`);
    }
    assert.ok(hits.every((h) => /^[1-9]\d*$/.test(h.detail.amount)), 'a hit amount that is not a positive integer');
    assert.ok(hits.every((h) => h.detail.target !== 'player'), 'a hit row on the player');
    assert.ok(hits.some((h) => h.detail.source === 'player'), 'no hit by the player');
    // every placed monster that died took at least one hit with its id
    const hitIds = new Set(hits.map((h) => h.detail.id));
    const unhit = ev.filter((e) => e.type === 'kill' && e.detail.id !== '-' && !hitIds.has(e.detail.id));
    assert.equal(unhit.length, 0, `killed without a hit row: ${unhit.slice(0, 5).map((k) => k.detail.id).join(',')}`);
  });

  test('fire rows name the ready weapon', (t) => {
    if (!ready(t)) return;
    const fires = ev.filter((e) => e.type === 'fire');
    assert.ok(fires.length > 50, `only ${fires.length} fire rows`);
    assert.ok(fires.every((f) => f.detail.weapon === String(f.weapon)), 'fire detail weapon differs from the weapon column');
    assert.ok(new Set(fires.map((f) => f.detail.weapon)).size > 1, 'only one weapon fired');
  });

  test('ammo counts are non-negative and change during the run', (t) => {
    if (!ready(t)) return;
    const tics = ev.filter((e) => e.type === 'tic');
    assert.ok(tics.every((e) => e.ammo && Object.values(e.ammo).every((n) => Number.isInteger(n) && n >= 0)),
      'a tic row with a missing or negative ammo count');
    for (const a of ['clip', 'shell', 'misl']) {
      assert.ok(new Set(tics.map((e) => e.ammo[a])).size > 2, `${a} ammo never changes`);
    }
  });

  // regression: the ammo columns followed the header order (clip, shell, misl, cell) over player->ammo[0..3], but the
  // engine's order is am_clip, am_shell, am_cell, am_misl, so rockets landed in ammo_cell and cells in ammo_misl
  test('regression: rocket launcher attacks spend ammo_misl, not ammo_cell', (t) => {
    if (!ready(t)) return;
    // the rocket is taken in the launcher's firing frame, a few tics after the fire row: count drops from one tic row
    // to the next while the launcher is the ready weapon
    const fires = ev.filter((e) => e.type === 'fire' && e.detail.weapon === '4').length;
    assert.ok(fires > 10, `only ${fires} rocket launcher attacks`);
    const tics = ev.filter((e) => e.type === 'tic');
    const drops = (k) => tics.filter((e, i) => i > 0 && e.weapon === 4 && tics[i - 1].weapon === 4 &&
      e.ammo[k] < tics[i - 1].ammo[k]).length;
    assert.ok(drops('misl') >= fires * 0.9, `ammo_misl dropped ${drops('misl')} times over ${fires} rocket attacks`);
    assert.equal(drops('cell'), 0, 'ammo_cell dropped while the rocket launcher was up');
  });

  test('the user dsda-doom folder is unchanged', (t) => {
    if (!ready(t)) return;
    assert.deepEqual(snapAfter, snapBefore);
  });
});
