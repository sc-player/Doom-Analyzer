// The event log (user, 2026-12-05): the fork's -trace writes events plus a 'state' row at the end of a tic when the
// sector, weapon, ammo, health, armor, kills, items or secrets changed, 'teleport' rows and an 'end' row; per-tic rows
// only with -trace_detail. Every reader gives the same answers from the event log as from the detail trace.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { timeline, ticPositions } from '../../scripts/lib/timeline.mjs';
import { parseTrace } from '../../scripts/lib/trace.mjs';
import { attemptSummary } from '../../scripts/lib/category.mjs';

const HEADER = 'tic,type,x,y,z,angle,speed,sector,health,armor,weapon,kills,items,secrets,fwd,side,turn,buttons,ammo_clip,ammo_shell,ammo_misl,ammo_cell,detail';
// a detail trace as the fork writes it: per tic, the events, then the tic row, then a state row when something changed
function detailTrace({ end = 12, death = false } = {}) {
  const rows = [HEADER];
  let s = { x: 0, y: 0, sector: 1, health: 100, weapon: 2, kills: 0, clip: 50 };
  let last = null;
  const row = (tic, type, st, detail = '') => rows.push(`${tic},${type},${st.x.toFixed(2)},${st.y.toFixed(2)},0.00,90.00,1.000,${st.sector},${st.health},0,${st.weapon},${st.kills},0,0,0,0,0,0,${st.clip},0,0,0,${detail}`);
  for (let t = 0; t <= end; t++) {
    s = { ...s, x: t * 10 };
    if (t === 4) s.sector = 2;
    if (t === 5) { row(t, 'fire', s, 'weapon=2;refire=0'); s.clip--; }
    if (t === 7) { s.kills++; row(t, 'kill', s, 'thing=TROO;type=11;tx=0;ty=0;id=3'); }
    if (t === 8) { s.health -= 30; row(t, 'damage', s, 'amount=30;source=TROO;inflictor=BAL1'); }
    if (t === 9) { s.sector = 3; s.x = 500; row(t, 'teleport', s); }
    if (t === 10) s.weapon = 3;
    if (death && t === end) { s.health = 0; row(t, 'death', s, 'killer=TROO;inflictor=BAL1;damage=40'); }
    row(t, 'tic', s);
    const key = JSON.stringify({ ...s, x: 0, y: 0 });
    if (key !== last) { row(t, 'state', s, 'changed=x'); last = key; }
  }
  row(end, 'end', s);   // the trace closing mid-level (an attempt's demo ending)
  return rows.join('\n') + '\n';
}
const eventLog = text => text.split('\n').filter(l => !/^\d+,tic,/.test(l)).join('\n');

describe('the event log reads like the detail trace', () => {
  test('timeline: the same sector visits and events (state, teleport and end rows are not events)', () => {
    const d = timeline(detailTrace()), e = timeline(eventLog(detailTrace()));
    assert.deepEqual(e.visits, d.visits);
    assert.deepEqual(e.firstEntry, d.firstEntry);
    assert.equal(e.lastTic, d.lastTic);
    const types = tl => tl.events.map(x => x.type);
    assert.deepEqual(types(e), types(d).filter(t => !['state', 'teleport', 'end'].includes(t)));
    assert.deepEqual(types(d).filter(t => ['state', 'teleport', 'end'].includes(t)), []);
  });

  test('ticPositions: a position for every tic, in the right sector (the position where it entered the sector)', () => {
    const d = ticPositions(detailTrace()), e = ticPositions(eventLog(detailTrace()));
    assert.deepEqual(e.map(p => [p.tic, p.sector]), d.map(p => [p.tic, p.sector]));
    assert.deepEqual(e.find(p => p.tic === 9), { tic: 9, sector: 3, x: 500, y: 0 });   // the teleport's position
  });

  test('parseTrace: a tic row for every tic with the end-of-tic state, the events in order', () => {
    const strip = rows => rows.map(({ tic, type, sector, kills, items, secrets, weapon, ammo }) => ({ tic, type, sector, kills, items, secrets, weapon, ammo }));
    const d = strip(parseTrace(detailTrace())).filter(r => !['state', 'teleport', 'end'].includes(r.type));
    const e = strip(parseTrace(eventLog(detailTrace())));
    assert.deepEqual(e, d);
  });

  test('attemptSummary: the same end state (from the end row) and cause', () => {
    for (const death of [false, true]) {
      const text = detailTrace({ death });
      assert.deepEqual(attemptSummary(eventLog(text)), attemptSummary(text), `death ${death}`);
    }
  });
});
