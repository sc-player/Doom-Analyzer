import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { playDemo } from '../../scripts/lib/dsda.mjs';
import { parseTrace } from '../../scripts/lib/trace.mjs';
import { realPaths, realSandboxSpec, skipUnless, need, snapshotUserDsda, insideUserDsda, userDsdaDirs } from '../helpers/paths.mjs';

// BFG layer 3 (user, 2026-12-04): the fork writes an explode row with kind=spray when the BFG ball sprays its tracers
// (A_BFGSpray), with the same blast number as the ball's contact hit (part=direct, 12-15 tics earlier); each tracer hit is
// part=tracer. Rockets and barrels are kind=radius. Uses the user's Holyhell MAP01 attempt 01263 (15 BFG shots, many
// rockets); the WAD is not registered and no data is written. Skips when the demo or WAD is missing.
describe('BFG spray rows (fork)', () => {
  const p = realPaths();
  const traceExe = realSandboxSpec().traceExe;
  const demo = join(p.demoDir, 'holyhell', 'HolyHell01', 'holyhell01m-01263.lmp');
  const needed = need({ exe: traceExe, iwad: p.wad('DOOM2.WAD'), pwad: p.wad('HolyHell.wad'), demos: [demo] });
  let refused = null, tmp, ev = [], snapBefore, snapAfter;
  const ready = (t) => { if (refused) { t.skip(refused); return false; } return skipUnless(t, needed); };

  before(async () => {
    if (traceExe && insideUserDsda(traceExe)) { refused = `refusing to trace with the user build: ${traceExe}`; return; }
    if (!skipUnless({ skip() {} }, needed)) return;
    const dirs = [...userDsdaDirs(), dirname(traceExe)];
    snapBefore = snapshotUserDsda(dirs);
    tmp = mkdtempSync(join(tmpdir(), 'dra-bfg-'));
    const r = await playDemo(demo, { exe: traceExe, wadDirs: [p.wadDir], traceTo: join(tmp, 'hh.csv') });
    snapAfter = snapshotUserDsda(dirs);
    ev = r.trace && existsSync(r.trace) ? parseTrace(readFileSync(r.trace, 'latin1')) : [];
  });
  after(() => { if (tmp) rmSync(tmp, { recursive: true, force: true }); });

  test('every explode row has a kind; sprays are the player BFG (BFE1, 1024 range), radius rows include rockets', (t) => {
    if (!ready(t)) return;
    const ex = ev.filter(e => e.type === 'explode');
    assert.ok(ex.every(e => e.detail.kind === 'radius' || e.detail.kind === 'spray'));
    const sprays = ex.filter(e => e.detail.kind === 'spray');
    assert.ok(sprays.length >= 10, `${sprays.length} sprays`);
    for (const s of sprays) assert.deepEqual([s.detail.spot, s.detail.source, s.detail.distance], ['BFE1', 'player', '1024']);
    assert.ok(ex.some(e => e.detail.kind === 'radius' && e.detail.spot === 'MISL' && e.detail.source === 'player'));
    assert.deepEqual(snapAfter, snapBefore);
  });

  test('tracer hits are part=tracer of a spray, at most 40 per spray, on the spray tic, source and inflictor the player', (t) => {
    if (!ready(t)) return;
    const spray = new Map(ev.filter(e => e.type === 'explode' && e.detail.kind === 'spray').map(e => [e.detail.blast, e]));
    const tracers = ev.filter(e => e.type === 'hit' && e.detail.part === 'tracer');
    assert.ok(tracers.length > 0);
    const per = new Map();
    for (const h of tracers) {
      const s = spray.get(h.detail.blast);
      assert.ok(s, `tracer hit at ${h.tic} without its spray`);
      assert.equal(h.tic, s.tic);
      assert.deepEqual([h.detail.source, h.detail.inflictor], ['player', 'player']);
      per.set(h.detail.blast, (per.get(h.detail.blast) ?? 0) + 1);
    }
    assert.ok([...per.values()].every(n => n <= 40));
  });

  test('a ball that touches something: its direct hit (inflictor BFS1) links to the spray 12-15 tics later, named on it', (t) => {
    if (!ready(t)) return;
    const spray = new Map(ev.filter(e => e.type === 'explode' && e.detail.kind === 'spray').map(e => [e.detail.blast, e]));
    const direct = ev.filter(e => e.type === 'hit' && e.detail.part === 'direct' && e.detail.inflictor === 'BFS1');
    assert.ok(direct.length > 0, 'no ball hit a monster');
    for (const d of direct) {
      const s = spray.get(d.detail.blast);
      assert.ok(s, `ball hit at ${d.tic} without its spray`);
      assert.ok(s.tic - d.tic >= 12 && s.tic - d.tic <= 15, `spray ${s.tic - d.tic} tics after the ball hit`);   // P_ExplodeMissile: first frame 8 - (P_Random & 3), counted down once on the explosion tic
      assert.deepEqual([s.detail.direct, s.detail.direct_id], [d.detail.target, d.detail.id]);
    }
  });
});
