// The two sim command lines: build-game-data.mjs and explosions.mjs, run as the user runs them (BR3 coverage).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { withSandbox } from '../../test/helpers/sandbox.mjs';
import { buildWad } from '../../test/helpers/build-wad.mjs';

const BUILD = fileURLToPath(new URL('../build-game-data.mjs', import.meta.url));
const EXPL = fileURLToPath(new URL('../explosions.mjs', import.meta.url));
const run = (sb, script, args) => {
  const r = spawnSync(process.execPath, [script, ...args], { cwd: sb.root, env: { ...process.env, ...sb.env }, encoding: 'utf8', timeout: 120000 });
  return { code: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
};

describe('sim/build-game-data.mjs', () => {
  test('doom2 writes the four game data files into --out/doom2', (t) => {
    const sb = withSandbox(t, {});
    const out = join(sb.root, 'game');
    const r = run(sb, BUILD, ['doom2', '--out', out]);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /wrote weapons\.json, monsters\.json, damage\.json, kills\.json to /);
    for (const f of ['weapons', 'monsters', 'damage', 'kills']) assert.ok(existsSync(join(out, 'doom2', `${f}.json`)), f);
  });

  test('a WAD with no prepared map says to prepare one and exits 1', (t) => {
    const sb = withSandbox(t, {});
    const r = run(sb, BUILD, ['nowad', '--out', join(sb.root, 'game')]);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /prepare a map of nowad first/);
  });

  test('a WAD whose PWAD cannot be found names the file', (t) => {
    const sb = withSandbox(t, {});
    mkdirSync(join(sb.paths.runs, 'zz'), { recursive: true });
    writeFileSync(join(sb.paths.runs, 'zz', 'wad.json'), JSON.stringify({ pwads: [{ file: 'zz.wad', path: join(sb.root, 'gone.wad') }] }));
    const r = run(sb, BUILD, ['zz', '--out', join(sb.root, 'game')]);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /zz: cannot find zz\.wad/);
  });

  test('a WAD without DEHACKED uses doom2 and writes nothing', (t) => {
    const sb = withSandbox(t, { wads: { 'plain.wad': buildWad({ lumps: [{ name: 'MAP01', data: '' }] }) } });
    mkdirSync(join(sb.paths.runs, 'plain'), { recursive: true });
    writeFileSync(join(sb.paths.runs, 'plain', 'wad.json'), JSON.stringify({ pwads: [{ file: 'plain.wad' }] }));
    const out = join(sb.root, 'game');
    const r = run(sb, BUILD, ['plain', '--out', out]);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /plain has no DEHACKED: it uses data\/game\/doom2/);
    assert.equal(existsSync(join(out, 'plain')), false);
  });

  test('a WAD with DEHACKED gets its own game data, with the patch noted', (t) => {
    const deh = 'Patch File for DeHackEd v3.0\nDoom version = 21\nPatch format = 6\n\nThing 12 (Imp)\nHit points = 80\n';
    const sb = withSandbox(t, { wads: { 'hard.wad': buildWad({ lumps: [{ name: 'DEHACKED', data: deh }] }) } });
    mkdirSync(join(sb.paths.runs, 'hard'), { recursive: true });
    writeFileSync(join(sb.paths.runs, 'hard', 'wad.json'), JSON.stringify({ pwads: [{ file: 'hard.wad' }] }));
    const out = join(sb.root, 'game');
    const r = run(sb, BUILD, ['hard', '--out', out]);
    assert.equal(r.code, 0, r.stderr);
    const monsters = JSON.parse(readFileSync(join(out, 'hard', 'monsters.json'), 'utf8'));
    assert.deepEqual(monsters.dehacked, ['hard.wad:DEHACKED']);
    assert.equal(monsters.monsters.imp.health, 80);
  });
});

describe('sim/explosions.mjs', () => {
  const HEADER = 'tic,type,x,y,detail';
  const rows = [
    '100,hit,0,0,target=SKEL;id=776;amount=20;target_health=300;source=player;inflictor=MISL;blast=41;part=direct',
    '100,explode,0,0,blast=41;kind=radius;spot=MISL;source=player;bx=0;by=0;direct=SKEL;direct_id=776',
    '100,hit,0,0,target=TROO;id=802;amount=86;target_health=60;source=player;inflictor=MISL;blast=41;part=splash',
    '100,kill,0,0,thing=TROO;id=802;tx=300;ty=400',
    '100,damage,0,0,amount=40;source=player;inflictor=MISL;blast=41;part=splash',
    '186,hit,0,0,target=BOSS;id=10;amount=400;target_health=1000;source=player;inflictor=BFS1;blast=5;part=direct',
    '200,explode,0,0,blast=5;kind=spray;spot=BFE1;source=player',
    '200,hit,0,0,target=BOSS;id=10;amount=70;target_health=600;source=player;inflictor=player;blast=5;part=tracer',
    '200,hit,0,0,target=TROO;id=11;amount=65;target_health=60;source=player;inflictor=player;blast=5;part=tracer',
    '200,kill,0,0,thing=TROO;id=11;tx=300;ty=400',
  ];
  const trace = (sb) => { const p = join(sb.root, 't.csv'); writeFileSync(p, [HEADER, ...rows].join('\n') + '\n'); return p; };

  test('with no trace it prints usage and exits 1', (t) => {
    const sb = withSandbox(t, {});
    const r = run(sb, EXPL, []);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /usage: node sim\/explosions\.mjs <trace\.csv\.\.\.> \[--json\]/);
  });

  test('--json prints the summary with the rockets and the BFG sprays', (t) => {
    const sb = withSandbox(t, {});
    const r = run(sb, EXPL, [trace(sb), '--json']);
    assert.equal(r.code, 0, r.stderr);
    const s = JSON.parse(r.stdout);
    assert.equal(s.files, 1);
    assert.equal(s.rockets, 1);
    assert.equal(s.bfg.sprays, 1);
  });

  test('the text report covers the rockets, what they caught and the BFG sprays', (t) => {
    const sb = withSandbox(t, {});
    const r = run(sb, EXPL, [trace(sb)]);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /^1 traces, 1 rocket explosions \(100% with a direct hit\)/);
    assert.match(r.stdout, /per rocket: .* things caught by splash/);
    assert.match(r.stdout, /by thing caught/);
    assert.match(r.stdout, /BFG: 1 sprays/);
    assert.match(r.stdout, /tracers per thing hit, by type:/);
  });
});
