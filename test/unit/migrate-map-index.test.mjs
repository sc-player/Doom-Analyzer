import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { withSandbox } from '../helpers/sandbox.mjs';

// BL11 AC17: one-off migration of an old B-15 per-category folder (<map>/strg04m/ with index.csv, attempts/,
// analysis/, runs/<mmss.cc>_<nnnnn>/) to the map level (<map>/runs/<mmss.cc>_<file stem>/).
const SCRIPT = fileURLToPath(new URL('../../scripts/migrate-map-index.mjs', import.meta.url));

const OLD_INDEX_HEADER = 'number,source,sha1,recorded,tics,finished,time,timeTics,kills,items,secrets,category,error';
const SHA = (n) => String(n).padStart(40, 'a');
const CATEGORY_M = JSON.stringify({
  name: 'strg04m', wad: 'strg', mapFolder: 'strg04', map: 'MAP04', category: 'm', categoryName: 'UV Max', skill: 4,
  source: 'strg/strg04', pattern: 'strg04m-*.lmp', attemptMinTics: 350,
}, null, 2) + '\n';
const CATEGORY_OS = JSON.stringify({
  name: 'strg04os', wad: 'strg', mapFolder: 'strg04', map: 'MAP04', category: 'os', categoryName: 'NoMo 100S',
  skill: 4, source: 'strg/strg04', pattern: 'strg04os-*.lmp',
}, null, 2) + '\n';

const oldRunJson = (source, number, time, extra = {}) => JSON.stringify({
  source, number, sha1: SHA(number), recorded: '2026-11-23T23:37:24.656Z', time, timeTics: 12956, kills: '224/224',
  items: '43/114', secrets: '3/3', category: 'UV Max', port: 'dsda-doom 0.29.4', traceBuild: 'run-trace 506ee5e',
  tags: [], ...extra,
}, null, 2) + '\n';

const M = 'strg/strg04/strg04m/';
const OS = 'strg/strg04/strg04os/';

// The B-15 layout of strg04m (plus an unrelated file in the map folder).
function oldFiles({ orphan = false, os = false } = {}) {
  const files = {
    [`${M}category.json`]: CATEGORY_M,
    [`${M}index.csv`]: [
      OLD_INDEX_HEADER,
      `2,strg/strg04/strg04m-00002.lmp,${SHA(2)},2026-11-23T02:53:28.401Z,191,false,,,,,,,`,
      `79,strg/strg04/STRG04M-00079.LMP,${SHA(79)},2026-11-23T03:00:00.000Z,13700,true,6:30.60,13671,224/224,40/114,3/3,UV Max,`,
      `0,strg/strg04/strg04m.lmp,${SHA(0)},2026-11-22T03:00:00.000Z,14710,true,7:00.00,14700,224/224,40/114,3/3,UV Max,`,
      `189,strg/strg04/strg04m-00189.lmp,${SHA(189)},2026-11-23T23:37:24.656Z,12960,true,6:10.17,12956,224/224,43/114,3/3,UV Max,`,
    ].join('\n') + '\n',
    [`${M}attempts/attempts.csv`]: 'number,sha1,endTic,endTime,endSector,health,cause,kills,items,secrets\n' +
      `100,${SHA(100)},4157,1:58.77,12,0,death,50,10,1\n`,
    [`${M}analysis/pb.json`]: JSON.stringify({ pb: 'runs/0610.17_00189' }, null, 2) + '\n',
    [`${M}analysis/progress.csv`]: 'date,attempts,finishes,finishRate,bestTime,pbSoFar\n2026-11-23,3,3,1.000,6:10.17,6:10.17\n',
    [`${M}runs/0610.17_00189/run.json`]: oldRunJson('strg/strg04/strg04m-00189.lmp', 189, '6:10.17',
      { tags: ['best', 'route-b'], comment: 'the PB, keep this note' }),
    [`${M}runs/0610.17_00189/notes.md`]: '# 189\n\nGreat route.\n',
    [`${M}runs/0610.17_00189/demo.lmp`]: 'DEMO-189-bytes',
    [`${M}runs/0610.17_00189/trace.csv`]: 'tic,x,y\n0,1,2\n',
    [`${M}runs/0630.60_00079/run.json`]: oldRunJson('strg/strg04/STRG04M-00079.LMP', 79, '6:30.60'),
    [`${M}runs/0630.60_00079/demo.lmp`]: 'DEMO-79-bytes',
    [`${M}runs/0630.60_00079/trace.csv`]: 'tic,x,y\n0,3,4\n',
    [`${M}runs/0700.00_00000/run.json`]: oldRunJson('strg/strg04/strg04m.lmp', 0, '7:00.00'),
    [`${M}runs/0700.00_00000/demo.lmp`]: 'DEMO-0-bytes',
    [`${M}runs/0700.00_00000/trace.csv`]: 'tic,x,y\n0,5,6\n',
    'strg/strg04/map/notes.txt': 'unrelated map notes\n',
  };
  if (orphan) {
    files[`${M}runs/0500.00_00300/run.json`] = JSON.stringify({ number: 300, time: '5:00.00', tags: ['lost'] }, null, 2) + '\n';
    files[`${M}runs/0500.00_00300/demo.lmp`] = 'DEMO-300-bytes';
  }
  if (os) {
    Object.assign(files, {
      [`${OS}category.json`]: CATEGORY_OS,
      [`${OS}index.csv`]: [
        OLD_INDEX_HEADER,
        `7,strg/strg04/strg04os-00007.lmp,${SHA(7)},2026-11-24T03:00:00.000Z,14710,true,7:00.00,14700,0/0,40/114,3/3,NoMo 100S,`,
      ].join('\n') + '\n',
      [`${OS}analysis/pb.json`]: JSON.stringify({ pb: 'runs/0700.00_00007' }, null, 2) + '\n',
      [`${OS}runs/0700.00_00007/run.json`]: oldRunJson('strg/strg04/strg04os-00007.lmp', 7, '7:00.00', { tags: ['nomo'] }),
      [`${OS}runs/0700.00_00007/demo.lmp`]: 'DEMO-7-bytes',
      [`${OS}runs/0700.00_00007/trace.csv`]: 'tic,x,y\n0,7,8\n',
    });
  }
  return files;
}

function oldLayout(t, opts) {
  const files = oldFiles(opts);
  const sb = withSandbox(t, { data: files });
  return { sb, files, mapDir: join(sb.paths.data, 'strg', 'strg04') };
}

function migrate(sb, args) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: sb.root, env: { ...process.env, ...sb.env }, encoding: 'utf8', timeout: 30000,
  });
  return { code: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '', error: r.error };
}

const show = (r) => `exit ${r.code}${r.error ? ` (${r.error.message})` : ''}\nstdout:\n${r.stdout}\nstderr:\n${r.stderr}`;

// relative paths ('/' separators) of every file under dir, sorted
function walk(dir) {
  const out = [];
  const rec = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const abs = join(d, e.name);
      if (e.isDirectory()) rec(abs);
      else out.push(relative(dir, abs).split(sep).join('/'));
    }
  };
  if (existsSync(dir)) rec(dir);
  return out.sort();
}

// path -> 'size mtimeMs sha1' for every file, 'dir' for every folder
function snapshot(dir) {
  const snap = {};
  const rec = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const abs = join(d, e.name);
      const rel = relative(dir, abs).split(sep).join('/');
      if (e.isDirectory()) { snap[rel] = 'dir'; rec(abs); continue; }
      const st = statSync(abs);
      snap[rel] = `${st.size} ${st.mtimeMs} ${createHash('sha1').update(readFileSync(abs)).digest('hex')}`;
    }
  };
  if (existsSync(dir)) rec(dir);
  return snap;
}

const runsOf = (mapDir) => (existsSync(join(mapDir, 'runs')) ? readdirSync(join(mapDir, 'runs')).sort() : []);
const text = (f) => { assert.ok(existsSync(f), `missing ${f}`); return readFileSync(f, 'utf8'); };
const json = (f) => JSON.parse(text(f));

describe('migrate-map-index.mjs (BL11 AC17)', () => {
  test('moves every run folder to <map>/runs/<mmss.cc>_<file stem> with all its files', (t) => {
    const { sb, files, mapDir } = oldLayout(t);
    const r = migrate(sb, [mapDir]);
    assert.equal(r.code, 0, show(r));
    assert.deepEqual(runsOf(mapDir), ['0610.17_strg04m-00189', '0630.60_strg04m-00079', '0700.00_strg04m-00000'], show(r));
    const moves = { '0610.17_00189': '0610.17_strg04m-00189', '0630.60_00079': '0630.60_strg04m-00079',
      '0700.00_00000': '0700.00_strg04m-00000' };
    for (const [from, to] of Object.entries(moves)) {
      const want = Object.keys(files).filter((k) => k.startsWith(`${M}runs/${from}/`)).map((k) => k.slice(`${M}runs/${from}/`.length)).sort();
      assert.deepEqual(walk(join(mapDir, 'runs', to)), want, `files of runs/${to}`);
      for (const f of want.filter((x) => x !== 'run.json')) {
        assert.equal(text(join(mapDir, 'runs', to, f)), files[`${M}runs/${from}/${f}`], `runs/${to}/${f}`);
      }
    }
  });

  test('keeps run.json tags, user keys and notes of a migrated run', (t) => {
    const { sb, files, mapDir } = oldLayout(t);
    const r = migrate(sb, [mapDir]);
    assert.equal(r.code, 0, show(r));
    const dir = join(mapDir, 'runs', '0610.17_strg04m-00189');
    const rj = json(join(dir, 'run.json'));
    assert.deepEqual(rj.tags, ['best', 'route-b']);
    assert.equal(rj.comment, 'the PB, keep this note');
    assert.deepEqual(
      { source: rj.source, number: rj.number, sha1: rj.sha1, time: rj.time },
      { source: 'strg/strg04/strg04m-00189.lmp', number: 189, sha1: SHA(189), time: '6:10.17' },
    );
    assert.equal(text(join(dir, 'notes.md')), files[`${M}runs/0610.17_00189/notes.md`]);
  });

  test('removes the old index.csv, attempts/ and analysis/ and keeps category.json', (t) => {
    const { sb, files, mapDir } = oldLayout(t);
    const r = migrate(sb, [mapDir]);
    assert.equal(r.code, 0, show(r));
    assert.deepEqual(walk(join(mapDir, 'strg04m')), ['category.json'], show(r));
    assert.equal(text(join(mapDir, 'strg04m', 'category.json')), CATEGORY_M);
    assert.equal(text(join(mapDir, 'map', 'notes.txt')), files['strg/strg04/map/notes.txt']);
  });

  test('migrates every old category folder of the map', (t) => {
    const { sb, mapDir } = oldLayout(t, { os: true });
    const r = migrate(sb, [mapDir]);
    assert.equal(r.code, 0, show(r));
    assert.deepEqual(runsOf(mapDir),
      ['0610.17_strg04m-00189', '0630.60_strg04m-00079', '0700.00_strg04m-00000', '0700.00_strg04os-00007'], show(r));
    assert.deepEqual(json(join(mapDir, 'runs', '0700.00_strg04os-00007', 'run.json')).tags, ['nomo']);
    assert.deepEqual(walk(join(mapDir, 'strg04os')), ['category.json']);
    assert.equal(text(join(mapDir, 'strg04os', 'category.json')), CATEGORY_OS);
    assert.deepEqual(walk(join(mapDir, 'strg04m')), ['category.json']);
  });

  test('a second run changes nothing', (t) => {
    const { sb, mapDir } = oldLayout(t, { os: true });
    const r1 = migrate(sb, [mapDir]);
    assert.equal(r1.code, 0, show(r1));
    assert.equal(runsOf(mapDir).length, 4, show(r1));
    const before = snapshot(sb.paths.data);
    const r2 = migrate(sb, [mapDir]);
    assert.equal(r2.code, 0, show(r2));
    assert.deepEqual(snapshot(sb.paths.data), before);
  });

  test('a run folder without an index row is reported and left in place, exit 1', (t) => {
    const { sb, files, mapDir } = oldLayout(t, { orphan: true });
    const r = migrate(sb, [mapDir]);
    assert.deepEqual(runsOf(mapDir), ['0610.17_strg04m-00189', '0630.60_strg04m-00079', '0700.00_strg04m-00000'], show(r));
    const orphan = join(mapDir, 'strg04m', 'runs', '0500.00_00300');
    assert.deepEqual(walk(orphan), ['demo.lmp', 'run.json'], show(r));
    assert.equal(text(join(orphan, 'run.json')), files[`${M}runs/0500.00_00300/run.json`]);
    assert.match(r.stdout + r.stderr, /0500\.00_00300/, show(r));
    assert.equal(r.code, 1, show(r));
  });

  test('without a map dir it prints usage, exits 1 and writes nothing', (t) => {
    const { sb } = oldLayout(t);
    const before = snapshot(sb.paths.data);
    const r = migrate(sb, []);
    assert.match(r.stderr, /usage/i, show(r));
    assert.equal(r.code, 1, show(r));
    assert.deepEqual(snapshot(sb.paths.data), before);
  });
});
