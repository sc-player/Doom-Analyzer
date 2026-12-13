// BL19 AC13/AC14 test helper: STRG MAP04 in a sandbox data dir with the user's runs and another player's runs (`someplayer`):
// finished runs, attempts (attempts.csv and kept traces), the user's pb.json and fight files, and an unprocessed player demo.
// `mapWithOthers(sb, { user, others })`: user: false leaves out the user's rows and files; others: false leaves out the
// player's. The user's files are the same bytes in both. Used by query-cli, query-attempts-as-runs and query-fights tests.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gzipSync } from 'node:zlib';

import { INDEX_COLUMNS } from '../../scripts/lib/category.mjs';
import { toCsv } from '../../scripts/lib/demo.mjs';

const HEADER = 'tic,type,x,y,z,angle,speed,sector,health,armor,weapon,kills,items,secrets,fwd,side,turn,buttons,detail';
const row = ({ tic, type = 'tic', sector = 0, kills = 0, detail = '' }) =>
  `${tic},${type},0.00,0.00,0.00,90.00,0.000,${sector},100,0,1,${kills},0,0,0,0,0,0,${detail}`;
export const trace = rows => [HEADER, ...rows.map(row)].join('\n') + '\n';

export const LINES = [
  { id: 10, special: 38, tag: 3, trigger: 'S1', action: 'Floor lower to lowest adjacent' },
  { id: 11, special: 103, tag: 4, trigger: 'S1', action: 'Door open stay' },
  { id: 12, special: 11, tag: 0, trigger: 'S1', action: 'Exit level' },
];

// a run: tag 3 at t3, tag 4 at t4, exit at end; sectors 1 -> 2 (at t3) -> 3 (at t4); a medikit at tic 5 if medi
export function runTrace({ t3, t4, end, swap = false, medi = false, kills = [], damage = [] }) {
  const ev = [
    { tic: t3, type: 'line_use', sector: 1, detail: 'line=10;special=38;tag=3' },
    { tic: t4, type: 'line_use', sector: 2, detail: 'line=11;special=103;tag=4' },
  ];
  if (swap) { ev[0].tic = t4; ev[1].tic = t3; }
  const rows = [];
  for (let t = 0; t <= end; t++) rows.push({ tic: t, sector: t < t3 ? 1 : t < t4 ? 2 : 3 });
  for (const e of ev) rows.push(e);
  for (const k of kills) rows.push({ tic: k, type: 'kill', sector: 1, detail: 'thing=TROO;type=11;tx=0;ty=0' });
  for (const [tic, amount] of damage) rows.push({ tic, type: 'damage', sector: 1, detail: `amount=${amount};source=TROO;inflictor=BAL1` });
  if (medi) rows.push({ tic: 5, type: 'pickup', sector: 1, detail: 'thing=MEDI;type=60;counted=1;tx=64;ty=32' });
  rows.push({ tic: end, type: 'line_use', sector: 3, detail: 'line=12;special=11;tag=0' });
  rows.push({ tic: end, type: 'exit', sector: 3, detail: 'secret=0' });
  return trace(rows.sort((a, b) => a.tic - b.tic));
}

// a run with tag 3 at t3 and no tag 4 (or tag 4 at t4, when given, with no exit); finished: the exit switch and the exit at end,
// else the trace just stops at end (an attempt, cut short by a death at end)
export function simpleTrace({ t3, end, finished = false, medi = false, t4 = null }) {
  const rows = [];
  for (let t = 0; t <= end; t++) rows.push({ tic: t, sector: t < t3 ? 1 : 2 });
  rows.push({ tic: t3, type: 'line_use', sector: 1, detail: 'line=10;special=38;tag=3' });
  if (t4 != null) rows.push({ tic: t4, type: 'line_use', sector: 2, detail: 'line=11;special=103;tag=4' });
  if (medi) rows.push({ tic: 5, type: 'pickup', sector: 1, detail: 'thing=MEDI;type=60;counted=1;tx=64;ty=32' });
  if (finished) {
    rows.push({ tic: end, type: 'line_use', sector: 3, detail: 'line=12;special=11;tag=0' });
    rows.push({ tic: end, type: 'exit', sector: 3, detail: 'secret=0' });
  }
  return trace(rows.sort((a, b) => a.tic - b.tic));
}

// the same map as query-cli.test.mjs: four 128-wide sectors in a row; regions yard (0, 1), hall (2), exit room (3)
export function withRegions(sb) {
  const md = join(sb.paths.runs, 'strg', 'strg04', 'map');
  const vertices = [], lines = [];
  const v = (x, y) => { const i = vertices.findIndex(p => p.x === x && p.y === y); if (i >= 0) return i; vertices.push({ x, y }); return vertices.length - 1; };
  let id = 0;
  for (let i = 0; i < 4; i++) {
    const x0 = 128 * i, x1 = x0 + 128;
    lines.push({ id: id++, v1: v(x0, 0), v2: v(x1, 0), flags: 1, special: 0, tag: 0, frontSector: i, backSector: null });
    lines.push({ id: id++, v1: v(x1, 128), v2: v(x0, 128), flags: 1, special: 0, tag: 0, frontSector: i, backSector: null });
    if (i === 0) lines.push({ id: id++, v1: v(0, 128), v2: v(0, 0), flags: 1, special: 0, tag: 0, frontSector: 0, backSector: null });
    if (i === 3) lines.push({ id: id++, v1: v(x1, 0), v2: v(x1, 128), flags: 1, special: 0, tag: 0, frontSector: 3, backSector: null });
  }
  for (let i = 0; i < 3; i++) lines.push({ id: 200 + i, v1: v(128 * (i + 1), 0), v2: v(128 * (i + 1), 128), flags: 4, special: 0, tag: 0, frontSector: i, backSector: i + 1 });
  const sectors = [0, 1, 2, 3].map(i => ({ id: i, floor: 0, ceiling: 128, floorTex: 'F', ceilingTex: 'F', light: 160, special: 0, tag: 0 }));
  writeFileSync(join(md, 'map.json'), JSON.stringify({ map: 'MAP04', vertices, lines, sectors }));
  writeFileSync(join(md, 'region-map.json'), JSON.stringify({
    map: 'MAP04', areaRegion: ['yard', 'yard', 'hall', 'exit'],
    regions: [{ id: 'yard', name: 'yard' }, { id: 'hall', name: 'hall' }, { id: 'exit', name: 'exit room' }],
    regionGroups: [{ name: 'front', regions: ['yard', 'hall'] }],
  }));
}

const idx = (file, owner, time, timeTics, complevel) => ({
  ...Object.fromEntries(INDEX_COLUMNS.map(c => [c, ''])),
  file, owner, intended: 'm', source: `strg/strg04/${owner ? `others/${owner}/` : ''}${file}`, recorded: '2026-12-01T10:00:00.000Z',
  wad: 'strg', map: 'MAP04', complevel, tics: String(timeTics + 10), finished: 'true', time, timeTics: String(timeTics),
  category: 'UV Max', satisfied: 'm',
});

// route of the user's run st04m602 (unit keys sorted, as scripts/query.mjs unitsOf writes them): the fight file of the user's view
const FIGHTS = {
  map: 'strg/strg04', reference: 'st04m602',
  fights: [{ id: 'fight-1', name: 'fight 1', from: 'start', to: 'tag:3' }],
  routes: [
    { id: 'record', cat: 'm', fights: ['fight-1'], units: ['tag:3', 'exit+line:12+tag:4'] },
    // an attempts-only route: tag 3 then tag 4, no exit; the player's st04m604 follows it, the user's st04m601 does not
    { id: 'attempts-only', cat: 'm', fights: [], units: ['tag:3', 'tag:4'] },
  ],
};
const FIGHT_DATA = { map: 'strg/strg04', category: 'm', routes: [{ id: 'record', cat: 'm', runs: ['st04m602'], attempts: [], items: [] }], fights: [] };
// the player's own fight data (same shape as the user's): the route `record` with the player's run and attempt on it
const PLAYER_FIGHT_DATA = { map: 'strg/strg04', category: 'm', routes: [{ id: 'record', cat: 'm', runs: ['st04m602'], attempts: ['st04m604'], items: [] }], fights: [] };
// a route only the player's st04m603 follows (tag 3 and the exit line at the end; no tag 4)
const RECORD2 = { id: 'record2', cat: 'm', fights: [], units: ['tag:3', 'exit+line:12'] };

// the same trace with the four ammo columns (clip, shell, misl, cell) before detail: for `ammo <player>/<run>`
const withAmmo = text => {
  const [header, ...rows] = text.trimEnd().split('\n');
  const head = header.replace(',detail', ',ammo_clip,ammo_shell,ammo_misl,ammo_cell,detail');
  return [head, ...rows.map(l => { const f = l.split(','); return [...f.slice(0, 18), '50', '0', '0', '0', f.slice(18).join(',')].join(','); })].join('\n') + '\n';
};

// options: user: false leaves out the user's rows and files (zero-user map); others: false the player's; record2: adds the
// route RECORD2 to fights.json; ammo: the player's st04m603 trace has ammo columns; userSameName: adds a user row for
// st04m605.lmp (no run folder), the same file name as the player's unprocessed demo (BL19 AC17)
export function mapWithOthers(sb, { user = true, others = true, record2 = false, ammo = false, userSameName = false } = {}) {
  const md = join(sb.paths.runs, 'strg', 'strg04');
  const put = (rel, data) => { const p = join(md, ...rel.split('/')); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, data); };
  const putGz = (rel, text) => put(rel, gzipSync(text));
  put('map/lines.json', JSON.stringify(LINES));
  put('map/things.json', '[]');
  withRegions(sb);
  const rows = [];
  if (user) rows.push(idx('st04m602.lmp', '', '0:02.86', 100, '21'));
  if (user && userSameName) rows.push(idx('st04m605.lmp', '', '0:02.90', 102, '21'));
  if (others) rows.push(idx('st04m602.lmp', 'someplayer', '0:02.00', 70, '9'), idx('st04m603.lmp', 'someplayer', '0:02.50', 88, '9'));
  put('index.csv', toCsv(rows, INDEX_COLUMNS));
  if (user) {
    put('runs/0002.86_st04m602/trace.csv', runTrace({ t3: 20, t4: 95, end: 100 }));
    put('strg04m/analysis/pb.json', JSON.stringify({ pb: 'runs/0002.86_st04m602', file: 'st04m602.lmp' }));
    put('strg04m/analysis/fight-data.json', JSON.stringify(FIGHT_DATA, null, 1) + '\n');
    put('attempts.csv', 'file,intended,endTic,endTime,cause\nst04m601.lmp,m,45,0:01.29,death\n');
    putGz('attempts/st04m601.csv.gz', simpleTrace({ t3: 25, end: 45 }));
  }
  if (others) {
    put('runs/someplayer_0002.00_st04m602/trace.csv', runTrace({ t3: 20, t4: 95, end: 160 }));
    const t603 = simpleTrace({ t3: 40, end: 88, finished: true });
    put('runs/someplayer_0002.50_st04m603/trace.csv', ammo ? withAmmo(t603) : t603);
    // st04m604: tag 3 at 20, tag 4 at 95 (75 tics later: its own unit, not merged), dies at 165 (70+ tics after tag 4, so the
    // unit is complete and kept: 0:04.71)
    put('attempts/someplayer/attempts.csv', 'file,intended,endTic,endTime,cause\nst04m604.lmp,m,165,0:04.71,death\n');
    putGz('attempts/someplayer/st04m604.csv.gz', simpleTrace({ t3: 20, t4: 95, end: 165 }));
    put('someplayerm/analysis/fight-data.json', JSON.stringify(PLAYER_FIGHT_DATA, null, 1) + '\n');
    const od = join(sb.paths.demos, 'strg', 'strg04', 'others', 'someplayer');
    mkdirSync(od, { recursive: true });
    writeFileSync(join(od, 'st04m605.lmp'), '');   // an unprocessed player demo: no index row
  }
  put('fights.json', JSON.stringify(record2 ? { ...FIGHTS, routes: [...FIGHTS.routes, RECORD2] } : FIGHTS, null, 1) + '\n');
  return sb;
}
