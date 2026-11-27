import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as category from '../../scripts/lib/category.mjs';
import { loadRegistry } from '../../scripts/lib/wads-registry.mjs';
import { toCsv, parseCsv } from '../../scripts/lib/demo.mjs';
import { buildDemo } from '../helpers/build-demo.mjs';

const {
  CATEGORIES, INDEX_COLUMNS, CATEGORY_KEYS,
  demoTarget, groupByCategory, defaultCategory, categoryDemos,
  indexRow, withReplay, newDemos, mergeIndex, stillRecording,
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
      ...r, finished: 'false', time: '', timeTics: '', kills: '', items: '', secrets: '', category: 'UV Speed',
    });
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
