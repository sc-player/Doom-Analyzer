// Fights in the query CLI (user, 2026-12-04): `fights` lists a map's declared fights (fights.json) or proposes them from
// a run (--propose [run], --write saves fights.json when there is none); `outline <run>` shows the route as milestones
// and fights with what happened in each, and with --weapons the weapon comparison per fight (Doom II game data from
// data/game/doom2; vanilla or boom numbers by the WAD's complevel in data/wads.json). Runs against a sandbox data dir.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { INDEX_COLUMNS } from '../../scripts/lib/category.mjs';
import { parseCsv, toCsv } from '../../scripts/lib/demo.mjs';
import { withSandbox } from '../helpers/sandbox.mjs';
import { mapWithOthers } from '../helpers/others-fixture.mjs';
import { assertShape } from '../helpers/json-shape.mjs';

const CLI = fileURLToPath(new URL('../../scripts/query.mjs', import.meta.url));
const GAME = fileURLToPath(new URL('../../data/game/doom2/', import.meta.url));
const HEADER = 'tic,type,x,y,z,angle,speed,sector,health,armor,weapon,kills,items,secrets,fwd,side,turn,buttons,ammo_clip,ammo_shell,ammo_misl,ammo_cell,detail';
const LINES = [{ id: 10, special: 23, tag: 3, trigger: 'S1', action: 'Floor lower to lowest adjacent' },
  { id: 12, special: 11, tag: 0, trigger: 'S1', action: 'Exit level' }];

// start; shotgun at 100 (kept on the pistol); fight 1: three imps with the pistol (18 shots); chaingun at 900; fight 2: a
// demon and two imps with the chaingun (60 cycles, many misses); the switch (tag 3) at 1500; exit at 2000
function runTrace() {
  const rows = [];
  let shells = 0, clip = 50, weapon = 1;
  const ev = new Map();
  const at = (tic, type, detail, w) => (ev.get(tic) ?? ev.set(tic, []).get(tic)).push({ type, detail, w });
  at(100, 'pickup', 'thing=SHOT;type=27;counted=1;tx=0;ty=0');
  for (const [i, tic] of [[1, 200], [2, 320], [3, 440]]) {
    for (let s = 0; s < 6; s++) at(tic + s * 14, 'fire', `weapon=1;refire=${s ? 1 : 0}`, 1);
    at(tic + 74, 'hit', `target=TROO;id=${i};amount=60;source=player;inflictor=player;target_health=60`, 1);
    at(tic + 74, 'kill', `thing=TROO;type=11;tx=0;ty=0;id=${i}`, 1);
  }
  at(900, 'pickup', 'thing=MGUN;type=29;counted=1;tx=0;ty=0');
  for (let k = 0; k < 60; k++) at(1000 + k * 4, 'fire', `weapon=3;refire=${k ? 1 : 0}`, 3);
  at(1100, 'hit', 'target=SARG;id=4;amount=150;source=player;inflictor=player;target_health=150', 3);
  at(1100, 'kill', 'thing=SARG;type=8;tx=0;ty=0;id=4', 3);
  at(1200, 'hit', 'target=TROO;id=5;amount=60;source=player;inflictor=player;target_health=60', 3);
  at(1200, 'kill', 'thing=TROO;type=11;tx=0;ty=0;id=5', 3);
  at(1210, 'hit', 'target=TROO;id=6;amount=60;source=player;inflictor=player;target_health=60', 3);
  at(1210, 'kill', 'thing=TROO;type=11;tx=0;ty=0;id=6', 3);
  at(1300, 'damage', 'amount=12;source=TROO;inflictor=BAL1', 3);
  at(1500, 'line_use', 'line=10;special=23;tag=3', 3);
  at(2000, 'line_use', 'line=12;special=11;tag=0', 3);
  at(2000, 'exit', 'secret=0', 3);
  let kills = 0;
  for (let t = 0; t <= 2000; t++) {
    if (t === 100) shells = 8;
    if (t === 900) { clip += 20; weapon = 3; }
    const line = (type, detail = '') => `${t},${type},0.00,0.00,0.00,90.00,0.000,1,100,0,${weapon},${kills},0,0,0,0,0,0,${clip},${shells},0,0,${detail}`;
    rows.push(line('tic'));
    for (const e of ev.get(t) ?? []) {
      if (e.type === 'fire') clip--;
      if (e.type === 'kill') kills++;
      rows.push(line(e.type, e.detail));
    }
  }
  return [HEADER, ...rows].join('\n') + '\n';
}

// complevel: the run's recorded complevel in index.csv (user, 2026-12-06: the registry holds no complevel)
function setup(t, { dehacked = false, complevel = '2' } = {}) {
  const sb = withSandbox(t, {});
  const md = join(sb.paths.runs, 'test', 't01');
  const put = (p, text) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); };
  put(join(sb.paths.data, 'wads.json'), JSON.stringify({ wads: { test: { files: ['test.wad'] } } }));
  if (dehacked) put(join(sb.paths.runs, 'test', 'wad.json'), JSON.stringify({ wad: 'test', dehacked: ['test.wad:DEHACKED'] }));
  put(join(md, 'map', 'lines.json'), JSON.stringify(LINES));
  put(join(md, 'map', 'things.json'), '[]');
  const row = { ...Object.fromEntries(INDEX_COLUMNS.map(c => [c, ''])), file: 't01m-00001.lmp', intended: 'm', source: 'test/t01/t01m-00001.lmp',
    recorded: '2026-12-04T10:00:00.000Z', wad: 'test', map: 'MAP01', complevel, tics: '2010', finished: 'true', time: '0:57.14', timeTics: '2000',
    category: 'UV Max', satisfied: 'm' };
  put(join(md, 'index.csv'), toCsv([row], INDEX_COLUMNS));
  put(join(md, 'runs', '0057.14_t01m-00001', 'trace.csv'), runTrace());
  put(join(md, 't01m', 'analysis', 'pb.json'), JSON.stringify({ pb: 'runs/0057.14_t01m-00001', file: 't01m-00001.lmp', time: '0:57.14', timeTics: 2000 }));
  for (const f of ['weapons.json', 'kills.json', 'monsters.json']) {
    mkdirSync(join(sb.paths.data, 'game', 'doom2'), { recursive: true });
    copyFileSync(join(GAME, f), join(sb.paths.data, 'game', 'doom2', f));
  }
  const q = (...args) => spawnSync(process.execPath, [CLI, 'test/t01', ...args, '--cat', 'm'], { env: { ...process.env, DRA_DATA_DIR: sb.paths.data }, encoding: 'utf8' });
  return { sb, md, q };
}

describe('query fights', () => {
  test('--propose: fights between milestones with 3+ kills, from the PB by default', (t) => {
    const { q } = setup(t);
    const r = q('routes', 'fights', '--propose', '--json', '--min-kills', '3');
    assert.equal(r.status, 0, r.stderr);
    const p = JSON.parse(r.stdout);
    assert.equal(p.reference, 't01m-00001');
    assert.deepEqual(p.rows.map(f => [f.name, f.from, f.to]), [['fight 1', 'got:shotgun', 'got:chaingun'], ['fight 2', 'got:chaingun', 'tag:3']]);
  });

  test('--propose by default: every stretch between milestone units is a fight, kills or not', (t) => {
    const { q } = setup(t);
    const r = q('routes', 'fights', '--propose', '--json');
    assert.equal(r.status, 0, r.stderr);
    const p = JSON.parse(r.stdout);
    assert.deepEqual(p.rows.map(f => [f.from, f.to]).slice(0, 3), [['start', 'got:shotgun'], ['got:shotgun', 'got:chaingun'], ['got:chaingun', 'tag:3']]);
  });

  test('--write saves fights.json (never over an existing one); fights lists them with their PB spans', (t) => {
    const { md, q } = setup(t);
    assert.equal(q('routes', 'fights', '--propose', '--write', '--min-kills', '3').status, 0);
    assert.ok(existsSync(join(md, 'fights.json')));
    const again = q('routes', 'fights', '--propose', '--write', '--min-kills', '3');
    assert.notEqual(again.status, 0);
    assert.match(again.stderr, /fights\.json already exists/);
    const list = JSON.parse(q('stats', 'fights', '--json').stdout);
    assert.deepEqual(list.rows.map(f => [f.id, f.startTic, f.endTic]), [['fight-1', 100, 900], ['fight-2', 900, 1500]]);
  });
});

describe('query outline', () => {
  test('without fights.json it says how to make one', (t) => {
    const { q } = setup(t);
    const r = q('run', 'outline', 'pb');
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /fights --propose --write/);
  });

  test('the route as milestones and fights, with kills, damage and attacks per fight', (t) => {
    const { q } = setup(t);
    q('routes', 'fights', '--propose', '--write', '--min-kills', '3');
    const steps = JSON.parse(q('run', 'outline', 'pb', '--json').stdout).rows;
    assert.deepEqual(steps.map(s => s.kind === 'fight' ? `[${s.name}]` : s.id), ['start', 'got:shotgun', '[fight 1]', 'got:chaingun', '[fight 2]', 'tag:3', 'line:12', 'exit']);   // the exit switch is an S1 line
    const f2 = steps.find(s => s.name === 'fight 2');
    assert.deepEqual([f2.stats.kills.length, f2.stats.damage, f2.stats.attacks['3']], [3, 12, 60]);
    assert.deepEqual(steps.find(s => s.name === 'fight 1').stats.attacks, { 1: 18 });
    const text = q('run', 'outline', 'pb').stdout;
    assert.match(text, /fight 2/);
  });

  // regression (2026-12-07): outline fitted the run to every category's routes, so a UV Speed attempt got UV Max's fights
  test('regression: outline only uses the routes of the run\'s category', (t) => {
    const { md, q } = setup(t);
    q('routes', 'fights', '--propose', '--write', '--min-kills', '3');
    const p = join(md, 'fights.json');
    const doc = JSON.parse(readFileSync(p, 'utf8'));
    // the other category's route fits the run further (one more fight), so it would win if it were considered
    doc.fights.push({ id: 'other', name: 'other category stretch', from: 'start', to: 'got:shotgun' });
    doc.routes.unshift({ id: 'other', cat: 'o', reference: null, fights: ['other', ...doc.routes[0].fights] });
    writeFileSync(p, JSON.stringify(doc));
    const r = q('run', 'outline', 'pb');
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stdout, /other category stretch/);
    assert.match(r.stdout, /fight 2/);
  });

  test('--weapons: the RNG model follows the run\'s own recorded complevel (a run at the wrong complevel is analysed as it played)', (t) => {
    const { q } = setup(t, { complevel: '9' });
    q('routes', 'fights', '--propose', '--write', '--min-kills', '3');
    const r = q('run', 'outline', 'pb', '--weapons', '--json');
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assertShape(out, { extras: ['gameData', 'model', 'complevel'], gone: ['steps'] }, 'run outline --weapons');
    assert.deepEqual([out.model, out.complevel], ['boom', 9]);
  });

  test('--weapons: per fight what you did, the model of it, efficiency, alternatives and flags (vanilla by complevel)', (t) => {
    const { q } = setup(t);
    q('routes', 'fights', '--propose', '--write', '--min-kills', '3');
    const r = q('run', 'outline', 'pb', '--weapons', '--json');
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    const f1 = out.rows.find(s => s.name === 'fight 1'), f2 = out.rows.find(s => s.name === 'fight 2');
    assert.equal(out.model, 'vanilla');
    // fight 1: 18 pistol shots (252 tics) where every shot landing would take 3 x 6.13; the shotgun in hand was faster
    assert.equal(f1.weapons.actual.tics, 18 * 14);
    assert.deepEqual(f1.weapons.flags.map(f => f.weapon), ['shotgun']);
    assert.ok(!f1.weapons.alternatives.some(a => a.weapon === 'chaingun'), 'not owned yet');
    // fight 2: 60 chaingun cycles (480 tics) for about 27 bullets of monsters: low efficiency, nothing faster
    assert.equal(f2.weapons.actual.tics, 60 * 8);
    assert.ok(f2.weapons.efficiency < 0.3, String(f2.weapons.efficiency));
    assert.ok(f2.weapons.alternatives.some(a => a.weapon === 'chaingun' && a.switchTics === 0));
    assert.deepEqual(f2.weapons.flags, []);
    const text = q('run', 'outline', 'pb', '--weapons').stdout;
    assert.match(text, /faster: shotgun/);
  });

  test('a WAD with DEHACKED gets a warning that the numbers are Doom II defaults', (t) => {
    const { q } = setup(t, { dehacked: true });
    q('routes', 'fights', '--propose', '--write', '--min-kills', '3');
    const r = q('run', 'outline', 'pb', '--weapons');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /DEHACKED/);
  });
});

describe('query outline --weapons: the WAD\'s own game data', () => {
  test('data/game/<wad> is used when it exists (no DEHACKED warning); it is named in the output', (t) => {
    const { sb, q } = setup(t, { dehacked: true });
    for (const f of ['weapons.json', 'kills.json', 'monsters.json']) {
      mkdirSync(join(sb.paths.data, 'game', 'test'), { recursive: true });
      copyFileSync(join(GAME, f), join(sb.paths.data, 'game', 'test', f));
    }
    q('routes', 'fights', '--propose', '--write', '--min-kills', '3');
    const r = q('run', 'outline', 'pb', '--weapons', '--json');
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stderr, /DEHACKED/);
    assert.equal(JSON.parse(r.stdout).gameData, 'test');
  });
});

// BL16 (2026-12-06): query weapons reads the game data (the WAD's own from its DEHACKED, else Doom II's) for ammo caps,
// each weapon's ammo type and the engine's numbers per attack next to the measured ones; names stay the WAD's (balance.json);
// the advice per monster says whether it is the WAD's own or the Doom II defaults. outline names weapons the WAD's way too.
const STRG_GAME = fileURLToPath(new URL('../../data/game/strg/', import.meta.url));
const ownGame = sb => {
  mkdirSync(join(sb.paths.data, 'game', 'test'), { recursive: true });
  for (const f of ['weapons.json', 'kills.json', 'monsters.json']) copyFileSync(join(STRG_GAME, f), join(sb.paths.data, 'game', 'test', f));
};
const balance = (sb, b) => writeFileSync(join(sb.paths.runs, 'test', 'balance.json'), JSON.stringify(b));

describe('query weapons on the game data (BL16)', () => {
  test('the WAD\'s own game data: ammo caps, ammo type and the engine\'s numbers per attack (a chaingun-slot attack is its 2 shots)', (t) => {
    const { sb, q } = setup(t, { dehacked: true });
    ownGame(sb);
    const r = q('run', 'weapons', 'pb', '--json');
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stderr, /DEHACKED/);
    const w = JSON.parse(r.stdout);
    assert.equal(w.gameData, 'test');
    assert.deepEqual([w.ammo.clip.max, w.ammo.misl.max], [180, 18]);
    const cg = w.rows.find(x => x.weapon === 3), pistol = w.rows.find(x => x.weapon === 1);
    assert.deepEqual(cg.engine, { ammo: 'clip', shots: 2, ammoPerAttack: 2, pellets: 1, ticsPerAttack: 5 });
    assert.deepEqual(pistol.engine, { ammo: 'clip', shots: 2, ammoPerAttack: 2, pellets: 1, ticsPerAttack: 13 });
    const txt = q('run', 'weapons', 'pb');
    assert.equal(txt.status, 0, txt.stderr);
    assert.match(txt.stdout, /^weapon\s+ammo\s+attacks\s+ammo\/att\s+engine ammo\s+tics\/att\s+engine tics\s/m);
    assert.match(txt.stdout, /test game data/);
  });

  test('without its own game data: Doom II\'s, with the DEHACKED warning; without any game data the measured numbers alone', (t) => {
    const { sb, q } = setup(t, { dehacked: true });
    const r = q('run', 'weapons', 'pb', '--json');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /DEHACKED/);
    const w = JSON.parse(r.stdout);
    assert.equal(w.gameData, 'doom2');
    assert.equal(w.ammo.clip.max, 200);
    assert.deepEqual(w.rows.find(x => x.weapon === 3).engine, { ammo: 'clip', shots: 2, ammoPerAttack: 2, pellets: 1, ticsPerAttack: 8 });
    rmSync(join(sb.paths.data, 'game'), { recursive: true, force: true });
    const bare = q('run', 'weapons', 'pb', '--json');
    assert.equal(bare.status, 0, bare.stderr);
    const b = JSON.parse(bare.stdout);
    assert.equal(b.gameData, null);
    assert.equal(b.rows.find(x => x.weapon === 3).engine, null);
  });

  test('names from the WAD\'s balance; each monster\'s advice says whether it is the WAD\'s own or the Doom II defaults', (t) => {
    const { sb, q } = setup(t, { dehacked: true });
    ownGame(sb);
    balance(sb, { weapons: { 3: { name: 'dual-wield' } },
      monsters: { TROO: { use: [{ weapon: 3, why: 'two 9mm guns drop an imp in a few cycles' }] } } });
    const w = JSON.parse(q('run', 'weapons', 'pb', '--json').stdout);
    assert.equal(w.rows.find(x => x.weapon === 3).name, 'dual-wield');
    const imp = w.monsters.find(m => m.sprite === 'TROO'), demon = w.monsters.find(m => m.sprite === 'SARG');
    assert.equal(imp.advice, 'wad');
    assert.equal(demon.advice, 'doom2');
    const txt = q('run', 'weapons', 'pb').stdout;
    assert.match(txt, /^demon\s.*\[Doom II advice\]/m);
    assert.doesNotMatch(txt, /^imp\s.*\[Doom II advice\]/m);
  });

  test('outline --weapons: a fight with no attacks gets no weapon lines; --json carries each fight\'s initial state', (t) => {
    const { q } = setup(t);
    q('routes', 'fights', '--propose', '--write');
    const r = q('run', 'outline', 'pb', '--weapons');
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stdout, /you: 0\.00 s/);
    const steps = JSON.parse(q('run', 'outline', 'pb', '--weapons', '--json').stdout).rows;
    const f2 = steps.find(s => s.kind === 'fight' && s.from === 'got:chaingun');
    assert.deepEqual(f2.stats.stateIn.player, { health: 100, armor: 0, weapon: 1 });   // the chaingun comes up on the fight's first tic
    assert.ok(f2.stats.stateIn.monsters.some(m => m.thing === 'SARG' && m.health === 150 && m.killed));
  });

  test('outline names weapons the WAD\'s way (attacks and the faster weapon)', (t) => {
    const { sb, q } = setup(t);
    balance(sb, { weapons: { 1: { name: '9mm pistol' }, 2: { name: 'boomstick' }, 3: { name: 'dual-wield' } } });
    q('routes', 'fights', '--propose', '--write', '--min-kills', '3');
    const r = q('run', 'outline', 'pb', '--weapons');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /9mm pistol 18/);
    assert.match(r.stdout, /dual-wield 60/);
    assert.match(r.stdout, /faster: boomstick/);
  });
});

describe('query attempts', () => {
  test('attempts and finished runs on the declared fights: entered, through, died or reset there, best and median', async (t) => {
    const { gzipSync } = await import('node:zlib');
    const { md, q } = setup(t);
    q('routes', 'fights', '--propose', '--write', '--min-kills', '3');
    const cut = end => runTrace().split('\n').filter((l, i) => i === 0 || (l && Number(l.split(',')[0]) <= end)).join('\n') + '\n';
    mkdirSync(join(md, 'attempts'), { recursive: true });
    writeFileSync(join(md, 'attempts', 't01m-00002.csv.gz'), gzipSync(cut(1250)));   // dies in fight 2 after 3 kills there
    writeFileSync(join(md, 'attempts', 't01m-00003.csv.gz'), gzipSync(cut(50)));     // resets before the shotgun
    writeFileSync(join(md, 'attempts.csv'), 'file,intended,cause,endTic\n' +
      't01m-00002.lmp,m,death,1250\nt01m-00003.lmp,m,reset,50\nt01m-00004.lmp,m,death,700\nt01m-00005.lmp,o,death,700\n');
    const r = q('stats', 'attempts', '--json');
    assert.equal(r.status, 0, r.stderr);
    const d = JSON.parse(r.stdout);
    assert.deepEqual(d.routes.map(x => [x.id, x.attempts, x.runs]), [['route', 1, 1]]);
    assert.deepEqual(d.routes[0].fights.map(f => [f.id, f.entered, f.through, f.died, f.reset, f.bestTics]),
      [['fight-1', 2, 2, 0, 0, 800], ['fight-2', 2, 1, 1, 0, 600]]);
    const a2 = d.attempts.find(a => a.name === 't01m-00002');
    assert.deepEqual([a2.routes, a2.through.map(c => c.fight), a2.endedIn.fight, a2.endedIn.tics, a2.endedIn.kills], [['route'], ['fight-1'], 'fight-2', 350, 3]);
    // the catalogue: every fight once over every run and attempt (the same as the one route here)
    assert.deepEqual(d.rows.map(f => [f.id, f.entered, f.through, f.died, f.reset]), [['fight-1', 2, 2, 0, 0], ['fight-2', 2, 1, 1, 0]]);
    assert.deepEqual(d.noTrace, ['t01m-00004.lmp']);     // t01m-00005 is another category
    const text = q('stats', 'attempts');
    assert.match(text.stdout, /route route \(t01m-00001\): 1 attempts, 1 finished runs/);
    assert.match(text.stdout, /2 attempts and 1 finished runs; 1 on a route, 1 fit no route/);
    assert.match(text.stdout, /1 attempts without a kept trace/);
  });
});

describe('query fights: routes', () => {
  test('--route adds a run\'s route to fights.json, reusing catalogue fights with the same boundaries', (t) => {
    const { md, q } = setup(t);
    q('routes', 'fights', '--propose', '--write', '--min-kills', '3');
    const r = q('routes', 'fights', '--propose', '--write', '--min-kills', '3', '--route', 'again');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /route again \(2 fights from t01m-00001, 0 new in the catalogue/);
    const doc = JSON.parse(readFileSync(join(md, 'fights.json'), 'utf8'));
    assert.deepEqual(doc.fights.map(f => f.id), ['fight-1', 'fight-2']);
    assert.deepEqual(doc.routes.map(x => [x.id, x.reference, x.fights]),
      [['route', 't01m-00001', ['fight-1', 'fight-2']], ['again', 't01m-00001', ['fight-1', 'fight-2']]]);
    assert.match(q('routes', 'fights', '--propose', '--write', '--route', 'again').stderr, /route again already exists/);
    const list = JSON.parse(q('stats', 'fights', '--json').stdout);
    assert.deepEqual(list.rows.map(f => [f.route, f.id]), [['route', 'fight-1'], ['route', 'fight-2'], ['again', 'fight-1'], ['again', 'fight-2']]);
    // user, 2026-12-06: a run counts on every route it matches; the catalogue counts it once per fight
    const d = JSON.parse(q('stats', 'attempts', '--json').stdout);
    assert.deepEqual(d.routes.map(x => [x.id, x.runs]), [['route', 1], ['again', 1]]);
    assert.deepEqual(d.rows.map(f => [f.id, f.through]), [['fight-1', 1], ['fight-2', 1]]);
  });
});

// BL19 AC10: fight data per owner. A player's run is built into the player's own view (<owner><code>) from the player's
// runs only; the user's fight data is not touched.
describe("query fights: a player's fight data (BL19 AC10)", () => {
  test("fights --build --owner player4 reads that player's runs only, and the user's file is untouched", (t) => {
    const { sb, md, q } = setup(t);
    assert.equal(q('routes', 'fights', '--propose', '--write', '--min-kills', '3').status, 0);
    assert.equal(q('stats', 'fights', '--build').status, 0);
    const userFd = join(md, 't01m', 'analysis', 'fight-data.json');
    const userBytes = readFileSync(userFd);
    // a player's finished run of the same map and code, with its own trace folder and index row
    const idx = join(md, 'index.csv');
    const userRow = parseCsv(readFileSync(idx, 'utf8'))[0];
    const playerRow = { ...userRow, file: 't01m-00002.lmp', owner: 'player4', source: 'test/t01/others/player4/t01m-00002.lmp',
      time: '0:50.00', timeTics: '1800', tics: '1800' };
    writeFileSync(idx, toCsv([userRow, playerRow], INDEX_COLUMNS));
    mkdirSync(join(md, 'runs', 'player4_0050.00_t01m-00002'), { recursive: true });
    writeFileSync(join(md, 'runs', 'player4_0050.00_t01m-00002', 'trace.csv'), runTrace());
    const r = q('stats', 'fights', '--build', '--owner', 'player4');
    assert.equal(r.status, 0, r.stderr);
    const pfd = join(md, 'player4m', 'analysis', 'fight-data.json');
    assert.ok(existsSync(pfd), 'player4m/analysis/fight-data.json');
    const text = readFileSync(pfd, 'utf8');
    const data = JSON.parse(text);
    assert.deepEqual([data.summary.runs, data.summary.attempts], [1, 0]);
    // the map's route reference is the user's run and is copied into every view; the player's runs are what counts here
    const names = data.runs.map(r => r.name);
    assert.equal(names.length, 1, `the player's one run (${names})`);
    assert.ok(names[0].includes('t01m-00002'), `the player's own run is in its fight data (${names[0]})`);
    assert.ok(data.routes.length > 0 && data.routes.every(r => r.runs.length === 1 && r.runs[0] === names[0]),
      `each route lists only the player's run (${JSON.stringify(data.routes.map(r => r.runs))})`);
    assert.ok(!data.attempts.some(a => a.name.includes('t01m-00001')), "the user's run is not an attempt of the player");
    assert.deepEqual(readFileSync(userFd), userBytes, "the user's fight data unchanged");
  });
});

// BL19 AC13 + AC14 + AC15: a player's run in outline (the complevel is the run's own row, 9, not the user's 21), the fight files
// of a map with other players' rows, and the routes' references (fixture: test/helpers/others-fixture.mjs)
const runCli = (sb, args) => spawnSync(process.execPath, [CLI, 'strg/strg04', ...args], { env: { ...process.env, ...sb.env }, encoding: 'utf8' });
const mapDir = sb => join(sb.paths.runs, 'strg', 'strg04');
const runNamed = (list, stem) => list.some(n => new RegExp(`(^|[/_])${stem}$`).test(n));

describe('query fights: other players\' runs (BL19 AC13, AC14, AC15)', () => {
  test('fights --build produces the same files with and without the others\' rows', (t) => {
    // not fights --propose --write: the fixture already has fights.json (the route --build needs), which --write refuses to replace
    const outputs = [true, false].map(others => {
      const sb = withSandbox(t, {}); mapWithOthers(sb, { others });
      const r = spawnSync(process.execPath, [CLI, 'strg/strg04', 'stats', 'fights', '--build', '--cat', 'm'], { env: { ...process.env, ...sb.env }, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      const dir = join(sb.paths.runs, 'strg', 'strg04');
      return [readFileSync(join(dir, 'strg04m', 'analysis', 'fight-data.json'), 'utf8'), readFileSync(join(dir, 'fights.json'), 'utf8')];
    });
    assert.deepEqual(outputs[0], outputs[1]);
  });

  test('outline someplayer/st04m603 --weapons --json: the complevel is the player\'s own row (9), not the user\'s (21)', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    for (const f of ['weapons.json', 'kills.json', 'monsters.json']) {
      mkdirSync(join(sb.paths.data, 'game', 'doom2'), { recursive: true });
      copyFileSync(join(GAME, f), join(sb.paths.data, 'game', 'doom2', f));
    }
    const r = runCli(sb, ['run', 'outline', 'someplayer/st04m603', '--weapons', '--json', '--cat', 'm']);
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    // complevel 9 is boom (the model is vanilla only below 7); the user's 21 would be boom too, so the complevel is what tells
    assert.deepEqual([out.complevel, out.model], [9, 'boom']);
  });

  test('fights --propose someplayer/st04m603 names the player\'s run as the reference when the user never followed that route', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const r = runCli(sb, ['routes', 'fights', '--propose', 'someplayer/st04m603', '--cat', 'm', '--json']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(JSON.parse(r.stdout).reference, 'someplayer/st04m603');
  });

  test('fights --build --owner someplayer writes that player\'s fight-data with the same keys as the user\'s, and the player\'s stats for each route they used', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    assert.equal(runCli(sb, ['stats', 'fights', '--build', '--owner', 'someplayer', '--cat', 'm']).status, 0);
    assert.equal(runCli(sb, ['stats', 'fights', '--build', '--cat', 'm']).status, 0);
    const userText = readFileSync(join(mapDir(sb), 'strg04m', 'analysis', 'fight-data.json'), 'utf8');
    const user = JSON.parse(userText);
    const player = JSON.parse(readFileSync(join(mapDir(sb), 'someplayerm', 'analysis', 'fight-data.json'), 'utf8'));
    assert.deepEqual(Object.keys(player).sort(), Object.keys(user).sort());
    // BL23 AC6b: each owner lists the routes its own runs followed, so the files list different routes; a route in both has the same keys
    for (const u of user.routes) assert.deepEqual(Object.keys(player.routes.find(r => r.id === u.id) ?? {}).sort(), Object.keys(u).sort(), u.id);
    assert.ok(player.routes.length >= user.routes.length);
    const rec = player.routes.find(r => r.id === 'record');
    assert.ok(rec && runNamed(rec.runs, 'st04m602'), `the player's run on record (${JSON.stringify(rec?.runs)})`);
    // st04m604 is tag 3 then tag 4 with no exit: it follows the attempts-only route, not record (which needs the exit line)
    const att = player.routes.find(r => r.id === 'attempts-only');
    assert.ok(att && runNamed(att.attempts, 'st04m604'), `the player's attempt on attempts-only (${JSON.stringify(att?.attempts)})`);
    assert.ok(rec && !runNamed(rec.attempts, 'st04m604'), `the player's attempt is not on record (${JSON.stringify(rec?.attempts)})`);
    assert.doesNotMatch(userText, /someplayer/);
  });

  test('a route the user never followed has no user counts: the user\'s fight-data lists its route with zero runs and no reference from a player', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb, { record2: true });
    const b = runCli(sb, ['stats', 'fights', '--build', '--cat', 'm', '--json']);
    assert.equal(b.status, 0, b.stderr);
    const text = readFileSync(join(mapDir(sb), 'strg04m', 'analysis', 'fight-data.json'), 'utf8');
    const rec2 = JSON.parse(text).routes.find(r => r.id === 'record2');
    assert.ok(rec2, 'record2 is listed in the user\'s fight-data');
    // no run of the user's finished record2; the user's own attempt st04m601 (tag 3, then death) completed no unit, so it is on no route (BL27); the player's attempt is not
    assert.deepEqual([rec2.runs, rec2.attempts], [[], []]);
    assert.doesNotMatch(text, /someplayer/);
  });

  test('the reference of a route is named the same way in fights.json and in every fight-data.json that uses it', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    rmSync(join(mapDir(sb), 'fights.json'));
    assert.equal(runCli(sb, ['routes', 'fights', '--propose', '--write', '--route', 'record', '--cat', 'm']).status, 0);
    assert.equal(runCli(sb, ['stats', 'fights', '--build', '--cat', 'm']).status, 0);
    assert.equal(runCli(sb, ['stats', 'fights', '--build', '--owner', 'someplayer', '--cat', 'm']).status, 0);
    const ref = JSON.parse(readFileSync(join(mapDir(sb), 'fights.json'), 'utf8')).routes.find(r => r.id === 'record').reference;
    assert.equal(typeof ref, 'string', 'fights.json names a reference for record');
    const refIn = dir => JSON.parse(readFileSync(join(mapDir(sb), dir, 'analysis', 'fight-data.json'), 'utf8')).routes.find(r => r.id === 'record').reference;
    assert.deepEqual([refIn('strg04m'), refIn('someplayerm')], [ref, ref]);
  });
});

// BL19 AC19: fight-data.json stays bare for a player's fights (the owner is the folder, someplayerm/analysis/)
describe('query fights: a player\'s run names in fight-data stay bare (BL19 AC19)', () => {
  test('fights --build --owner someplayer writes bare run names in someplayerm/analysis/fight-data.json', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const b = spawnSync(process.execPath, [CLI, 'strg/strg04', 'stats', 'fights', '--build', '--owner', 'someplayer', '--cat', 'm'], { env: { ...process.env, ...sb.env }, encoding: 'utf8' });
    assert.equal(b.status, 0, b.stderr);
    const text = readFileSync(join(sb.paths.runs, 'strg', 'strg04', 'someplayerm', 'analysis', 'fight-data.json'), 'utf8');
    const doc = JSON.parse(text);
    const keyed = [];
    const walk = (v, key) => {
      if (typeof v === 'string' && ['runs', 'attempts', 'through', 'endedIn'].includes(key)) keyed.push(v);
      if (Array.isArray(v)) v.forEach(x => walk(x, key));
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, k);
    };
    walk(doc, '');
    assert.ok(keyed.length > 0, 'the fight data names some run');
    assert.deepEqual(keyed.filter(s => !/^st04m60\d$/.test(s)), [], 'run/attempt names that are not bare stems');
    assert.doesNotMatch(text, /someplayer\//);
  });
});

// BL22 AC3: the fights proposal moved to the routes group (`routes fights --propose [<run>] [--write] [--route R] [--min-kills N]`)
describe('routes fights (BL22 AC3)', () => {
  test('routes fights --propose drafts the same fights the flat command did', (t) => {
    const { q } = setup(t);
    const r = q('routes', 'fights', '--propose', '--json', '--min-kills', '3');
    assert.equal(r.status, 0, r.stderr);
    const p = JSON.parse(r.stdout);
    assert.equal(p.reference, 't01m-00001');
    assert.deepEqual(p.rows.map(f => [f.name, f.from, f.to]), [['fight 1', 'got:shotgun', 'got:chaingun'], ['fight 2', 'got:chaingun', 'tag:3']]);
  });

  test('routes fights --propose <run> --write saves fights.json with the proposed fights and refuses to replace it', (t) => {
    const { md, q } = setup(t);
    assert.equal(q('routes', 'fights', '--propose', 'pb', '--write', '--min-kills', '3').status, 0);
    const doc = JSON.parse(readFileSync(join(md, 'fights.json'), 'utf8'));
    assert.ok(doc.routes[0].fights.length > 0, 'fights proposed');
    assert.equal(doc.routes[0].reference, 't01m-00001');
    const again = q('routes', 'fights', '--propose', '--write', '--min-kills', '3');
    assert.notEqual(again.status, 0);
    assert.match(again.stderr, /fights\.json already exists/);
  });

  test('routes fights --propose --write --route R adds the route to an existing catalogue', (t) => {
    const { md, q } = setup(t);
    q('routes', 'fights', '--propose', '--write', '--min-kills', '3');
    const r = q('routes', 'fights', '--propose', '--write', '--min-kills', '3', '--route', 'again');
    assert.equal(r.status, 0, r.stderr);
    const doc = JSON.parse(readFileSync(join(md, 'fights.json'), 'utf8'));
    assert.ok(doc.routes.some(x => x.id === 'again'), 'route again is in fights.json');
  });

  test('routes fights without --propose is a usage error naming stats fights', (t) => {
    const { q } = setup(t);
    const r = q('routes', 'fights');
    assert.equal(r.status, 1);
    assert.ok(r.stderr.includes('stats fights'), r.stderr);
    assert.equal(r.stdout, '');
  });

  test('routes fights --propose --owner someplayer is a usage error naming --owner and <player>/<run>', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const r = runCli(sb, ['routes', 'fights', '--propose', '--owner', 'someplayer', '--cat', 'm']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /--owner/);
    assert.match(r.stderr, /<player>\/<run>/);
    assert.doesNotMatch(r.stderr, /unknown command/);
    assert.equal(r.stdout, '');
  });

  for (const flags of [['--propose'], ['--propose', '--write'], ['--propose', '--write', '--route', 'again'], ['--write'], ['--route', 'again']]) {
    test(`the flat fights ${flags.join(' ')} is a usage error saying it moved to routes fights --propose`, (t) => {
      const { md, q } = setup(t);
      const r = q('fights', ...flags);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /moved/);
      assert.ok(r.stderr.includes('routes fights --propose'), r.stderr);
      assert.equal(r.stdout, '');
      assert.ok(!existsSync(join(md, 'fights.json')), 'nothing written');
    });
  }

  test('stats fights lists the declared fights', (t) => {
    const { q } = setup(t);
    q('routes', 'fights', '--propose', '--write', '--min-kills', '3');
    const list = JSON.parse(q('stats', 'fights', '--json').stdout);
    assert.deepEqual(list.rows.map(f => [f.id, f.startTic, f.endTic]), [['fight-1', 100, 900], ['fight-2', 900, 1500]]);
  });
});

// BL22 AC10: stats fights is the PB view and --describe (the flat fights without --build, moved); the catalogue forms stay
// under routes fights.
describe('query fights: stats fights (BL22 AC10)', () => {
  for (const flags of [[], ['--describe']]) {
    test(`the flat fights ${flags.join(' ')} is a usage error saying it moved to stats fights`, (t) => {
      const { q } = setup(t);
      q('routes', 'fights', '--propose', '--write', '--min-kills', '3');
      const r = q('fights', ...flags);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /moved/);
      assert.ok(r.stderr.includes('stats fights'), r.stderr);
      assert.equal(r.stdout, '');
    });
  }

  for (const flags of [['--propose'], ['--write'], ['--propose', '--route', 'again'], ['--propose', '--write']]) {
    test(`stats fights ${flags.join(' ')} is a usage error naming routes fights`, (t) => {
      const { md, q } = setup(t);
      const r = q('stats', 'fights', ...flags);
      assert.equal(r.status, 1);
      assert.ok(r.stderr.includes('routes fights'), r.stderr);
      assert.doesNotMatch(r.stderr, /unknown command/);
      assert.equal(r.stdout, '');
      assert.ok(!existsSync(join(md, 'fights.json')), 'nothing written');
    });
  }

  test('stats fights --owner someplayer (without --build) is a usage error mentioning --owner', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const r = runCli(sb, ['stats', 'fights', '--owner', 'someplayer', '--cat', 'm']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /--owner/);
    assert.doesNotMatch(r.stderr, /unknown command/);
    assert.equal(r.stdout, '');
  });

  test('stats fights --describe lists the milestones and the fights', (t) => {
    const { q } = setup(t);
    q('routes', 'fights', '--propose', '--write', '--min-kills', '3');
    const r = q('stats', 'fights', '--describe');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^milestones\n/);
  });

  test('stats with no command lists fights', (t) => {
    const { q } = setup(t);
    const r = q('stats');
    assert.equal(r.status, 1);
    const line = r.stderr.split(/\r?\n/).find(l => /^stats needs a command/.test(l)) || '';
    assert.match(line, /\bfights\b/);
  });
});

// BL22 AC11: stats fights --build (the flat fights --build, moved; category.mjs spawns it). The flat fights is gone.
describe('query fights: stats fights --build (BL22 AC11)', () => {
  test('stats fights --build prints the one-line report and writes the view\'s fight-data.json', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const r = runCli(sb, ['stats', 'fights', '--build', '--cat', 'm']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout.trim(), /^wrote .*fight-data\.json: \d+ runs, \d+ attempts \(.*\)$/);
    assert.ok(existsSync(join(mapDir(sb), 'strg04m', 'analysis', 'fight-data.json')));
  });

  test('stats fights --build --owner someplayer writes that player\'s fight-data.json', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    rmSync(join(mapDir(sb), 'someplayerm', 'analysis', 'fight-data.json'), { force: true });
    const r = runCli(sb, ['stats', 'fights', '--build', '--owner', 'someplayer', '--cat', 'm']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /someplayerm.analysis.fight-data\.json: \d+ runs, \d+ attempts/);
    assert.ok(existsSync(join(mapDir(sb), 'someplayerm', 'analysis', 'fight-data.json')));
  });

  for (const flags of [[], ['--build'], ['--build', '--cat', 'm'], ['--build', '--owner', 'someplayer', '--cat', 'm'], ['--describe']]) {
    test(`the flat fights ${flags.join(' ')} is gone: a usage error naming stats fights and routes fights`, (t) => {
      const sb = withSandbox(t, {}); mapWithOthers(sb);
      const before = existsSync(join(mapDir(sb), 'strg04m', 'analysis', 'fight-data.json')) ? readFileSync(join(mapDir(sb), 'strg04m', 'analysis', 'fight-data.json'), 'utf8') : null;
      const r = runCli(sb, ['fights', ...flags]);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /moved/);
      assert.ok(r.stderr.includes('stats fights'), r.stderr);
      assert.ok(r.stderr.includes('routes fights'), r.stderr);
      assert.equal(r.stdout, '');
      const after = existsSync(join(mapDir(sb), 'strg04m', 'analysis', 'fight-data.json')) ? readFileSync(join(mapDir(sb), 'strg04m', 'analysis', 'fight-data.json'), 'utf8') : null;
      assert.equal(after, before, 'nothing written');
    });
  }
});
