import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as category from '../../scripts/lib/category.mjs';
import { loadRegistry } from '../../scripts/lib/wads-registry.mjs';
import { toCsv, parseCsv, formatTics, parseAnalysis } from '../../scripts/lib/demo.mjs';
import { buildDemo } from '../helpers/build-demo.mjs';

const {
  CATEGORIES, INDEX_COLUMNS, CATEGORY_KEYS,
  demoTarget, groupByCategory, defaultCategory, categoryDemos,
  indexRow, withReplay, newDemos, mergeIndex, stillRecording,
  ATTEMPT_COLUMNS, RUN_KEYS, PROGRESS_COLUMNS, attemptSummary, attemptRow, runFolderName, runJson, pickPb,
  progressRows, reportLine,
  satisfiedCategories, countsForSpeed, CODE_ORDER,
} = category;

const REG = loadRegistry({
  wads: {
    strg: { files: ['strg.wad'], aliases: ['strg_v1.wad'] },
    e1pwad: { files: ['e1pwad.wad'] },
    scythe2: { files: ['scythe2.wad'] },
  },
  cosmetic: ['music.wad'],
});

const demo = ({
  cmdline = '-iwad "DOOM2.WAD" -file "STRG.wad" ', map = 4, episode = 1, tics = 40, marker = true, footer = true,
} = {}) => buildDemo({ version: 109, skill: 3, episode, map, tics, marker, footer: footer ? { cmdline } : undefined });

const STRG04M = {
  number: 189, wad: 'strg', mapFolder: 'strg04', map: 'MAP04', code: 'm', name: 'strg04m', dir: 'strg/strg04/strg04m',
};

const STRG04M_CATEGORY = {
  name: 'strg04m', wad: 'strg', mapFolder: 'strg04', map: 'MAP04', category: 'm', categoryName: 'UV Max', skill: 4,
  source: 'strg/strg04', pattern: 'strg04m-*.lmp', attemptMinTics: 350,
};

const COLUMNS = ['number', 'source', 'sha1', 'recorded', 'tics', 'finished', 'time', 'timeTics',
  'kills', 'items', 'secrets', 'category', 'error'];
const KEYS = ['name', 'wad', 'mapFolder', 'map', 'category', 'categoryName', 'skill',
  'source', 'pattern', 'attemptMinTics'];

const row = over => ({ ...Object.fromEntries(INDEX_COLUMNS.map(c => [c, ''])), ...over });
const sha1hex = buf => createHash('sha1').update(buf).digest('hex');

// folderExists stub: true for the listed paths; records every call
function exists(...paths) {
  const calls = [];
  const fn = p => { calls.push(p); return paths.includes(p); };
  fn.calls = calls;
  return fn;
}

const E1M1_TARGET = {
  number: 12, wad: 'e1pwad', mapFolder: 'e1pwade1m1', map: 'E1M1', code: '', name: 'e1pwade1m1',
  dir: 'e1pwad/e1pwade1m1/e1pwade1m1',
};

describe('demoTarget (AC1)', () => {
  test('demoTarget resolves a PWAD demo to its category folder', () => {
    assert.deepEqual(demoTarget('strg04m-00189.lmp', demo(), REG), STRG04M);
  });

  test('demoTarget reads only the base name of a path', () => {
    const buf = demo();
    assert.deepEqual(demoTarget('C:\\demos\\strg\\strg04\\strg04m-00189.lmp', buf, REG), STRG04M);
    assert.deepEqual(demoTarget('demos/strg/strg04/strg04m-00189.lmp', buf, REG), STRG04M);
  });

  test('demoTarget uses the registry id, not the footer file name', () => {
    const buf = demo({ cmdline: '-iwad DOOM2.WAD -file STRG_v1.WAD' });
    assert.deepEqual(demoTarget('strg04m-00189.lmp', buf, REG), STRG04M);
  });

  test('demoTarget ignores cosmetic PWADs', () => {
    const buf = demo({ cmdline: '-iwad DOOM2.WAD -file STRG.wad music.wad' });
    assert.deepEqual(demoTarget('strg04m-00189.lmp', buf, REG), STRG04M);
  });

  test('demoTarget names E1M1 maps <id>e1m1', () => {
    const buf = demo({ cmdline: '-iwad "DOOM.WAD" -file "e1pwad.wad"', episode: 1, map: 1 });
    assert.deepEqual(demoTarget('e1pwade1m1-00012.lmp', buf, REG), E1M1_TARGET);
  });

  test('demoTarget uses the IWAD id for an IWAD-only demo', () => {
    const buf = demo({ cmdline: '-iwad "DOOM2.WAD"', map: 1 });
    assert.deepEqual(demoTarget('doom201os-00007.lmp', buf, REG), {
      number: 7, wad: 'doom2', mapFolder: 'doom201', map: 'MAP01', code: 'os', name: 'doom201os',
      dir: 'doom2/doom201/doom201os',
    });
  });

  test('demoTarget rejects an unsupported demo version', () => {
    const buf = demo();
    buf[0] = 255;
    const r = demoTarget('strg04m-00189.lmp', buf, REG);
    assert.match(r.error, /unsupported demo version 255/);
    assert.equal(r.retry, false);
    assert.ok(!('dir' in r));
  });

  test('demoTarget rejects a truncated demo', () => {
    const r = demoTarget('strg04m-00189.lmp', demo({ marker: false, footer: false }), REG);
    assert.match(r.error, /no end marker/);
    assert.equal(r.retry, false);
  });

  test('demoTarget rejects a demo without a footer', () => {
    const r = demoTarget('strg04m-00189.lmp', demo({ footer: false }), REG);
    assert.match(r.error, /footer/i);
    assert.equal(r.retry, false);
  });

  test('demoTarget rejects a footer that names no WAD', () => {
    const r = demoTarget('strg04m-00189.lmp', demo({ cmdline: '-complevel 2' }), REG);
    assert.match(r.error, /no WAD/i);
    assert.equal(r.retry, false);
  });

  test('demoTarget marks an unknown WAD as retryable', () => {
    const r = demoTarget('strg04m-00189.lmp', demo({ cmdline: '-iwad DOOM2.WAD -file mystery.wad' }), REG);
    assert.ok(r.error.includes('mystery'), r.error);
    assert.equal(r.retry, true);
  });

  test('demoTarget rejects a category code outside the DSDA table', () => {
    const buf = demo();
    for (const name of ['strg04zz-00001.lmp', 'strg04mx-00001.lmp']) {
      const r = demoTarget(name, buf, REG);
      assert.match(r.error, /category/i, name);
      assert.equal(r.retry, false, name);
    }
  });

  test('demoTarget rejects a file name without a demo number', () => {
    const buf = demo();
    for (const name of ['strg04m.lmp', 'strg04m-final.lmp']) {
      const r = demoTarget(name, buf, REG);
      assert.match(r.error, /number/i, name);
      assert.equal(r.retry, false, name);
    }
  });
});

describe('groupByCategory (AC2)', () => {
  const m = n => ({ path: `a/strg04m-${String(n).padStart(5, '0')}.lmp`, ...STRG04M, number: n });
  const os = n => ({
    path: `a/strg04os-${String(n).padStart(5, '0')}.lmp`, ...STRG04M, code: 'os', name: 'strg04os',
    dir: 'strg/strg04/strg04os', number: n,
  });

  test('groupByCategory groups by dir in first-seen order', () => {
    const { groups, errors } = groupByCategory([m(1), os(2), m(3), os(4)]);
    assert.deepEqual(groups.map(g => g.dir), ['strg/strg04/strg04m', 'strg/strg04/strg04os']);
    assert.deepEqual(groups.map(g => g.demos.map(d => d.number)), [[1, 3], [2, 4]]);
    assert.deepEqual(errors, []);
  });

  test('groupByCategory returns errored demos separately', () => {
    const e1 = { path: 'x.lmp', error: 'bad', retry: false };
    const e2 = { path: 'y.lmp', error: 'u', retry: true };
    const { groups, errors } = groupByCategory([os(1), e1, m(2), e2]);
    assert.equal(errors.length, 2);
    assert.equal(errors[0], e1);
    assert.equal(errors[1], e2);
    for (const g of groups) {
      assert.ok(!g.demos.includes(e1));
      assert.ok(!g.demos.includes(e2));
    }
    assert.deepEqual(groups.map(g => g.dir), ['strg/strg04/strg04os', 'strg/strg04/strg04m']);
  });

  test('groupByCategory keeps the items as given', () => {
    const items = [m(1), os(2)];
    const { groups } = groupByCategory(items);
    assert.equal(groups[0].demos[0], items[0]);
    assert.equal(groups[1].demos[0], items[1]);
    assert.equal(groups[0].demos[0].path, 'a/strg04m-00001.lmp');
  });

  test('groupByCategory of an empty list is empty', () => {
    assert.deepEqual(groupByCategory([]), { groups: [], errors: [] });
  });
});

describe('defaultCategory (AC3)', () => {
  const TABLE = {
    '': { name: 'UV Speed', skill: 4 }, m: { name: 'UV Max', skill: 4 }, f: { name: 'UV Fast', skill: 4 },
    r: { name: 'UV Respawn', skill: 4 }, t: { name: 'UV Tyson', skill: 4 }, p: { name: 'Pacifist', skill: 4 },
    n: { name: 'NM Speed', skill: 5 }, s: { name: 'NM 100S', skill: 5 }, o: { name: 'NoMo', skill: 4 },
    os: { name: 'NoMo 100S', skill: 4 }, str: { name: 'Stroller', skill: 4 }, col: { name: 'Collector', skill: 4 },
  };

  test('defaultCategory builds category.json from a target', () => {
    const r = defaultCategory(STRG04M);
    assert.deepEqual(r, STRG04M_CATEGORY);
    assert.deepEqual(Object.keys(r), CATEGORY_KEYS);
    assert.deepEqual(CATEGORY_KEYS, KEYS);
  });

  test('defaultCategory of an E1M1 speed target', () => {
    assert.deepEqual(defaultCategory(E1M1_TARGET), {
      name: 'e1pwade1m1', wad: 'e1pwad', mapFolder: 'e1pwade1m1', map: 'E1M1', category: '', categoryName: 'UV Speed',
      skill: 4, source: 'e1pwad/e1pwade1m1', pattern: 'e1pwade1m1-*.lmp', attemptMinTics: 350,
    });
  });

  test('defaultCategory takes names and skills from the DSDA table', () => {
    for (const [code, { name, skill }] of Object.entries(TABLE)) {
      const t = { ...STRG04M, code, name: 'strg04' + code, dir: `strg/strg04/strg04${code}` };
      const r = defaultCategory(t);
      assert.equal(r.categoryName, name, `code '${code}'`);
      assert.equal(r.skill, skill, `code '${code}'`);
      assert.equal(r.category, code, `code '${code}'`);
    }
    assert.deepEqual(CATEGORIES, TABLE);
  });

  test('defaultCategory from a name matches the target form', () => {
    const r = defaultCategory('strg04m', { folderExists: exists('strg/strg04') });
    assert.deepEqual(r, STRG04M_CATEGORY);
    assert.deepEqual(Object.keys(r), CATEGORY_KEYS);
  });

  test('defaultCategory splits a WAD id that ends in a digit', () => {
    const folderExists = exists('scythe2/scythe201');
    const r = defaultCategory('scythe201', { folderExists });
    assert.equal(r.wad, 'scythe2');
    assert.equal(r.mapFolder, 'scythe201');
    assert.equal(r.map, 'MAP01');
    assert.equal(r.category, '');
    assert.equal(r.categoryName, 'UV Speed');
    assert.equal(r.source, 'scythe2/scythe201');
    assert.equal(r.pattern, 'scythe201-*.lmp');
    assert.ok(folderExists.calls.includes('scythe2/scythe201'), JSON.stringify(folderExists.calls));
  });

  test('defaultCategory from a plain name', () => {
    const r = defaultCategory('sunlust03', { folderExists: exists('sunlust/sunlust03') });
    assert.equal(r.wad, 'sunlust');
    assert.equal(r.map, 'MAP03');
    assert.equal(r.source, 'sunlust/sunlust03');
  });

  test('defaultCategory from an E1M1 name', () => {
    const r = defaultCategory('doome1m1m', { folderExists: exists('doom/doome1m1') });
    assert.equal(r.wad, 'doom');
    assert.equal(r.mapFolder, 'doome1m1');
    assert.equal(r.map, 'E1M1');
    assert.equal(r.category, 'm');
    assert.equal(r.source, 'doom/doome1m1');
  });

  test('defaultCategory refuses a name with no demo folder', () => {
    const r = defaultCategory('strg05m', { folderExists: exists() });
    assert.equal(typeof r.error, 'string');
    assert.ok(r.error.includes('strg/strg05'), r.error);
    assert.ok(!('name' in r));
  });

  test('defaultCategory refuses a code outside the DSDA table', () => {
    for (const name of ['strg04zz', 'strg04mx']) {
      const r = defaultCategory(name, { folderExists: exists('strg/strg04') });
      assert.match(r.error, /category/i, name);
    }
    const r = defaultCategory({ ...STRG04M, code: 'zz', name: 'strg04zz' });
    assert.match(r.error, /category/i);
  });

  test('defaultCategory refuses a name without a map number', () => {
    for (const name of ['strg', '']) {
      const r = defaultCategory(name, { folderExists: exists('strg/strg') });
      assert.equal(typeof r.error, 'string', JSON.stringify(name));
      assert.ok(r.error.length > 0, JSON.stringify(name));
    }
  });
});

// From the B-15 code review (R4 item 2): names kept their case, so 'STRG04M' and a registry id 'STRG' made
// folders and patterns that did not match the lower-case ones. Every name is now lower case.
describe('regression: category names kept upper case from file names and registry ids', () => {
  test('regression: defaultCategory kept the case of an upper-case name', () => {
    const folderExists = exists('strg/strg04');
    const r = defaultCategory('STRG04M', { folderExists });
    assert.ok(!r.error, r.error);
    assert.equal(r.name, 'strg04m');
    assert.equal(r.wad, 'strg');
    assert.equal(r.mapFolder, 'strg04');
    assert.equal(r.pattern, 'strg04m-*.lmp');
    assert.equal(r.source, 'strg/strg04');
    assert.ok(folderExists.calls.length > 0, 'folderExists was called');
    for (const p of folderExists.calls) assert.equal(p, p.toLowerCase(), `folderExists('${p}') is lower case`);
  });

  test('regression: demoTarget kept the case of a registry id with capitals', () => {
    const reg = loadRegistry({ wads: { STRG: { files: ['strg.wad'] } } });
    const r = demoTarget('strg04m-00189.lmp', demo(), reg);
    assert.ok(!r.error, r.error);
    assert.equal(r.wad, 'strg');
    assert.equal(r.mapFolder, 'strg04');
    assert.equal(r.name, 'strg04m');
    assert.equal(r.dir, 'strg/strg04/strg04m');
  });
});

describe('categoryDemos (AC4)', () => {
  test("categoryDemos picks the category's lmp files in number order", () => {
    const source = ['strg04m-01000.lmp', 'strg04-00005.lmp', 'strg04os-00003.lmp', 'strg04m-999.lmp',
      'strg04m-00002.lmp', 'notes.txt', 'strg04m-00011.txt', 'strg04m-00012.lmp.bak'];
    assert.deepEqual(categoryDemos(STRG04M_CATEGORY, { source }), [
      'strg/strg04/strg04m-00002.lmp', 'strg/strg04/strg04m-999.lmp', 'strg/strg04/strg04m-01000.lmp',
    ]);
  });

  test('categoryDemos adds the Success subfolder', () => {
    const source = ['strg04m-00002.lmp', 'strg04m-00100.lmp'];
    const success = ['strg04m-00050.lmp', 'strg04m-00002.lmp', 'strg04os-00001.lmp', 'strg04-00009.lmp'];
    assert.deepEqual(categoryDemos(STRG04M_CATEGORY, { source, success }), [
      'strg/strg04/strg04m-00002.lmp',
      'strg/strg04/Success/strg04m/strg04m-00002.lmp',
      'strg/strg04/Success/strg04m/strg04m-00050.lmp',
      'strg/strg04/strg04m-00100.lmp',
    ]);
  });

  test('categoryDemos filters by category code beyond the pattern', () => {
    const cat = { ...STRG04M_CATEGORY, source: 'other/place', pattern: '*.lmp' };
    const source = ['strg04-00001.lmp', 'strg04m-00002.lmp', 'strg04os-00003.lmp', 'strg04mx-00004.lmp'];
    assert.deepEqual(categoryDemos(cat, { source }), ['other/place/strg04m-00002.lmp']);
  });

  test('categoryDemos matches the pattern case-insensitively', () => {
    assert.deepEqual(categoryDemos(STRG04M_CATEGORY, { source: ['STRG04M-00007.LMP'] }),
      ['strg/strg04/STRG04M-00007.LMP']);
  });

  test('categoryDemos lists files without a demo number last', () => {
    assert.deepEqual(categoryDemos(STRG04M_CATEGORY, { source: ['strg04m-final.lmp', 'strg04m-00003.lmp'] }),
      ['strg/strg04/strg04m-00003.lmp', 'strg/strg04/strg04m-final.lmp']);
  });

  test('categoryDemos works without a Success list', () => {
    assert.deepEqual(categoryDemos(STRG04M_CATEGORY, { source: ['strg04m-00001.lmp'] }),
      ['strg/strg04/strg04m-00001.lmp']);
    assert.deepEqual(categoryDemos(STRG04M_CATEGORY, { source: ['strg04m-00001.lmp'], success: [] }),
      ['strg/strg04/strg04m-00001.lmp']);
    assert.deepEqual(categoryDemos(STRG04M_CATEGORY, {}), []);
  });
});

describe('indexRow / withReplay (AC5)', () => {
  const B = demo({ tics: 400 });
  const P = 'C:\\demos\\strg\\strg04\\strg04m-00189.lmp';
  const mtime = new Date('2026-11-23T23:37:24.656Z');
  const REPLAY_FIELDS = ['finished', 'time', 'timeTics', 'kills', 'items', 'secrets', 'category'];

  test('INDEX_COLUMNS lists the index.csv columns in order', () => {
    assert.deepEqual(INDEX_COLUMNS, COLUMNS);
  });

  test('indexRow builds a row from a readable demo', () => {
    const r = indexRow({ path: P, buf: B, mtime });
    assert.deepEqual(r, row({
      number: '189', source: P, sha1: sha1hex(B), recorded: '2026-11-23T23:37:24.656Z', tics: '400',
    }));
    assert.deepEqual(Object.keys(r), INDEX_COLUMNS);
  });

  test('indexRow records the error of an unreadable demo', () => {
    const bad = Buffer.from(B);
    bad[0] = 255;
    const r = indexRow({ path: P, buf: bad, mtime });
    assert.equal(r.sha1, sha1hex(bad));
    assert.equal(r.number, '189');
    assert.equal(r.tics, '');
    assert.equal(r.error, 'unsupported demo version 255');
    for (const c of REPLAY_FIELDS) assert.equal(r[c], '', c);
  });

  test('indexRow records a truncated demo with its tic count', () => {
    const r = indexRow({ path: P, buf: demo({ tics: 120, marker: false, footer: false }), mtime });
    assert.equal(r.tics, '120');
    assert.match(r.error, /no end marker/);
  });

  test('indexRow flags a file name without a demo number', () => {
    const r = indexRow({ path: 'strg04m-final.lmp', buf: B, mtime });
    assert.equal(r.number, '');
    assert.match(r.error, /number/i);
  });

  test('withReplay fills in a finished replay', () => {
    const r = indexRow({ path: P, buf: B, mtime });
    const before = structuredClone(r);
    const play = {
      file: 'strg04m-00189.lmp', finished: true, map: 'MAP04', time: '6:10.17', timeTics: 12956,
      kills: '224/224', items: '43/114', secrets: '3/3', category: 'UV Max', message: '',
    };
    const out = withReplay(r, play);
    assert.deepEqual(out, {
      ...before, finished: 'true', time: '6:10.17', timeTics: '12956', kills: '224/224', items: '43/114',
      secrets: '3/3', category: 'UV Max',
    });
    assert.deepEqual(Object.keys(out), INDEX_COLUMNS);
    assert.deepEqual(r, before);
  });

  test('withReplay records an unfinished replay', () => {
    const r = indexRow({ path: P, buf: B, mtime });
    const play = {
      finished: false, time: '', timeTics: null, kills: '', items: '', secrets: '', category: 'UV Speed', message: '',
    };
    assert.deepEqual(withReplay(r, play), {
      // R4 item 3 (B-15 review): an unfinished replay records no category
      ...r, finished: 'false', time: '', timeTics: '', kills: '', items: '', secrets: '', category: '',
    });
  });
});

// From the B-15 code review (R4 item 3): an unfinished replay got the category dsda-doom guessed for it.
describe('regression: an unfinished replay got a category in index.csv', () => {
  const B = demo({ tics: 400 });
  const mtime = new Date('2026-11-23T23:37:24.656Z');
  const base = () => indexRow({ path: 'strg/strg04/strg04m-00189.lmp', buf: B, mtime });

  test('regression: withReplay recorded a category for an unfinished replay', () => {
    const out = withReplay(base(), {
      finished: false, time: '', timeTics: null, kills: '', items: '', secrets: '', category: 'Pacifist', message: '',
    });
    assert.equal(out.finished, 'false');
    assert.equal(out.category, '');
  });

  test('regression: withReplay must keep the category of a finished replay', () => {
    const out = withReplay(base(), {
      finished: true, time: '6:10.17', timeTics: 12956, kills: '224/224', items: '43/114', secrets: '3/3',
      category: 'Pacifist', message: '',
    });
    assert.equal(out.finished, 'true');
    assert.equal(out.category, 'Pacifist');
  });
});

describe('newDemos / mergeIndex (AC6)', () => {
  const index = () => [
    row({ number: '189', source: 'd/strg04m-00189.lmp', sha1: 'aa', finished: 'true' }),
    row({ number: '100', source: 'd/strg04m-00100.lmp', sha1: 'bb', finished: 'false' }),
  ];

  test('newDemos returns only unseen SHA1s in input order', () => {
    const I = index();
    const dd = row({ number: '50', source: 'd/strg04m-00050.lmp', sha1: 'dd' });
    const cc = row({ number: '7', source: 'd/strg04m-00007.lmp', sha1: 'cc' });
    const cands = [
      row({ number: '189', source: 'd/strg04m-00189.lmp', sha1: 'aa' }),
      row({ number: '100', source: 'd/Success/strg04m/strg04m-00100.lmp', sha1: 'bb' }),
      dd, cc,
    ];
    assert.deepEqual(newDemos(cands, I), [dd, cc]);
  });

  test('newDemos keeps the first of candidates sharing a SHA1', () => {
    const first = row({ number: '7', source: 'd/strg04m-00007.lmp', sha1: 'cc' });
    const second = row({ number: '7', source: 'd/Success/strg04m/strg04m-00007.lmp', sha1: 'cc' });
    const out = newDemos([first, second], index());
    assert.equal(out.length, 1);
    assert.equal(out[0].source, first.source);
  });

  test('newDemos with an empty index returns every distinct SHA1', () => {
    const cands = index();
    assert.deepEqual(newDemos(cands, []), cands);
  });

  test('mergeIndex keeps one row per SHA1 and the existing row wins', () => {
    const I = index();
    const newRows = [
      row({ number: '100', source: 'd/Success/strg04m/strg04m-00100.lmp', sha1: 'bb', finished: 'true' }),
      row({ number: '7', source: 'd/strg04m-00007.lmp', sha1: 'cc' }),
    ];
    const iCopy = structuredClone(I), nCopy = structuredClone(newRows);
    const merged = mergeIndex(I, newRows);
    assert.equal(merged.length, 3);
    const bb = merged.filter(r => r.sha1 === 'bb');
    assert.equal(bb.length, 1);
    assert.equal(bb[0].source, 'd/strg04m-00100.lmp');
    assert.equal(bb[0].finished, 'false');
    assert.deepEqual(I, iCopy);
    assert.deepEqual(newRows, nCopy);
  });

  test('mergeIndex sorts by number, then source', () => {
    const rows = [
      row({ number: '1000', source: 'c/x.lmp', sha1: 's1' }),
      row({ number: '99', source: 'c/y.lmp', sha1: 's2' }),
      row({ number: '999', source: 'c/z.lmp', sha1: 's3' }),
      row({ number: '50', source: 'b/x.lmp', sha1: 's4' }),
      row({ number: '50', source: 'a/x.lmp', sha1: 's5' }),
      row({ number: '', source: 'c/strg04m-final.lmp', sha1: 's6', error: 'no demo number in file name' }),
    ];
    const merged = mergeIndex([], rows);
    assert.deepEqual(merged.map(r => r.number), ['50', '50', '99', '999', '1000', '']);
    assert.deepEqual(merged.slice(0, 2).map(r => r.source), ['a/x.lmp', 'b/x.lmp']);
  });

  test('mergeIndex output survives a CSV round trip', () => {
    const merged = mergeIndex(index(), [
      row({ number: '1', source: 'C:\\demos, old\\strg04m-00001.lmp', sha1: 'ee', error: 'bad "header"' }),
    ]);
    const text = toCsv(merged, INDEX_COLUMNS);
    assert.equal(text.split('\n')[0], INDEX_COLUMNS.join(','));
    assert.deepEqual(parseCsv(text), merged);
    assert.equal(toCsv(parseCsv(text), INDEX_COLUMNS), text);
  });
});

describe('stillRecording (AC7)', () => {
  const NOW = Date.parse('2026-11-27T22:00:00Z');
  const open = () => demo({ marker: false, footer: false, tics: 50 });

  test('stillRecording is true for an open demo modified 10 s ago', () => {
    assert.equal(stillRecording({ buf: open(), mtimeMs: NOW - 10000, now: NOW }), true);
  });

  test('stillRecording is false for an open demo modified an hour ago', () => {
    assert.equal(stillRecording({ buf: open(), mtimeMs: NOW - 3600000, now: NOW }), false);
  });

  test('stillRecording is false for a complete demo of any age', () => {
    const buf = demo();
    for (const mtimeMs of [NOW - 1000, NOW, NOW - 3600000])
      assert.equal(stillRecording({ buf, mtimeMs, now: NOW }), false, String(NOW - mtimeMs));
  });

  test('stillRecording uses a strict 60 s grace by default', () => {
    assert.equal(stillRecording({ buf: open(), mtimeMs: NOW - 59999, now: NOW }), true);
    assert.equal(stillRecording({ buf: open(), mtimeMs: NOW - 60000, now: NOW }), false);
  });

  test('stillRecording honours a custom grace', () => {
    assert.equal(stillRecording({ buf: open(), mtimeMs: NOW - 6000, now: NOW, graceMs: 5000 }), false);
    assert.equal(stillRecording({ buf: open(), mtimeMs: NOW - 4000, now: NOW, graceMs: 5000 }), true);
  });

  test('stillRecording treats a file without a full header as open', () => {
    const partial = demo({ tics: 0, marker: false, footer: false }).subarray(0, 5);
    assert.equal(stillRecording({ buf: Buffer.alloc(0), mtimeMs: NOW - 1000, now: NOW }), true);
    assert.equal(stillRecording({ buf: partial, mtimeMs: NOW - 1000, now: NOW }), true);
    assert.equal(stillRecording({ buf: Buffer.alloc(0), mtimeMs: NOW - 3600000, now: NOW }), false);
  });

  test('stillRecording is false for an unsupported version', () => {
    const buf = open();
    buf[0] = 255;
    assert.equal(stillRecording({ buf, mtimeMs: NOW - 1000, now: NOW }), false);
  });
});

// ---- AC8-AC12 helpers (none of the new exports is used at module top level) ----

const TRACE_HEADER = 'tic,type,x,y,z,angle,speed,sector,health,armor,weapon,kills,items,secrets,fwd,side,turn,buttons,detail';

const traceLine = ({ tic, type = 'tic', sector = 0, health = 100, kills = 0, items = 0, secrets = 0, detail = '' }) =>
  `${tic},${type},0.00,0.00,0.00,90.00,0.000,${sector},${health},0,1,${kills},${items},${secrets},0,0,0,0,${detail}`;

const trace = (lines, eol = '\n') => [TRACE_HEADER, ...lines].join(eol) + eol;

const done = over => row({ finished: 'true', category: 'UV Max', tics: '13331', ...over });
const open = over => row({ finished: 'false', ...over });

const DEATH_LINES = [
  traceLine({ tic: 0, health: 100, sector: 0 }),
  traceLine({ tic: 1, health: 100 }),
  traceLine({ tic: 498, health: 12, sector: 410, kills: 6 }),
  traceLine({ tic: 499, health: 0, sector: 412, kills: 7, items: 3, secrets: 1 }),
];
const DEATH_SUMMARY = {
  endTic: 499, endTime: '0:14.29', endSector: 412, health: 0, cause: 'death', kills: 7, items: 3, secrets: 1,
};

describe('attemptSummary (AC8)', () => {
  test('attemptSummary reports a death from the last tic row', () => {
    assert.deepEqual(attemptSummary(trace(DEATH_LINES)), DEATH_SUMMARY);
  });

  test('attemptSummary treats negative health as a death', () => {
    const r = attemptSummary(trace([traceLine({ tic: 119 }), traceLine({ tic: 120, health: -20, sector: 5 })]));
    assert.equal(r.health, -20);
    assert.equal(r.cause, 'death');
    assert.equal(r.endTic, 120);
  });

  test('attemptSummary reports a reset when health is above 0', () => {
    const r = attemptSummary(trace([
      traceLine({ tic: 4156, health: 40 }),
      traceLine({ tic: 4157, health: 37, sector: 88, kills: 50, items: 10, secrets: 2 }),
    ]));
    assert.deepEqual(r, {
      endTic: 4157, endTime: formatTics(4158), endSector: 88, health: 37, cause: 'reset', kills: 50, items: 10, secrets: 2,
    });
    assert.equal(r.endTime, '1:58.80');
    const one = attemptSummary(trace([traceLine({ tic: 4157, health: 1 })]));
    assert.equal(one.cause, 'reset');
  });

  test('attemptSummary ignores event rows after the last tic row', () => {
    const r = attemptSummary(trace([
      traceLine({ tic: 299, health: 50, sector: 20, kills: 4, items: 2 }),
      traceLine({ tic: 300, health: 50, sector: 20, kills: 4, items: 2 }),
      traceLine({ tic: 301, type: 'damage', sector: 21, health: -5, kills: 4, items: 2, detail: 'source=MT_SHOTGUY;amount=55' }),
      traceLine({ tic: 301, type: 'kill', sector: 21, health: -5, kills: 5, items: 2 }),
    ]));
    assert.equal(r.endTic, 300);
    assert.equal(r.health, 50);
    assert.equal(r.cause, 'reset');
    assert.equal(r.endSector, 20);
    assert.equal(r.kills, 4);
    assert.equal(r.items, 2);
  });

  test('attemptSummary finds columns by header name', () => {
    // health/sector swapped, secrets before kills
    const header = 'tic,type,x,y,z,angle,speed,health,sector,armor,weapon,secrets,kills,items,fwd,side,turn,buttons,detail';
    const line = ({ tic, health, sector, secrets, kills, items }) =>
      `${tic},tic,0.00,0.00,0.00,90.00,0.000,${health},${sector},0,1,${secrets},${kills},${items},0,0,0,0,`;
    const text = [header,
      line({ tic: 9, health: 20, sector: 6, secrets: 0, kills: 2, items: 0 }),
      line({ tic: 10, health: 0, sector: 7, secrets: 1, kills: 3, items: 0 }),
    ].join('\n') + '\n';
    const r = attemptSummary(text);
    assert.equal(r.endSector, 7);
    assert.equal(r.health, 0);
    assert.equal(r.cause, 'death');
    assert.equal(r.kills, 3);
    assert.equal(r.secrets, 1);
  });

  test('attemptSummary reads CRLF traces with blank lines', () => {
    assert.deepEqual(attemptSummary(trace(DEATH_LINES, '\r\n') + '\r\n\r\n'), DEATH_SUMMARY);
  });

  test('attemptSummary returns an error for a trace without tic rows', () => {
    const texts = [
      trace([]),
      trace([traceLine({ tic: 5, type: 'line_use', detail: 'line=1;special=11;tag=0' })]),
      '',
    ];
    for (const t of texts) {
      const r = attemptSummary(t);
      assert.match(r.error, /no tic rows/i);
      assert.deepEqual(Object.keys(r), ['error']);
    }
  });

  test("attemptSummary ends at the real 189 trace's last tic", () => {
    const text = [TRACE_HEADER,
      '12954,tic,-2392.42,2510.84,-264.00,195.47,7.805,566,124,145,8,224,43,3,14,-40,7424,0,',
      '12955,line_use,-2392.42,2510.84,-264.00,215.16,7.356,566,124,145,8,224,43,3,9,-40,3584,2,line=5874;special=11;tag=0',
      '12955,exit,-2392.42,2510.84,-264.00,215.16,7.356,566,124,145,8,224,43,3,9,-40,3584,2,secret=0',
      '12955,tic,-2399.73,2509.99,-264.00,215.16,6.667,566,124,145,8,224,43,3,9,-40,3584,2,',
    ].join('\r\n') + '\r\n';
    const r = attemptSummary(text);
    assert.equal(r.endTic, 12955);
    assert.equal(r.endTime, '6:10.17');
    assert.equal(r.endSector, 566);
    assert.equal(r.health, 124);
    assert.equal(r.kills, 224);
    assert.equal(r.items, 43);
    assert.equal(r.secrets, 3);
  });

  test('attemptRow builds an attempts.csv row of strings', () => {
    const r = row({ number: '100', sha1: 'ab12', source: 'strg/strg04/strg04m-00100.lmp', tics: '500', finished: 'false' });
    const x = attemptRow(r, { ...DEATH_SUMMARY });
    assert.deepEqual(Object.keys(x), ATTEMPT_COLUMNS);
    assert.deepEqual(x, {
      number: '100', sha1: 'ab12', endTic: '499', endTime: '0:14.29', endSector: '412', health: '0', cause: 'death',
      kills: '7', items: '3', secrets: '1',
    });
    assert.deepEqual(parseCsv(toCsv([x], ATTEMPT_COLUMNS)), [x]);
    assert.deepEqual(ATTEMPT_COLUMNS, ['number', 'sha1', 'endTic', 'endTime', 'endSector', 'health', 'cause',
      'kills', 'items', 'secrets']);
  });
});

describe('runFolderName / runJson (AC9)', () => {
  const R = row({
    number: '189', source: 'strg/strg04/strg04m-00189.lmp', sha1: 'c0ffee', recorded: '2026-11-23T23:37:24.656Z', tics: '13331',
  });
  const P = {
    file: 'strg04m-00189.lmp', finished: true, map: 'MAP04', time: '6:10.17', timeTics: 12956,
    kills: '224/224', items: '43/114', secrets: '3/3', category: 'UV Max', message: '',
  };
  // scratch-era run.json shape (no sha1) plus user keys after tags
  const EXISTING = () => ({
    source: 'strg/strg04/strg04m-00189.lmp', number: 189, recorded: '2026-11-23T23:37:24.656Z', time: '6:10.17',
    timeTics: 12956, kills: '224/224', items: '43/114', secrets: '3/3', category: 'UV Max', port: 'dsda-doom',
    traceBuild: 'run-trace 506ee5e', tags: ['x'], rating: 5, comment: 'clean',
  });

  test('runFolderName pads minutes, seconds and number', () => {
    assert.equal(runFolderName('6:10.17', 189), '0610.17_00189');
    assert.equal(runFolderName('0:58.20', 7), '0058.20_00007');
  });

  test('runFolderName accepts the number as a string', () => {
    assert.equal(runFolderName('6:10.17', '189'), '0610.17_00189');
    assert.equal(runFolderName('6:10.17', '00189'), '0610.17_00189');
  });

  test('runFolderName never truncates long times or numbers', () => {
    assert.equal(runFolderName('61:02.03', 5), '6102.03_00005');
    assert.equal(runFolderName('6:10.17', 123456), '0610.17_123456');
  });

  test('runJson builds a new run.json in key order', () => {
    const j = runJson(R, P, { traceBuild: 'run-trace abc1234', port: 'dsda-doom 0.29.4' });
    assert.deepEqual(j, {
      source: 'strg/strg04/strg04m-00189.lmp', number: 189, sha1: 'c0ffee', recorded: '2026-11-23T23:37:24.656Z',
      time: '6:10.17', timeTics: 12956, kills: '224/224', items: '43/114', secrets: '3/3', category: 'UV Max',
      port: 'dsda-doom 0.29.4', traceBuild: 'run-trace abc1234', tags: [],
    });
    assert.deepEqual(Object.keys(j), RUN_KEYS);
    assert.deepEqual(RUN_KEYS, ['source', 'number', 'sha1', 'recorded', 'time', 'timeTics', 'kills', 'items',
      'secrets', 'category', 'port', 'traceBuild', 'tags']);
  });

  test("runJson keeps the user's tags and extra keys", () => {
    const j = runJson(R, P, { traceBuild: 'run-trace abc1234', port: 'p', existing: EXISTING() });
    assert.deepEqual(j.tags, ['x']);
    assert.equal(j.rating, 5);
    assert.equal(j.comment, 'clean');
    assert.equal(j.traceBuild, 'run-trace abc1234');
    assert.equal(j.sha1, 'c0ffee');
    assert.deepEqual(Object.keys(j), [...RUN_KEYS, 'rating', 'comment']);
  });

  test('runJson replaces stale standard fields from the existing file', () => {
    const existing = { ...EXISTING(), time: '9:99.99', timeTics: 1, number: 1, category: 'old' };
    const j = runJson(R, P, { traceBuild: 'run-trace abc1234', port: 'p', existing });
    assert.equal(j.time, '6:10.17');
    assert.equal(j.timeTics, 12956);
    assert.equal(j.number, 189);
    assert.equal(j.category, 'UV Max');
  });

  test('runJson does not mutate its inputs', () => {
    const r = structuredClone(R);
    const p = structuredClone(P);
    const existing = EXISTING();
    const copy = structuredClone(existing);
    const j = runJson(r, p, { traceBuild: 'run-trace abc1234', port: 'p', existing });
    j.tags.push('y');
    assert.deepEqual(r, R);
    assert.deepEqual(p, P);
    assert.deepEqual(existing, copy);
    assert.deepEqual(existing.tags, ['x']);
  });

  test("runJson uses empty tags when the existing tags are not a list, and '' for a missing port", () => {
    const j = runJson(R, P, { traceBuild: 'run-trace abc1234', existing: { tags: 'x' } });
    assert.deepEqual(j.tags, []);
    assert.equal(j.port, '');
  });
});

describe('pickPb (AC10)', () => {
  const SPEED = done({ number: '79', sha1: 's79', time: '5:00.00', timeTics: '10500', category: 'UV Speed' });
  const OPEN = open({ number: '5', sha1: 's5', tics: '9000' });
  const ERR = row({ number: '6', sha1: 's6', error: 'unsupported demo version 255' });
  const ROWS = [
    SPEED,
    done({ number: '250', sha1: 's250', time: '6:10.17', timeTics: '12956' }),
    done({ number: '189', sha1: 's189', time: '6:10.17', timeTics: '12956' }),
    done({ number: '300', sha1: 's300', time: '6:20.00', timeTics: '13300' }),
    OPEN,
    ERR,
  ];

  test('pickPb picks the fastest run of the category, ties to the lower number', () => {
    const pb = pickPb(ROWS, STRG04M_CATEGORY);
    assert.deepEqual(pb, { pb: 'runs/0610.17_00189', number: 189, sha1: 's189', time: '6:10.17', timeTics: 12956 });
    assert.deepEqual(Object.keys(pb), ['pb', 'number', 'sha1', 'time', 'timeTics']);
  });

  test('pickPb compares times as numbers', () => {
    const pb = pickPb([
      done({ number: '2', time: '6:10.17', timeTics: '12956' }),
      done({ number: '3', time: '4:45.69', timeTics: '9999' }),
    ], STRG04M_CATEGORY);
    assert.equal(pb.number, 3);
    assert.equal(pb.pb, 'runs/0445.69_00003');
  });

  test("pickPb uses the category's own name", () => {
    const pb = pickPb(ROWS, { ...STRG04M_CATEGORY, category: '', categoryName: 'UV Speed', name: 'strg04' });
    assert.equal(pb.number, 79);
    assert.equal(pb.pb, 'runs/0500.00_00079');
  });

  test('pickPb returns null without a matching finished run', () => {
    assert.deepEqual(pickPb([], STRG04M_CATEGORY), { pb: null });
    assert.deepEqual(pickPb([SPEED, OPEN, ERR], STRG04M_CATEGORY), { pb: null });
  });

  test('pickPb skips finished rows without a time', () => {
    const pb = pickPb([
      done({ number: '1', time: '', timeTics: '' }),
      done({ number: '2', time: '6:20.00', timeTics: '13300' }),
    ], STRG04M_CATEGORY);
    assert.equal(pb.number, 2);
  });
});

describe('progressRows (AC11)', () => {
  const NY = 'America/New_York';
  const a1 = open({ number: '1', tics: '400', recorded: '2026-11-23T23:30:00.000Z' });
  const a2 = done({ number: '2', time: '6:30.00', timeTics: '13650', recorded: '2026-11-24T01:00:00.000Z' });
  const a3 = open({ number: '3', tics: '200', recorded: '2026-11-24T02:00:00.000Z' });
  const a4 = row({ number: '4', tics: '5000', error: 'no end marker (truncated?)', recorded: '2026-11-24T03:00:00.000Z' });
  const a5 = open({ number: '5', tics: '350', recorded: '2026-11-24T04:59:59.000Z' });
  const b1 = open({ number: '6', tics: '349', recorded: '2026-11-24T05:00:00.000Z' });
  const b2 = open({ number: '7', tics: '5000', recorded: '2026-11-24T15:00:00.000Z' });
  const b3 = open({ number: '8', tics: '1000', recorded: '2026-11-24T16:00:00.000Z' });
  const d1 = open({ number: '9', tics: '100', recorded: '2026-11-25T17:00:00.000Z' });
  const c1 = done({ number: '10', time: '6:00.00', timeTics: '12600', category: 'UV Speed', recorded: '2026-11-26T17:00:00.000Z' });
  const c2 = done({ number: '11', time: '6:10.17', timeTics: '12956', recorded: '2026-11-26T18:00:00.000Z' });
  const c3 = done({ number: '12', time: '6:20.00', timeTics: '13300', recorded: '2026-11-26T19:00:00.000Z' });
  const c4 = open({ number: '13', tics: '800', recorded: '2026-11-26T20:00:00.000Z' });
  const DAYS = () => [a1, a2, a3, a4, a5, b1, b2, b3, d1, c1, c2, c3, c4];
  const SHUFFLED = () => DAYS().reverse();
  // Decision at approval: finishes = finished runs of the category (c1, UV Speed, is an attempt, not a finish)
  const EXPECTED = [
    { date: '2026-11-23', attempts: '3', finishes: '1', finishRate: '0.333', bestTime: '6:30.00', pbSoFar: '6:30.00' },
    { date: '2026-11-24', attempts: '2', finishes: '0', finishRate: '0.000', bestTime: '', pbSoFar: '6:30.00' },
    { date: '2026-11-26', attempts: '4', finishes: '2', finishRate: '0.500', bestTime: '6:10.17', pbSoFar: '6:10.17' },
  ];

  test('progressRows gives one row per local day in date order', () => {
    const out = progressRows(SHUFFLED(), STRG04M_CATEGORY, { timeZone: NY });
    assert.deepEqual(out, EXPECTED);
    for (const r of out) assert.deepEqual(Object.keys(r), PROGRESS_COLUMNS);
    assert.deepEqual(PROGRESS_COLUMNS, ['date', 'attempts', 'finishes', 'finishRate', 'bestTime', 'pbSoFar']);
  });

  test('progressRows groups by the given time zone', () => {
    const out = progressRows(SHUFFLED(), STRG04M_CATEGORY, { timeZone: 'UTC' });
    const d23 = out.find(r => r.date === '2026-11-23');
    const d24 = out.find(r => r.date === '2026-11-24');
    assert.equal(d23.attempts, '1');
    assert.equal(d23.finishes, '0');
    assert.equal(d24.attempts, '4');
    assert.equal(d24.finishes, '1');
  });

  test('progressRows counts finished runs under the attempt minimum', () => {
    const rows = [done({ number: '1', tics: '200', time: '0:05.00', timeTics: '175', recorded: '2026-11-23T17:00:00.000Z' })];
    assert.deepEqual(progressRows(rows, STRG04M_CATEGORY, { timeZone: NY }), [
      { date: '2026-11-23', attempts: '1', finishes: '1', finishRate: '1.000', bestTime: '0:05.00', pbSoFar: '0:05.00' },
    ]);
  });

  test("progressRows honours the category's attemptMinTics", () => {
    const out = progressRows([a1, b2], { ...STRG04M_CATEGORY, attemptMinTics: 1000 }, { timeZone: NY });
    assert.deepEqual(out, [
      { date: '2026-11-24', attempts: '1', finishes: '0', finishRate: '0.000', bestTime: '', pbSoFar: '' },
    ]);
  });

  test('progressRows defaults to the system time zone', () => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    assert.deepEqual(progressRows(DAYS(), STRG04M_CATEGORY), progressRows(DAYS(), STRG04M_CATEGORY, { timeZone: zone }));
  });

  test('progressRows of no countable rows is empty', () => {
    assert.deepEqual(progressRows([], STRG04M_CATEGORY, { timeZone: NY }), []);
    assert.deepEqual(progressRows([a3, a4, b1, d1], STRG04M_CATEGORY, { timeZone: NY }), []);
  });

  test('progressRows output survives a CSV round trip', () => {
    const out = progressRows(SHUFFLED(), STRG04M_CATEGORY, { timeZone: NY });
    assert.deepEqual(parseCsv(toCsv(out, PROGRESS_COLUMNS)), out);
  });
});

describe('reportLine (AC12)', () => {
  test('reportLine reports a finished run and a new PB', () => {
    const o = { file: 'strg04m-00189.lmp', status: 'finished', time: '6:10.17' };
    assert.equal(reportLine({ ...o, newPb: true }), 'strg04m-00189.lmp  finished 6:10.17  NEW PB');
    assert.equal(reportLine({ ...o, newPb: false }), 'strg04m-00189.lmp  finished 6:10.17');
  });

  test("reportLine reports an attempt's end", () => {
    const o = { file: 'strg04m-00100.lmp', status: 'attempt', endTime: '1:58.80', endSector: 412, health: 0, cause: 'death' };
    assert.equal(reportLine(o), 'strg04m-00100.lmp  attempt  ended 1:58.80  sector 412  hp 0  death');
    assert.ok(reportLine({ ...o, health: -20 }).includes('  hp -20  death'));
  });

  test('reportLine reports a short unfinished demo', () => {
    assert.equal(reportLine({ file: 'strg04m-00002.lmp', status: 'short', time: '0:05.46' }), 'strg04m-00002.lmp  short 0:05.46');
  });

  test('reportLine reports skipped demos', () => {
    assert.equal(reportLine({ file: 'strg04m-00189.lmp', status: 'indexed' }), 'strg04m-00189.lmp  already indexed');
    assert.equal(reportLine({ file: 'strg04m-00500.lmp', status: 'recording' }), 'strg04m-00500.lmp  still recording');
  });

  test('reportLine reports errors and replay failures', () => {
    assert.equal(reportLine({ file: 'x-00001.lmp', status: 'error', message: 'unsupported demo version 255' }),
      'x-00001.lmp  error: unsupported demo version 255');
    assert.equal(reportLine({ file: 'x-00002.lmp', status: 'failed', message: 'exit 1: no IWAD' }),
      'x-00002.lmp  replay failed: exit 1: no IWAD');
  });

  test('reportLine prints the base name of a path', () => {
    assert.equal(reportLine({ file: 'C:\\demos\\strg\\strg04\\strg04m-00189.lmp', status: 'indexed' }),
      'strg04m-00189.lmp  already indexed');
    assert.equal(reportLine({ file: 'strg/strg04/Success/strg04m/strg04m-00189.lmp', status: 'indexed' }),
      'strg04m-00189.lmp  already indexed');
  });

  test('reportLine keeps a multi-line message on one line', () => {
    const line = reportLine({ file: 'x-00003.lmp', status: 'failed', message: 'exit 3: boom\r\nat line 2\nend' });
    assert.doesNotMatch(line, /[\r\n]/);
    assert.equal(line, 'x-00003.lmp  replay failed: exit 3: boom at line 2 end');
  });

  // Decision at approval: a finish in another category is noted on the finished line.
  // outcome carries the replay's category and the category folder's categoryName.
  test('reportLine notes a finish in another category', () => {
    const o = {
      file: 'strg04m-00079.lmp', status: 'finished', time: '6:30.60', newPb: false, category: 'UV Speed', categoryName: 'UV Max',
    };
    assert.equal(reportLine(o), 'strg04m-00079.lmp  finished 6:30.60  (UV Speed, not UV Max)');
    assert.equal(reportLine({ ...o, category: 'UV Max' }), 'strg04m-00079.lmp  finished 6:30.60');
  });

  // Decision at approval: unknown status -> '<file>  <status>'
  test('reportLine prints an unknown status as is', () => {
    assert.equal(reportLine({ file: 'strg04m-00189.lmp', status: 'weird' }), 'strg04m-00189.lmp  weird');
  });
});

describe('satisfiedCategories / countsForSpeed (BL11 AC1-AC4)', () => {
  const FLAGS_189 = parseAnalysis(readFileSync(new URL('../fixtures/analysis-189.txt', import.meta.url), 'latin1'));
  const F = (over = {}) => ({ ...FLAGS_189, ...over }); // 189 flags with overrides
  const T = (k, s) => ({ kills: `${k}/${k}`, secrets: `${s}/${s}` });
  // test-local, not CATEGORIES: the label dsda-doom prints -> lettered code
  const LABEL_CODE = {
    'UV Max': 'm', 'UV Tyson': 't', Stroller: 'str', Pacifist: 'p', 'UV Fast': 'f',
    'UV Respawn': 'r', NoMo: 'o', 'NoMo 100S': 'os', 'NM Speed': 'n', 'NM 100S': 's',
  };
  const { category: _omit, ...FLAGS_NO_CATEGORY } = FLAGS_189;

  // speed: expected countsForSpeed(flags); omitted where the plan asserts the set only.
  const CASES = [
    // AC1
    { name: 'a UV Max run satisfies m and counts for UV Speed', flags: F(), totals: T(224, 3), want: ['m'], speed: true },
    { name: 'a UV Max run with tyson weapons also satisfies t', flags: F({ tyson_weapons: 1 }), totals: T(224, 3), want: ['m', 't'], speed: true },
    { name: 'totals may be given as plain numbers', flags: F(), totals: { kills: 224, secrets: 3 }, want: ['m'] },
    // AC2
    { name: 'a run with missed monsters and no special flags is UV Speed only',
      flags: F({ missed_monsters: 5, '100k': 0, tyson_weapons: 1, category: 'UV Speed' }), totals: T(224, 3), want: [], speed: true },
    { name: 'tyson needs no missed monsters, tyson weapons and counted monsters, not 100s',
      flags: F({ '100s': 0, missed_secrets: 1, tyson_weapons: 1, category: 'UV Tyson' }),
      totals: { kills: '224/224', secrets: '2/3' }, want: ['t'], speed: true },
    { name: 'tyson is not satisfied on a map without counted monsters',
      flags: F({ '100s': 0, tyson_weapons: 1, category: 'UV Speed' }), totals: T(0, 0), want: [], speed: true },
    { name: 'a pacifist run with missed monsters satisfies p',
      flags: F({ pacifist: 1, missed_monsters: 3, '100k': 0, category: 'Pacifist' }), totals: T(224, 3), want: ['p'], speed: true },
    { name: 'a stroller run satisfies str and p',
      flags: F({ pacifist: 1, stroller: 1, missed_monsters: 3, '100k': 0, category: 'Stroller' }), totals: T(224, 3),
      want: ['str', 'p'], speed: true },
    { name: 'stroller without pacifist counts as nothing, as the engine clears it',
      flags: F({ stroller: 1, missed_monsters: 3, '100k': 0, category: 'UV Speed' }), totals: T(224, 3), want: [], speed: true,
      checkNotMutated: true },
    { name: 'pacifist and stroller need monsters on the map',
      flags: F({ pacifist: 1, stroller: 1, category: 'UV Speed' }), totals: T(0, 0), want: [], speed: true },
    { name: 'max, tyson, stroller and pacifist together are listed in code order',
      flags: F({ tyson_weapons: 1, pacifist: 1, stroller: 1 }), totals: T(10, 1), want: ['m', 't', 'str', 'p'] },
    { name: 'max is satisfied by secrets alone on a map without counted monsters',
      flags: F({ pacifist: 1 }), totals: T(0, 2), want: ['m'], speed: true },
    { name: 'max is satisfied by counted monsters alone on a map without secrets', flags: F(), totals: T(224, 0), want: ['m'] },
    { name: 'max needs secrets or counted monsters', flags: F({ category: 'UV Speed' }), totals: T(0, 0), want: [], speed: true },
    { name: 'the printed Stroller label adds str and p where monsters are uncounted',
      flags: F({ pacifist: 1, stroller: 1, category: 'Stroller' }), totals: T(0, 0), want: ['str', 'p'] },
    { name: 'the printed Pacifist label adds p where monsters are uncounted',
      flags: F({ pacifist: 1, missed_monsters: 2, '100k': 1, category: 'Pacifist' }), totals: T(0, 0), want: ['p'] },
    // AC3
    { name: 'a nomonsters run with all secrets satisfies o and os, not UV Speed',
      flags: F({ nomonsters: 1, category: 'NoMo 100S' }), totals: T(0, 3), want: ['o', 'os'], speed: false },
    { name: 'a nomonsters run missing a secret satisfies o only',
      flags: F({ nomonsters: 1, '100s': 0, missed_secrets: 1, category: 'NoMo' }),
      totals: { kills: '0/0', secrets: '2/3' }, want: ['o'], speed: false },
    { name: 'nomonsters 100S needs secrets on the map', flags: F({ nomonsters: 1, category: 'NoMo' }), totals: T(0, 0), want: ['o'] },
    { name: 'a fast run under the max rule satisfies f only',
      flags: F({ fast: 1, tyson_weapons: 1, category: 'UV Fast' }), totals: T(224, 3), want: ['f'], speed: false },
    { name: 'a fast run that misses monsters satisfies nothing',
      flags: F({ fast: 1, missed_monsters: 2, '100k': 0, category: 'Other' }), totals: T(224, 3), want: [], speed: false },
    { name: 'a respawn run under the respawn rule satisfies r only',
      flags: F({ respawn: 1, category: 'UV Respawn' }), totals: T(224, 3), want: ['r'], speed: false },
    { name: 'respawn allows missed monsters when every counted kill was made',
      flags: F({ respawn: 1, missed_monsters: 4, category: 'UV Respawn' }), totals: T(224, 3), want: ['r'] },
    { name: 'a respawn run without 100k satisfies nothing',
      flags: F({ respawn: 1, '100k': 0, missed_monsters: 4, category: 'Other' }), totals: T(224, 3), want: [], speed: false },
    { name: 'a respawn run on a map without monsters satisfies nothing',
      flags: F({ respawn: 1, category: 'Other' }), totals: T(0, 0), want: [], speed: false },
    { name: 'the printed UV Respawn label adds r where monsters are uncounted',
      flags: F({ respawn: 1, category: 'UV Respawn' }), totals: T(0, 2), want: ['r'] },
    { name: 'nomonsters with fast satisfies nothing',
      flags: F({ nomonsters: 1, fast: 1, category: 'Other' }), totals: T(0, 3), want: [], speed: false },
    { name: 'fast with respawn satisfies nothing',
      flags: F({ fast: 1, respawn: 1, category: 'Other' }), totals: T(224, 3), want: [], speed: false },
    { name: 'nomonsters, fast and respawn together satisfy nothing',
      flags: F({ nomonsters: 1, fast: 1, respawn: 1, category: 'Other' }), totals: T(0, 3), want: [], speed: false },
    // AC4
    { name: 'a nightmare run with all secrets satisfies n and s',
      flags: F({ skill: 5, category: 'NM 100S' }), totals: T(224, 3), want: ['n', 's'], speed: false },
    { name: 'a nightmare run missing a secret satisfies n only',
      flags: F({ skill: 5, '100s': 0, missed_secrets: 1, category: 'NM Speed' }),
      totals: { kills: '224/224', secrets: '2/3' }, want: ['n'] },
    { name: 'NM 100S needs secrets on the map', flags: F({ skill: 5, category: 'NM Speed' }), totals: T(224, 0), want: ['n'] },
    { name: 'nightmare ignores the fast and respawn flags',
      flags: F({ skill: 5, fast: 1, respawn: 1, category: 'NM 100S' }), totals: T(224, 3), want: ['n', 's'] },
    { name: 'a nightmare run with nomonsters satisfies nothing',
      flags: F({ skill: 5, nomonsters: 1, category: 'Other' }), totals: T(0, 3), want: [], speed: false },
    ...['turbo', 'coop_spawns', 'solo_net', 'reborn'].map((flag) => ({
      name: `a run with ${flag} satisfies nothing`, flags: F({ [flag]: 1, category: 'Other' }), totals: T(224, 3), want: [], speed: false,
    })),
    { name: 'a run dsda-doom calls Other with clean flags satisfies nothing (ExCmd)',
      flags: F({ category: 'Other' }), totals: T(224, 3), want: [], speed: false },
    ...[1, 2, 3].map((skill) => ({
      name: `a skill ${skill} run satisfies nothing`, flags: F({ skill, category: 'Other' }), totals: T(224, 3), want: [], speed: false,
    })),
    ...[['null', null], ['undefined', undefined], ['{}', {}]].map(([label, flags]) => ({
      name: `missing flags (${label}) satisfy nothing`, flags, totals: T(224, 3), want: [], speed: false,
    })),
    { name: 'flags without a category line are judged from the flags alone',
      flags: { ...FLAGS_NO_CATEGORY }, totals: T(224, 3), want: ['m'], speed: true },
    { name: 'the printed label adds its code when totals are missing', flags: F(), totals: undefined, want: ['m'], speed: true },
  ];

  test('CODE_ORDER lists the lettered codes in index order', () => {
    assert.deepEqual(CODE_ORDER, ['m', 't', 'str', 'p', 'f', 'r', 'o', 'os', 'n', 's']);
  });

  for (const c of CASES) {
    test(c.name, () => {
      const before = c.checkNotMutated ? structuredClone(c.flags) : null;
      assert.deepEqual(satisfiedCategories(c.flags, c.totals), c.want);
      if (c.speed !== undefined) assert.equal(countsForSpeed(c.flags), c.speed);
      if (before) assert.deepEqual(c.flags, before, 'flags must not be mutated');
    });
  }

  test('every lettered label printed by dsda-doom is in the satisfied set', () => {
    let checked = 0;
    for (const c of CASES) {
      const label = c.flags?.category;
      if (label in LABEL_CODE) {
        const got = satisfiedCategories(c.flags, c.totals);
        assert.ok(got.includes(LABEL_CODE[label]), `${c.name}: label ${label} -> ${LABEL_CODE[label]} not in ${JSON.stringify(got)}`);
        checked++;
      } else if (label === 'UV Speed') {
        assert.equal(countsForSpeed(c.flags), true, `${c.name}: UV Speed label must count for speed`);
        checked++;
      } else if (label === 'Other') {
        assert.deepEqual(satisfiedCategories(c.flags, c.totals), [], `${c.name}: Other gives []`);
        assert.equal(countsForSpeed(c.flags), false, `${c.name}: Other does not count for speed`);
        checked++;
      }
    }
    assert.ok(checked > 30, `only ${checked} rows checked`);
  });
});
