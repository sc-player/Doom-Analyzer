import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { playDemo } from '../../scripts/lib/dsda.mjs';
import { parseTrace } from '../../scripts/lib/trace.mjs';
import { realPaths, realSandboxSpec, skipUnless, need, snapshotUserDsda, insideUserDsda, userDsdaDirs } from '../helpers/paths.mjs';

// Rocket layer 3 (user, 2026-12-04): the fork writes an 'explode' row when anything explodes (P_RadiusAttack: rockets and
// STRG's grenades, barrels, the arch-vile's fire) and links every hit that belongs to it by a shared number:
//   explode: blast=<n>;spot=<sprite>;id=<thing index or ->;source=<sprite or player>;bx;by;bz;damage;distance
//            [;direct=<sprite>;direct_id=<id>] when a missile touched something first
//   hit:     unchanged keys, plus blast=<n>;part=direct (the missile's contact hit, before its explode row) or part=splash
// No hit is counted twice: every missile or barrel hit belongs to exactly one blast as exactly one part.
// Traces strg04m-00189 (grenades and barrels) with the analyzer's fork; the user's dsda-doom folder must stay untouched.
const HIT_KEYS = ['target', 'id', 'amount', 'source', 'inflictor', 'target_health'];

describe('explode rows and blast links in the trace (fork)', () => {
  const p = realPaths();
  const traceExe = realSandboxSpec().traceExe;
  const d189 = p.demo('strg04m-00189.lmp');
  const needed = need({ exe: traceExe, iwad: p.wad('DOOM2.WAD'), pwad: p.wad('STRG.wad'), demos: [d189] });
  let refused = null, tmp, r189, ev = [], snapBefore, snapAfter;
  const ready = (t) => { if (refused) { t.skip(refused); return false; } return skipUnless(t, needed); };

  before(async () => {
    if (traceExe && insideUserDsda(traceExe)) { refused = `refusing to trace with the user build: ${traceExe}`; return; }
    if (!skipUnless({ skip() {} }, needed)) return;
    const dirs = [...userDsdaDirs(), dirname(traceExe)];
    snapBefore = snapshotUserDsda(dirs);
    tmp = mkdtempSync(join(tmpdir(), 'dra-explode-'));
    r189 = await playDemo(d189, { exe: traceExe, wadDirs: [p.wadDir], traceTo: join(tmp, 't189.csv') });
    snapAfter = snapshotUserDsda(dirs);
    ev = r189.trace && existsSync(r189.trace) ? parseTrace(readFileSync(r189.trace, 'latin1')) : [];
  });
  after(() => { if (tmp) rmSync(tmp, { recursive: true, force: true }); });

  test('strg04m-00189 still finishes 6:10.17, and the user dsda-doom folder is untouched', (t) => {
    if (!ready(t)) return;
    assert.equal(r189.finished, true, r189.message);
    assert.equal(r189.time, '6:10.17');
    assert.deepEqual(snapAfter, snapBefore);
  });

  test('explode rows: numbered in order, with spot, source, blast point and radius; grenades and barrels both appear', (t) => {
    if (!ready(t)) return;
    const ex = ev.filter(e => e.type === 'explode');
    assert.ok(ex.length > 50, `${ex.length} explode rows`);
    assert.deepEqual(ex.map(e => +e.detail.blast), ex.map((_, i) => i + 1));
    for (const e of ex) for (const k of ['spot', 'id', 'source', 'bx', 'by', 'bz', 'damage', 'distance']) assert.ok(k in e.detail, `${k} missing`);
    assert.ok(ex.some(e => e.detail.spot === 'MISL' && e.detail.source === 'player'), 'player grenades');
    assert.ok(ex.some(e => e.detail.spot === 'BEXP' && e.detail.id !== '-'), 'barrels (in their death frames: sprite BEXP, with the barrel thing id)');
  });

  test('every missile or barrel hit belongs to exactly one blast, as direct (before its explode row) or splash (after it)', (t) => {
    if (!ready(t)) return;
    const explodeAt = new Map();
    ev.forEach((e, i) => { if (e.type === 'explode') explodeAt.set(e.detail.blast, i); });
    let direct = 0, splash = 0;
    ev.forEach((e, i) => {
      if (e.type !== 'hit') return;
      const blastHit = e.detail.inflictor === 'MISL' || e.detail.inflictor === 'BEXP';
      if (!blastHit) { assert.ok(!('blast' in e.detail) && !('part' in e.detail), `non-blast hit with blast fields at ${e.tic}`); return; }
      assert.ok(e.detail.blast && explodeAt.has(e.detail.blast), `hit at ${e.tic} without a known blast`);
      const j = explodeAt.get(e.detail.blast);
      assert.equal(ev[j].tic, e.tic, 'a blast and its hits share a tic');
      if (e.detail.part === 'direct') { direct++; assert.ok(i < j, 'direct hit comes before its explode row'); }
      else { splash++; assert.equal(e.detail.part, 'splash'); assert.ok(i > j, 'splash hit comes after its explode row'); }
    });
    assert.ok(direct > 0 && splash > 0, `${direct} direct, ${splash} splash`);
  });

  test('per blast: at most one direct hit, named on its explode row; each thing splashed at most once', (t) => {
    if (!ready(t)) return;
    const byBlast = new Map();
    for (const e of ev) if (e.type === 'hit' && e.detail.blast) (byBlast.get(e.detail.blast) ?? byBlast.set(e.detail.blast, []).get(e.detail.blast)).push(e);
    for (const ex of ev.filter(e => e.type === 'explode')) {
      const hits = byBlast.get(ex.detail.blast) ?? [];
      const d = hits.filter(h => h.detail.part === 'direct');
      assert.ok(d.length <= 1, `blast ${ex.detail.blast}: ${d.length} direct hits`);
      if (d.length) assert.deepEqual([ex.detail.direct, ex.detail.direct_id], [d[0].detail.target, d[0].detail.id]);
      else assert.ok(!('direct' in ex.detail));
      const ids = hits.filter(h => h.detail.part === 'splash' && h.detail.id !== '-').map(h => h.detail.id);
      assert.equal(new Set(ids).size, ids.length, `blast ${ex.detail.blast}: a thing splashed twice`);
    }
  });

  test('hit rows keep their existing keys in the same order, with blast and part only appended', (t) => {
    if (!ready(t)) return;
    for (const e of ev.filter(x => x.type === 'hit')) assert.deepEqual(Object.keys(e.detail).slice(0, 6), HIT_KEYS);
  });
});
