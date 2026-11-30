// Run timelines (BL6): a finished run's fork -trace CSV -> sector visits, events and milestones; comparisons between
// runs. Pure functions (text / data in, data out); the query CLI (scripts/query.mjs) does the I/O.

const NUM_FIELDS = ['sector', 'x', 'y', 'health', 'kills', 'items', 'secrets'];

// 'k=v;k=v' -> { k: v } (a value may contain '=')
export function parseDetail(text) {
  const out = {};
  for (const kv of String(text ?? '').split(';')) {
    if (!kv) continue;
    const i = kv.indexOf('=');
    if (i < 0) out[kv] = '';
    else out[kv.slice(0, i)] = kv.slice(i + 1);
  }
  return out;
}

// Trace CSV text -> { lastTic, visits: [{ sector, enter, leave }], firstEntry: { sector: tic }, events }.
// visits come from 'tic' rows only (consecutive tics in one sector merge; leave = the last tic there); events are the
// other rows in file order: { tic, type, sector, x, y, health, kills, items, secrets, detail }. Columns by header name.
export function timeline(traceText) {
  const lines = String(traceText ?? '').split(/\r?\n/).filter(l => l.trim() !== '');
  const out = { lastTic: null, visits: [], firstEntry: {}, events: [] };
  if (lines.length < 2) return out;
  const cols = lines[0].split(',');
  const at = c => cols.indexOf(c);
  const iTic = at('tic'), iType = at('type'), iDetail = at('detail');
  const iNum = NUM_FIELDS.map(c => [c, at(c)]);
  let cur = null;
  for (let n = 1; n < lines.length; n++) {
    const f = lines[n].split(',');
    const tic = Number(f[iTic]);
    const type = f[iType];
    if (type === 'tic') {
      const sector = Number(f[at('sector')]);
      if (cur && cur.sector === sector) cur.leave = tic;
      else {
        cur = { sector, enter: tic, leave: tic };
        out.visits.push(cur);
        if (!(sector in out.firstEntry)) out.firstEntry[sector] = tic;
      }
      out.lastTic = tic;
    } else {
      const e = { tic, type };
      for (const [c, i] of iNum) e[c] = i < 0 ? null : Number(f[i]);
      e.detail = parseDetail(iDetail < 0 ? '' : f[iDetail]);
      out.events.push(e);
    }
  }
  return out;
}

const KEY_NAMES = [
  ['blue-card', 'blue keycard'], ['yellow-card', 'yellow keycard'], ['red-card', 'red keycard'],
  ['blue-skull', 'blue skull key'], ['yellow-skull', 'yellow skull key'], ['red-skull', 'red skull key'],
];
// walk-over, switch and gun triggers, once or repeatable; manual doors (DR, D1) and '-' (no activation) are left out
const MILESTONE_TRIGGERS = new Set(['W1', 'S1', 'G1', 'WR', 'SR', 'GR']);

// Milestones of a run: stable anchors with the same id in every run, in tic order (file order on ties).
//   key:<colour>-card|skull   key pickups        secret:<sector>   secret sectors (once each)
//   tag:<tag> | line:<id>     first activation of a W1/S1/G1/WR/SR/GR line (lines.json: an array or { lines }); lines
//                             sharing a tag trigger the same effect, so a tagged line is keyed by its tag (the first
//                             line with that tag counts); untagged lines (tag 0) by line id
//   exit | exit:secret
// -> [{ id, tic, kind, label }]
export function milestones(tl, lines) {
  const byId = new Map((Array.isArray(lines) ? lines : lines?.lines ?? []).map(l => [Number(l.id), l]));
  const seen = new Set();
  const out = [];
  const add = (id, tic, kind, label) => {
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ id, tic, kind, label });
  };
  for (const e of tl.events) {
    if (e.type === 'key') {
      const k = KEY_NAMES[Number(e.detail.card)];
      if (k) add(`key:${k[0]}`, e.tic, 'key', k[1]);
    } else if (e.type === 'secret') {
      add(`secret:${e.sector}`, e.tic, 'secret', `secret sector ${e.sector}`);
    } else if (e.type.startsWith('line_')) {
      const l = byId.get(Number(e.detail.line));
      if (l && MILESTONE_TRIGGERS.has(l.trigger)) {
        const tag = Number(l.tag) || 0;
        if (tag) add(`tag:${tag}`, e.tic, 'line', `${l.trigger} ${l.action} (tag ${tag}, line ${l.id})`);
        else add(`line:${l.id}`, e.tic, 'line', `${l.trigger} ${l.action} (line ${l.id})`);
      }
    } else if (e.type === 'exit') {
      const secret = e.detail.secret === '1';
      add(secret ? 'exit:secret' : 'exit', e.tic, 'exit', secret ? 'secret exit' : 'exit');
    }
  }
  return out.sort((a, b) => a.tic - b.tic);
}
