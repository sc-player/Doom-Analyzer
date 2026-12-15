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
  demoTarget, groupByMap, defaultCategory,
  indexRow, withReplay, mergeIndex, stillRecording, intendedCode, identityOf,
  ATTEMPT_COLUMNS, RUN_KEYS, PROGRESS_COLUMNS, attemptSummary, attemptRow, runFolderName, runJson, pickPb,
  attemptCutoff, progressRows, reportLine, countsFor, mapViews,
  satisfiedCategories, CODE_ORDER,
  folderReference, mismatchOf, checkCategory, applyIntent, mapDemoFiles,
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

// demoTarget result: the map a demo belongs to (BL11 AC6)
const STRG04M = {
  wad: 'strg', mapFolder: 'strg04', map: 'MAP04', intended: 'm', stem: 'strg04m-00189', dir: 'strg/strg04',
};

// view category.json (BL11 AC12)
const STRG04M_VIEW = {
  name: 'strg04m', wad: 'strg', mapFolder: 'strg04', map: 'MAP04', category: 'm', categoryName: 'UV Max', skill: 4,
  source: 'strg/strg04', attemptMinTics: null,
};

const COLUMNS = ['file', 'owner', 'intended', 'source', 'sha1', 'recorded', 'wad', 'map', 'complevel', 'tics', 'finished', 'time', 'timeTics',
  'kills', 'items', 'secrets', 'category', 'satisfied', 'error', 'check', 'milestones'];   // check: BL18; milestones: BL24 AC8
const KEYS = ['name', 'wad', 'mapFolder', 'map', 'category', 'categoryName', 'skill', 'source', 'attemptMinTics'];

const row = over => ({ ...Object.fromEntries(INDEX_COLUMNS.map(c => [c, ''])), ...over });
const sha1hex = buf => createHash('sha1').update(buf).digest('hex');

const pad = n => String(n).padStart(5, '0');
const fileOf = (intended, n) => `strg04${intended}-${pad(n)}.lmp`;
// finished / unfinished map-level rows (all strings); sha1 's<intended><n>'
const fin = ({ intended = 'm', n, ...over }) => row({ file: fileOf(intended, n), intended,
  source: `strg/strg04/${fileOf(intended, n)}`, sha1: `s${intended}${n}`, finished: 'true', category: 'UV Max',
  satisfied: 'm', tics: '13331', ...over });
const unf = ({ intended = 'm', n, ...over }) => row({ file: fileOf(intended, n), intended,
  source: `strg/strg04/${fileOf(intended, n)}`, sha1: `s${intended}${n}`, finished: 'false', ...over });
const FLAGS_189 = parseAnalysis(readFileSync(new URL('../fixtures/analysis-189.txt', import.meta.url), 'latin1'));
// view codes in order: UV Speed ('') then the lettered codes
const VIEW_CODES = ['', ...CODE_ORDER];

const E1M1_TARGET = {
  wad: 'e1pwad', mapFolder: 'e1pwade1m1', map: 'E1M1', intended: '', stem: 'e1pwade1m1-00012',
  dir: 'e1pwad/e1pwade1m1',
};

describe('intendedCode (BL12 AC1-AC2)', () => {
  const codes = names => names.map(n => intendedCode(n));

  test('intendedCode reads the letters after a two-digit map number', () => {
    assert.deepEqual(codes(['strg04m-00189', 'anything04os-x', 'strg04-0257']), ['m', 'os', '']);
  });

  test("intendedCode reads a name without '-' to its end", () => {
    assert.deepEqual(codes(['strg04m', 'strg04']), ['m', '']);
  });

  test('intendedCode accepts every DSDA code, including str', () => {
    assert.deepEqual(codes(['strg04str-1', 'strg04p-1', 'strg04s-1']), ['str', 'p', 's']);
  });

  test('intendedCode reads the letters after an ExMy map', () => {
    assert.deepEqual(codes(['doome1m1m-3', 'doome1m1-3']), ['m', '']);
  });

  test('intendedCode ignores case, the .lmp extension and the folder', () => {
    for (const n of ['STRG04OS-1.lmp', 'C:\\demos\\strg\\strg04\\STRG04OS-1.LMP', 'demos/strg/strg04/strg04os-1.lmp'])
      assert.equal(intendedCode(n), 'os', n);
  });

  test('intendedCode returns null for a name without a map number', () => {
    for (const n of ['mydemo', 'mydemo.lmp', 'x-strg04m']) assert.strictEqual(intendedCode(n), null, n);
  });

  test('intendedCode returns null for letters that are not a DSDA code', () => {
    for (const n of ['strg04xyz-1', 'strg04x-1', 'strg04mx-1', 'strg04col-1']) assert.strictEqual(intendedCode(n), null, n);
  });

  test('intendedCode returns null when digits follow the letters', () => {
    assert.strictEqual(intendedCode('strg04m2-1'), null);
  });
});

describe('demoTarget (BL11 AC6)', () => {
  test('demoTarget places a PWAD demo on its map with its intended code', () => {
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
      wad: 'doom2', mapFolder: 'doom201', map: 'MAP01', intended: 'os', stem: 'doom201os-00007',
      dir: 'doom2/doom201',
    });
  });

  test('demoTarget places a UV Speed demo with an empty intended code', () => {
    assert.deepEqual(demoTarget('strg04-00012.lmp', demo(), REG),
      { ...STRG04M, intended: '', stem: 'strg04-00012' });
  });

  test('demoTarget places every category of a map in the same map dir', () => {
    const r = demoTarget('strg04os-00007.lmp', demo(), REG);
    assert.deepEqual(r, { ...STRG04M, intended: 'os', stem: 'strg04os-00007' });
    assert.equal(r.dir, 'strg/strg04');
  });

  test('demoTarget lower-cases the stem', () => {
    assert.deepEqual(demoTarget('STRG04M-00189.LMP', demo(), REG), STRG04M);
  });

  // BL12 AC3: the stem is the name as written (no '-00000')
  test('demoTarget keeps the stem of a demo without a number', () => {
    const buf = demo();
    assert.deepEqual(demoTarget('strg04m.lmp', buf, REG), { ...STRG04M, stem: 'strg04m' });
    assert.deepEqual(demoTarget('strg04.lmp', buf, REG), { ...STRG04M, intended: '', stem: 'strg04' });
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

  // BL12 AC4: the file name never causes an error; an unknown intent is '?'
  test("demoTarget places a demo whatever its name, with unknown intent '?'", () => {
    const buf = demo();
    for (const name of ['mydemo.lmp', 'strg04x-1.lmp', 'strg04zz-00001.lmp', 'strg04mx-00001.lmp',
      'strg04col-00001.lmp'])
      assert.deepEqual(demoTarget(name, buf, REG), { ...STRG04M, intended: '?', stem: name.slice(0, -4) }, name);
  });

  test("demoTarget places a numbered name without digits after '-'", () => {
    assert.deepEqual(demoTarget('strg04m-final.lmp', demo(), REG), { ...STRG04M, stem: 'strg04m-final' });
  });
});

describe('demoTarget with a folder (BL12 AC8)', () => {
  test('demoTarget takes the map key from the folder, even for an unknown WAD on another map', () => {
    const buf = demo({ cmdline: '-iwad DOOM2.WAD -file Mystery.WAD', map: 5 });
    const r = demoTarget('strg04m-00189.lmp', buf, REG, { folder: 'Strg/Strg04/strg04m-00189.lmp' });
    assert.deepEqual(r, {
      wad: 'mystery', mapFolder: 'strg04', map: 'MAP05', intended: 'm', stem: 'strg04m-00189', dir: 'strg/strg04',
    });
    assert.ok(!('error' in r), 'no error key');
    assert.ok(!('retry' in r), 'no retry key');
  });

  test('demoTarget lower-cases a backslash folder, uses the registry id, and falls back without a folder', () => {
    const buf = demo({ cmdline: '-iwad DOOM2.WAD -file STRG_v1.WAD' });
    assert.deepEqual(demoTarget('strg04o-00009.lmp', buf, REG, { folder: 'Strg\\Strg04\\Success\\Strg04o\\strg04o-00009.lmp' }), {
      wad: 'strg', mapFolder: 'strg04o', map: 'MAP04', intended: 'o', stem: 'strg04o-00009',
      dir: 'strg/strg04/success/strg04o',
    });
    const recorded = { ...STRG04M, intended: 'o', stem: 'strg04o-00009' };
    assert.deepEqual(demoTarget('strg04o-00009.lmp', buf, REG, { folder: '' }), recorded);
    assert.deepEqual(demoTarget('strg04o-00009.lmp', buf, REG), recorded);
    const r = demoTarget('strg04m-00189.lmp', demo({ footer: false }), REG, { folder: 'strg/strg04/strg04m-00189.lmp' });
    assert.match(r.error, /footer/i);
    assert.equal(r.retry, false);
  });
});

describe('groupByMap (BL11 AC6)', () => {
  const at = (intended, n, mapFolder = 'strg04') => ({
    path: `a/${mapFolder}${intended}-${pad(n)}.lmp`, wad: 'strg', mapFolder, map: 'MAP' + mapFolder.slice(4), intended,
    stem: `${mapFolder}${intended}-${pad(n)}`, number: n, dir: `strg/${mapFolder}`,
  });

  test('groupByMap puts every category of a map in one group', () => {
    const { groups, errors } = groupByMap([at('m', 1), at('os', 2), at('', 3), at('m', 4)]);
    assert.deepEqual(groups.map(g => g.dir), ['strg/strg04']);
    assert.deepEqual(groups.map(g => g.demos.map(d => d.number)), [[1, 2, 3, 4]]);
    assert.deepEqual(errors, []);
  });

  test('groupByMap keeps maps apart in first-seen order', () => {
    const { groups } = groupByMap([at('m', 1, 'strg05'), at('', 2), at('o', 3, 'strg05')]);
    assert.deepEqual(groups.map(g => g.dir), ['strg/strg05', 'strg/strg04']);
    assert.deepEqual(groups.map(g => g.demos.map(d => d.number)), [[1, 3], [2]]);
  });

  test('groupByMap returns errored demos separately', () => {
    const e1 = { path: 'x.lmp', error: 'bad', retry: false };
    const e2 = { path: 'y.lmp', error: 'u', retry: true };
    const { groups, errors } = groupByMap([at('os', 1, 'strg05'), e1, at('m', 2), e2]);
    assert.equal(errors.length, 2);
    assert.equal(errors[0], e1);
    assert.equal(errors[1], e2);
    for (const g of groups) {
      assert.ok(!g.demos.includes(e1));
      assert.ok(!g.demos.includes(e2));
    }
    assert.deepEqual(groups.map(g => g.dir), ['strg/strg05', 'strg/strg04']);
  });

  test('groupByMap keeps the items as given', () => {
    const items = [at('m', 1), at('os', 2)];
    const { groups } = groupByMap(items);
    assert.equal(groups[0].demos[0], items[0]);
    assert.equal(groups[0].demos[1], items[1]);
    assert.equal(groups[0].demos[0].path, 'a/strg04m-00001.lmp');
  });

  test('groupByMap of an empty list is empty', () => {
    assert.deepEqual(groupByMap([]), { groups: [], errors: [] });
  });
});

describe('defaultCategory (BL11 AC12)', () => {
  const TABLE = {
    '': { name: 'UV Speed', skill: 4 }, m: { name: 'UV Max', skill: 4 }, f: { name: 'UV Fast', skill: 4 },
    r: { name: 'UV Respawn', skill: 4 }, t: { name: 'UV Tyson', skill: 4 }, p: { name: 'Pacifist', skill: 4 },
    n: { name: 'NM Speed', skill: 5 }, s: { name: 'NM 100S', skill: 5 }, o: { name: 'NoMo', skill: 4 },
    os: { name: 'NoMo 100S', skill: 4 }, str: { name: 'Stroller', skill: 4 },
  };
  const MAP = { wad: 'strg', mapFolder: 'strg04', map: 'MAP04' };

  test("defaultCategory builds a view's category.json", () => {
    const r = defaultCategory({ ...MAP, code: 'm' });
    assert.deepEqual(r, STRG04M_VIEW);
    assert.deepEqual(Object.keys(r), CATEGORY_KEYS);
    assert.deepEqual(CATEGORY_KEYS, KEYS);
  });

  test('the UV Speed view is named like the map folder', () => {
    const r = defaultCategory({ ...MAP, code: '' });
    assert.deepEqual(r, { ...STRG04M_VIEW, name: 'strg04', category: '', categoryName: 'UV Speed' });
    assert.equal(`${r.wad}/${r.mapFolder}/${r.name}`, 'strg/strg04/strg04');
  });

  test('defaultCategory takes names and skills from the DSDA table', () => {
    for (const [code, { name, skill }] of Object.entries(TABLE)) {
      const r = defaultCategory({ ...MAP, code });
      assert.equal(r.categoryName, name, `code '${code}'`);
      assert.equal(r.skill, skill, `code '${code}'`);
      assert.equal(r.category, code, `code '${code}'`);
    }
    assert.deepEqual(CATEGORIES, TABLE);
  });

  test('defaultCategory of an E1M1 speed view', () => {
    assert.deepEqual(defaultCategory({ wad: 'e1pwad', mapFolder: 'e1pwade1m1', map: 'E1M1', code: '' }), {
      name: 'e1pwade1m1', wad: 'e1pwad', mapFolder: 'e1pwade1m1', map: 'E1M1', category: '', categoryName: 'UV Speed',
      skill: 4, source: 'e1pwad/e1pwade1m1', attemptMinTics: null,
    });
  });

  // BL12 AC10
  test('defaultCategory takes its source from the map key', () => {
    assert.deepEqual(defaultCategory({
      wad: 'strg', mapFolder: 'strg04o', map: 'MAP04', code: 'o', dir: 'strg/strg04/success/strg04o',
    }), {
      name: 'strg04oo', wad: 'strg', mapFolder: 'strg04o', map: 'MAP04', category: 'o', categoryName: 'NoMo',
      skill: 4, source: 'strg/strg04/success/strg04o', attemptMinTics: null,
    });
  });

  test('defaultCategory refuses a code outside the DSDA table, including col', () => {
    for (const code of ['zz', 'col']) {
      const r = defaultCategory({ ...MAP, code });
      assert.match(r.error, /category/i, code);
    }
  });
});

// From the B-15 code review (R4 item 2): names kept their case, so 'STRG04M' and a registry id 'STRG' made
// folders and patterns that did not match the lower-case ones. Every name is now lower case.
describe('regression: category names kept upper case from file names and registry ids', () => {
  test('regression: demoTarget kept the case of a registry id with capitals', () => {
    const reg = loadRegistry({ wads: { STRG: { files: ['strg.wad'] } } });
    const r = demoTarget('strg04m-00189.lmp', demo(), reg);
    assert.ok(!r.error, r.error);
    assert.equal(r.dir, 'strg/strg04');
    assert.equal(r.wad, 'strg');
    assert.equal(r.mapFolder, 'strg04');
    assert.equal(r.intended, 'm');
    assert.equal(r.stem, 'strg04m-00189');
    assert.ok(!('name' in r));
  });
});

describe('folderDemos / removed exports (BL12 AC19)', () => {
  test('resolveMap and mapDemos are no longer exported', () => {
    assert.equal(category.resolveMap, undefined, 'resolveMap is still exported');
    assert.equal(category.mapDemos, undefined, 'mapDemos is still exported');
  });

  test('folderDemos keeps .lmp names of any case, as written', () => {
    const names = ['strg04m-00189.lmp', 'B.LMP', 'notes.txt', 'mydemo.Lmp', 'strg04m-00010.lmp.bak', 'lmp',
      'strg04m-00011.txt'];
    const r = category.folderDemos(names);
    assert.ok(Array.isArray(r), `folderDemos returned ${JSON.stringify(r)}`);
    assert.deepEqual([...r].sort(), ['B.LMP', 'mydemo.Lmp', 'strg04m-00189.lmp'].sort());
    assert.deepEqual(category.folderDemos([]), []);
  });
});

describe('splitOwner (BL19 AC1)', () => {
  test('splitOwner takes the map key and the owner from an others folder', () => {
    assert.deepEqual(category.splitOwner('strg/strg04/others/SomePlayer/st04m602.lmp'),
      { key: 'strg/strg04', owner: 'someplayer' });
  });

  test('splitOwner gives an empty owner for a demo in the map folder', () => {
    assert.deepEqual(category.splitOwner('strg/strg04/st04m602.lmp'),
      { key: 'strg/strg04', owner: '' });
  });

  test('splitOwner reads backslash separators and lower-cases the map key', () => {
    assert.deepEqual(category.splitOwner('Strg\\Strg04\\others\\SomePlayer\\st04m602.lmp'),
      { key: 'strg/strg04', owner: 'someplayer' });
  });

  test('splitOwner treats owner folders that differ only in case as one owner', () => {
    assert.equal(category.splitOwner('strg/strg04/others/SOMEPLAYER/st04m602.lmp').owner, 'someplayer');
    assert.equal(category.splitOwner('strg/strg04/others/someplayer/st04m602.lmp').owner, 'someplayer');
  });

  test('splitOwner accepts digits and hyphens in an owner folder', () => {
    assert.equal(category.splitOwner('strg/strg04/others/player-04/st04m602.lmp').owner, 'player-04');
  });

  test('splitOwner keeps a player folder named like a map as an owner', () => {
    assert.deepEqual(category.splitOwner('strg/strg04/others/player04/st04m602.lmp'),
      { key: 'strg/strg04', owner: 'player04' });
  });

  test('splitOwner rejects an owner folder outside [a-z0-9-] and names the folder', () => {
    for (const [path, name] of [
      ['strg/strg04/others/some_player/x.lmp', 'some_player'],
      ['strg/strg04/others/some player/x.lmp', 'some player'],
      ['strg/strg04/others/some.player/x.lmp', 'some.player'],
    ]) {
      const r = category.splitOwner(path);
      assert.ok(r.error, `${path} gave no error`);
      assert.ok(r.error.includes(name), `error for ${path} does not name ${name}: ${r.error}`);
      assert.equal(r.key, undefined, `${path} gave a key`);
    }
  });

  test('splitOwner rejects a path with others but no owner folder, and never takes the file name as the owner', () => {
    const r = category.splitOwner('strg/strg04/others/x.lmp');
    assert.ok(r.error, 'a path with others but no owner folder gave no error');
    assert.equal(r.key, undefined);
    assert.equal(r.owner, undefined);
  });

  test('splitOwner takes the owner from the others segment nearest the owner folder', () => {
    assert.deepEqual(category.splitOwner('strg/others/strg04/others/someplayer/st04m602.lmp'),
      { key: 'strg/others/strg04', owner: 'someplayer' });
  });

  test('splitOwner rejects a demo nested below the owner folder and names the path', () => {
    const r = category.splitOwner('strg/strg04/others/someplayer/sub/st04m602.lmp');
    assert.ok(r.error, 'a demo nested below the owner folder gave no error');
    assert.ok(r.error.includes('sub/st04m602.lmp') || r.error.includes('sub'),
      `error does not name the nested path: ${r.error}`);
    assert.equal(r.key, undefined);
    assert.equal(r.owner, undefined);
  });
});

describe('demoTarget and indexRow with an owner (BL19 AC2)', () => {
  const OWNED = 'strg/strg04/others/someplayer/strg04m-00189.lmp';
  const mtime = new Date('2026-11-23T23:37:24.656Z');

  test('demoTarget places a player\'s demo on the map folder, not on the player\'s folder', () => {
    assert.deepEqual(demoTarget('strg04m-00189.lmp', demo(), REG, { folder: OWNED }), STRG04M);
  });

  test('demoTarget rejects an owner folder outside [a-z0-9-]', () => {
    const r = demoTarget('strg04m-00189.lmp', demo(),
      REG, { folder: 'strg/strg04/others/some_player/strg04m-00189.lmp' });
    assert.match(r.error, /some_player/);
    assert.equal(r.retry, false);
  });

  test('indexRow records the owner of a player\'s demo', () => {
    const r = indexRow({ path: OWNED, buf: demo({ tics: 400 }), mtime });
    assert.equal(r.owner, 'someplayer');
    assert.equal(r.file, 'strg04m-00189.lmp');
    assert.equal(r.source, OWNED);
  });

  test('indexRow leaves the owner empty for the user\'s demo', () => {
    const r = indexRow({ path: 'strg/strg04/strg04m-00189.lmp', buf: demo({ tics: 400 }), mtime });
    assert.equal(r.owner, '');
  });

  test('INDEX_COLUMNS puts owner directly after file', () => {
    assert.deepEqual(INDEX_COLUMNS.slice(0, 2), ['file', 'owner']);
  });
});

describe('indexRow / withReplay / mergeIndex (BL11 AC7)', () => {
  const B = demo({ tics: 400 });
  const P = 'C:\\demos\\strg\\strg04\\strg04m-00189.lmp';
  const mtime = new Date('2026-11-23T23:37:24.656Z');
  const REPLAY_FIELDS = ['finished', 'time', 'timeTics', 'kills', 'items', 'secrets', 'category'];
  const PLAY_189 = {
    file: 'strg04m-00189.lmp', finished: true, map: 'MAP04', time: '6:10.17', timeTics: 12956,
    kills: '224/224', items: '43/114', secrets: '3/3', category: 'UV Max', message: '',
  };

  test('INDEX_COLUMNS lists the index.csv columns in order', () => {
    assert.deepEqual(INDEX_COLUMNS, COLUMNS);
  });

  test('indexRow builds a row from a readable demo', () => {
    const r = indexRow({ path: P, buf: B, mtime });
    assert.deepEqual(r, row({
      file: 'strg04m-00189.lmp', intended: 'm', source: P, sha1: sha1hex(B),
      recorded: '2026-11-23T23:37:24.656Z', complevel: '2', tics: '400',
    }));
    assert.deepEqual(Object.keys(r), INDEX_COLUMNS);
  });

  test('indexRow records the complevel the demo was recorded at (user, 2026-12-06: per demo, not per WAD)', async () => {
    const { parseDemo } = await import('../../scripts/lib/demo.mjs');
    const r = indexRow({ path: P, buf: B, mtime });
    const cl = parseDemo(B).complevel;
    assert.notEqual(cl, null, 'the fixture demo records a complevel');
    assert.equal(r.complevel, String(cl));
  });

  // BL12 AC10
  test('indexRow records the recorded WAD and map it is given', () => {
    const r = indexRow({ path: P, buf: B, mtime, wad: 'strg', map: 'MAP04' });
    assert.equal(r.wad, 'strg');
    assert.equal(r.map, 'MAP04');
    assert.deepEqual(Object.keys(r), INDEX_COLUMNS);
    const none = indexRow({ path: P, buf: B, mtime });
    assert.equal(none.wad, '');
    assert.equal(none.map, '');
  });

  test('indexRow records the file and intended code of every category', () => {
    const os = indexRow({ path: 'strg/strg04/strg04os-00007.lmp', buf: B, mtime });
    assert.equal(os.file, 'strg04os-00007.lmp');
    assert.equal(os.intended, 'os');
    assert.equal(os.error, '');
    const speed = indexRow({ path: 'strg/strg04/strg04-00012.lmp', buf: B, mtime });
    assert.equal(speed.file, 'strg04-00012.lmp');
    assert.equal(speed.intended, '');
    assert.equal(speed.error, '');
  });

  test('indexRow keeps the file name as written', () => {
    const r = indexRow({ path: 'C:\\demos\\STRG04M-00189.LMP', buf: B, mtime });
    assert.equal(r.file, 'STRG04M-00189.LMP');
    assert.equal(r.intended, 'm');
  });

  // BL12 AC4
  test('indexRow indexes any file name with the intent from intendedCode', () => {
    const got = ['strg/strg04/strg04m-00189.lmp', 'strg/strg04/mydemo.lmp', 'strg/strg04/strg04x-1.lmp']
      .map(path => indexRow({ path, buf: B, mtime }));
    assert.deepEqual(got.map(r => r.intended), ['m', '?', '?']);
    for (const r of got) {
      assert.equal(r.error, '', r.file);
      assert.deepEqual(Object.keys(r), INDEX_COLUMNS);
      assert.ok(!('number' in r), r.file);
    }
  });

  test('indexRow takes the intent of a non-numbered name', () => {
    for (const path of ['strg04m-final.lmp', 'strg/strg04/strg04m.lmp']) {
      const r = indexRow({ path, buf: B, mtime });
      assert.equal(r.intended, 'm', path);
      assert.equal(r.error, '', path);
      assert.ok(!('number' in r), path);
    }
  });

  test('indexRow gives the legacy col code unknown intent and no error', () => {
    const r = indexRow({ path: 'strg/strg04/strg04col-00001.lmp', buf: B, mtime });
    assert.equal(r.intended, '?');
    assert.equal(r.error, '');
  });

  test('indexRow records the error of an unreadable demo', () => {
    const bad = Buffer.from(B);
    bad[0] = 255;
    const r = indexRow({ path: P, buf: bad, mtime });
    assert.equal(r.sha1, sha1hex(bad));
    assert.equal(r.tics, '');
    assert.equal(r.error, 'unsupported demo version 255');
    for (const c of REPLAY_FIELDS) assert.equal(r[c], '', c);
  });

  test('indexRow records a truncated demo with its tic count', () => {
    const r = indexRow({ path: P, buf: demo({ tics: 120, marker: false, footer: false }), mtime });
    assert.equal(r.tics, '120');
    assert.match(r.error, /no end marker/);
  });

  test('withReplay fills in a finished replay', () => {
    const r = indexRow({ path: P, buf: B, mtime });
    const before = structuredClone(r);
    const out = withReplay(r, PLAY_189);
    assert.deepEqual(out, {
      ...before, finished: 'true', time: '6:10.17', timeTics: '12956', kills: '224/224', items: '43/114',
      secrets: '3/3', category: 'UV Max',
    });
    assert.deepEqual(Object.keys(out), INDEX_COLUMNS);
    assert.deepEqual(r, before);
  });

  test('indexRow and withReplay leave milestones empty (category-run fills it in)', () => {
    const r = indexRow({ path: P, buf: B, mtime });
    assert.equal(r.milestones, '');
    assert.equal(withReplay(r, PLAY_189).milestones, '');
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

  test('withReplay records the satisfied code of a finished UV Max replay', () => {
    const r = indexRow({ path: P, buf: B, mtime });
    const before = structuredClone(r);
    const out = withReplay(r, { ...PLAY_189, analysis: FLAGS_189 });
    assert.equal(out.satisfied, 'm');
    assert.equal(out.category, 'UV Max');
    assert.equal(out.finished, 'true');
    assert.deepEqual(Object.keys(out), INDEX_COLUMNS);
    assert.deepEqual(r, before);
  });

  test("withReplay joins several satisfied codes with ';'", () => {
    const r = indexRow({ path: P, buf: B, mtime });
    assert.equal(withReplay(r, { ...PLAY_189, analysis: { ...FLAGS_189, tyson_weapons: 1 } }).satisfied, 'm;t');
    const nomo = {
      ...PLAY_189, category: 'NoMo 100S', kills: '0/0', secrets: '3/3',
      analysis: { ...FLAGS_189, nomonsters: 1, category: 'NoMo 100S' },
    };
    assert.equal(withReplay(r, nomo).satisfied, 'o;os');
  });

  test('withReplay leaves satisfied empty for an unfinished, an Other and a flagless replay', () => {
    const r = indexRow({ path: P, buf: B, mtime });
    const a = withReplay(r, {
      ...PLAY_189, finished: false, time: '', timeTics: null, analysis: FLAGS_189, category: 'UV Max',
    });
    assert.equal(a.satisfied, '');
    assert.equal(a.category, '');
    const b = withReplay(r, { ...PLAY_189, category: 'Other', analysis: { ...FLAGS_189, turbo: 1, category: 'Other' } });
    assert.equal(b.satisfied, '');
    assert.equal(b.category, 'Other');
    const c = withReplay(r, { ...PLAY_189, analysis: null });
    assert.equal(c.satisfied, '');
  });

  // BL12 AC6: recording-time order; intended code and source no longer sort
  test('mergeIndex orders rows by recorded time, then file', () => {
    const a = row({ file: 'a.lmp', intended: '', sha1: 'sa', recorded: '2026-11-20T11:00:00.000Z' });
    const b = row({ file: 'b.lmp', intended: 'm', sha1: 'sb', recorded: '2026-11-20T10:00:00.000Z' });
    const c = row({ file: 'c.lmp', intended: 'o', sha1: 'sc', recorded: '2026-11-20T10:00:00.000Z' });
    assert.deepEqual(mergeIndex([a], [c, b]).map(r => r.file), ['b.lmp', 'c.lmp', 'a.lmp']);
  });
});

describe('folderReference / mismatchOf (BL12 AC10)', () => {
  const R = n => `2026-11-20T1${n}:00:00.000Z`;
  const at = (n, wad, map, over = {}) => row({ file: `d${n}.lmp`, sha1: `s${n}`, recorded: R(n), wad, map, ...over });

  test('folderReference is the most common recorded WAD/map among error-free rows', () => {
    const rows = [
      at(0, 'strg', 'MAP05'), at(1, 'strg', 'MAP04'), at(2, 'strg', 'MAP04'), at(3, 'strg', 'MAP04'),
      at(4, 'strg', 'MAP05', { error: 'x' }), at(5, 'strg', 'MAP05', { error: 'x' }), at(6, '', ''),
    ];
    const copy = structuredClone(rows);
    assert.deepEqual(folderReference(rows), { wad: 'strg', map: 'MAP04' });
    assert.deepEqual(folderReference([...rows].reverse()), { wad: 'strg', map: 'MAP04' });
    assert.deepEqual(rows, copy);
  });

  test('folderReference breaks a tie by the earliest recorded and is null without usable rows', () => {
    assert.deepEqual(folderReference([at(1, 'strg', 'MAP04'), at(0, 'strg', 'MAP05')]), { wad: 'strg', map: 'MAP05' });
    assert.strictEqual(folderReference([]), null);
    assert.strictEqual(folderReference([at(1, 'strg', 'MAP04', { error: 'x' })]), null);
  });

  test('mismatchOf flags only an error-free row recorded elsewhere', () => {
    const ref = { wad: 'strg', map: 'MAP04' };
    assert.deepEqual([
      at(1, 'strg', 'MAP04'), at(2, 'strg', 'MAP05'), at(3, 'mystery', 'MAP04'), at(4, 'strg', 'MAP05', { error: 'x' }),
      at(5, '', ''),
    ].map(r => mismatchOf(r, ref)), [
      '', 'recorded strg MAP05; folder is strg MAP04', 'recorded mystery MAP04; folder is strg MAP04', '', '',
    ]);
    assert.equal(mismatchOf(at(2, 'strg', 'MAP05'), null), '');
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
    row({ file: 'strg04m-00189.lmp', source: 'd/strg04m-00189.lmp', sha1: 'aa', finished: 'true' }),
    row({ file: 'strg04m-00100.lmp', source: 'd/strg04m-00100.lmp', sha1: 'bb', finished: 'false' }),
  ];

  // BL12 AC7: one row per file (lower-case base name); the existing row wins
  test('mergeIndex keeps one row per file and the existing row wins', () => {
    const R1 = '2026-11-20T10:00:00.000Z', R2 = '2026-11-20T11:00:00.000Z';
    const I = [row({ file: 'a.lmp', sha1: 'x', finished: 'false', recorded: R1 })];
    const newRows = [
      row({ file: 'a.lmp', sha1: 'y', finished: 'true', recorded: R2 }),
      row({ file: 'b.lmp', sha1: 'x', recorded: R2 }),
      row({ file: 'A.LMP', sha1: 'z', recorded: R2 }),
    ];
    const iCopy = structuredClone(I), nCopy = structuredClone(newRows);
    const merged = mergeIndex(I, newRows);
    assert.deepEqual(merged.map(r => r.file), ['a.lmp', 'b.lmp']);
    assert.equal(merged[0].sha1, 'x');
    assert.equal(merged[0].finished, 'false');
    assert.deepEqual(I, iCopy);
    assert.deepEqual(newRows, nCopy);
  });

  test('mergeIndex output survives a CSV round trip', () => {
    const merged = mergeIndex(index(), [
      row({ file: 'strg04m-00001.lmp', source: 'C:\\demos, old\\strg04m-00001.lmp', sha1: 'ee', error: 'bad "header"' }),
    ]);
    const text = toCsv(merged, INDEX_COLUMNS);
    assert.equal(text.split('\n')[0], INDEX_COLUMNS.join(','));
    assert.deepEqual(parseCsv(text), merged);
    assert.equal(toCsv(parseCsv(text), INDEX_COLUMNS), text);
  });
});

describe('identity of a demo: owner and file name (BL19 AC3)', () => {
  const R1 = '2026-11-20T10:00:00.000Z', R2 = '2026-11-20T11:00:00.000Z';
  const key = rows => rows.map(r => `${r.owner}|${r.sha1}`).sort();

  test('identityOf keys a demo by its owner and lower-case file name', () => {
    assert.equal(identityOf(row({ owner: 'someplayer', file: 'St04M602.LMP' })), 'someplayer/st04m602.lmp');
    assert.equal(identityOf(row({ owner: '', file: 'st04m602.lmp' })), '/st04m602.lmp');
  });

  test("identityOf keeps the user's and a player's demo with one file name apart", () => {
    const user = row({ owner: '', file: 'st04m602.lmp' });
    const player = row({ owner: 'someplayer', file: 'St04M602.LMP' });
    assert.notEqual(identityOf(user), identityOf(player));
  });

  test("mergeIndex keeps the user's and a player's demo with the same file name", () => {
    const index = [row({ owner: '', file: 'st04m602.lmp', sha1: 'aa', recorded: R1 })];
    const newRows = [row({ owner: 'someplayer', file: 'st04m602.lmp', sha1: 'bb', recorded: R2 })];
    const merged = mergeIndex(index, newRows);
    assert.equal(merged.length, 2);
    assert.deepEqual(merged.map(r => r.owner), ['', 'someplayer']);
    assert.deepEqual(merged.map(r => r.sha1), ['aa', 'bb']);
  });

  test('mergeIndex keeps both rows whichever owner is merged first', () => {
    const user = row({ owner: '', file: 'st04m602.lmp', sha1: 'aa', recorded: R1 });
    const player = row({ owner: 'someplayer', file: 'st04m602.lmp', sha1: 'bb', recorded: R2 });
    const userFirst = mergeIndex([user], [player]);
    const playerFirst = mergeIndex([player], [user]);
    assert.deepEqual(key(userFirst), ['someplayer|bb', '|aa']);
    assert.deepEqual(key(playerFirst), key(userFirst));
  });

  test('mergeIndex keeps one row for the same owner and file name in any case', () => {
    const index = [row({ owner: 'someplayer', file: 'St04M602.lmp', sha1: 'aa', recorded: R1 })];
    const newRows = [row({ owner: 'someplayer', file: 'st04m602.lmp', sha1: 'bb', recorded: R2 })];
    const merged = mergeIndex(index, newRows);
    assert.equal(merged.length, 1);
    assert.equal(merged[0].sha1, 'aa');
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


const DEATH_LINES = [
  traceLine({ tic: 0, health: 100, sector: 0 }),
  traceLine({ tic: 1, health: 100 }),
  traceLine({ tic: 498, health: 12, sector: 410, kills: 6 }),
  traceLine({ tic: 499, health: 0, sector: 412, kills: 7, items: 3, secrets: 1 }),
];
const DEATH_SUMMARY = {
  endTic: 499, endTime: '0:14.29', endSector: 412, health: 0, cause: 'death', kills: 7, items: 3, secrets: 1,
  deathTic: null, killer: null, inflictor: null, damage: null, endX: 0, endY: 0, deathX: null, deathY: null,
};

describe('attemptSummary positions (BL7+BL8 AC1)', () => {
  // a trace row with a position: tic,type,x,y,... (columns as TRACE_HEADER)
  const at = (tic, type, x, y, health, detail = '') => `${tic},${type},${x},${y},0.00,90.00,0.000,30,${health},0,1,5,0,0,0,0,0,0,${detail}`;
  test('attemptSummary returns where the attempt ended and where the player died', () => {
    const r = attemptSummary(trace([
      at(99, 'tic', '-1250.50', '320.25', 10),
      at(100, 'death', '-1252.00', '318.75', 0, 'killer=TROO;inflictor=TROO;damage=12'),
      at(100, 'tic', '-1252.00', '318.75', 0),
      at(130, 'tic', '-1260.00', '300.00', 0),
    ]));
    assert.deepEqual([r.endX, r.endY, r.deathX, r.deathY], [-1260, 300, -1252, 318.75]);
  });

  test('a reset has an end position and no death position', () => {
    const r = attemptSummary(trace([at(5, 'tic', '64.00', '-32.50', 100)]));
    assert.deepEqual([r.endX, r.endY, r.deathX, r.deathY], [64, -32.5, null, null]);
  });
});

describe('attemptSummary death event (BL1 AC3)', () => {
  const death = (tic, detail, health = 0) => traceLine({ tic, type: 'death', health, sector: 30, detail });
  const dmg = (tic, detail, health = 0) => traceLine({ tic, type: 'damage', health, sector: 30, detail });

  test('a death event gives cause death with its tic, killer, inflictor and damage', () => {
    const r = attemptSummary(trace([
      traceLine({ tic: 936, health: 12, sector: 30, kills: 14 }),
      dmg(937, 'amount=20;source=SARG;inflictor=SARG'),
      death(937, 'killer=SARG;inflictor=SARG;damage=20'),
      traceLine({ tic: 937, health: 0, sector: 30, kills: 14 }),
      traceLine({ tic: 968, health: 0, sector: 31, kills: 14 }),
    ]));
    assert.equal(r.cause, 'death');
    assert.equal(r.endTic, 968);
    assert.equal(r.endSector, 31);
    assert.deepEqual([r.deathTic, r.killer, r.inflictor, r.damage], [937, 'SARG', 'SARG', 20]);
  });

  test('a death event after the last tic row still counts', () => {
    const r = attemptSummary(trace([
      traceLine({ tic: 500, health: 30 }),
      dmg(501, 'amount=128;source=player;inflictor=MISL'),
      death(501, 'killer=player;inflictor=MISL;damage=128'),
    ]));
    assert.equal(r.cause, 'death');
    assert.equal(r.endTic, 500);
    assert.equal(r.health, 30);
    assert.deepEqual([r.deathTic, r.killer, r.inflictor, r.damage], [501, 'player', 'MISL', 128]);
  });

  test('a death by the environment has killer and inflictor none', () => {
    const r = attemptSummary(trace([
      traceLine({ tic: 99, health: 5 }),
      death(100, 'killer=none;inflictor=none;damage=10'),
      traceLine({ tic: 100, health: 0 }),
    ]));
    assert.deepEqual([r.cause, r.killer, r.inflictor, r.damage], ['death', 'none', 'none', 10]);
  });

  test('without a death event the health on the last tic row decides (traces from older builds)', () => {
    const dead = attemptSummary(trace(DEATH_LINES));
    assert.equal(dead.cause, 'death');
    assert.deepEqual([dead.deathTic, dead.killer, dead.inflictor, dead.damage], [null, null, null, null]);
    const alive = attemptSummary(trace([traceLine({ tic: 10, health: 40 })]));
    assert.equal(alive.cause, 'reset');
    assert.equal(alive.killer, null);
  });

  test('a damage row alone is not a death', () => {
    const r = attemptSummary(trace([
      traceLine({ tic: 9, health: 50 }),
      dmg(10, 'amount=10;source=POSS;inflictor=POSS', 40),
      traceLine({ tic: 10, health: 40 }),
    ]));
    assert.equal(r.cause, 'reset');
    assert.equal(r.deathTic, null);
  });
});

describe('attemptSummary death regressions (BL1 review)', () => {
  test('regression: attemptSummary reported the last of several death rows', () => {
    const r = attemptSummary(trace([
      traceLine({ tic: 99, health: 10 }),
      traceLine({ tic: 100, type: 'death', health: 0, detail: 'killer=TROO;inflictor=TROO;damage=12' }),
      traceLine({ tic: 150, type: 'death', health: 0, detail: 'killer=none;inflictor=none;damage=5' }),
      traceLine({ tic: 160, health: 0 }),
    ]));
    assert.deepEqual([r.deathTic, r.killer, r.inflictor, r.damage], [100, 'TROO', 'TROO', 12]);
  });

  test('regression: a death detail value containing = was cut at the =', () => {
    const r = attemptSummary(trace([
      traceLine({ tic: 9, health: 10 }),
      traceLine({ tic: 10, type: 'death', health: 0, detail: 'killer=A=B;inflictor=none;damage=7' }),
    ]));
    assert.equal(r.killer, 'A=B');
    assert.equal(r.damage, 7);
  });
});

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
      deathTic: null, killer: null, inflictor: null, damage: null, endX: 0, endY: 0, deathX: null, deathY: null,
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
    const r = row({
      file: 'strg04m-00100.lmp', intended: 'm', sha1: 'ab12', source: 'strg/strg04/strg04m-00100.lmp',
      tics: '500', finished: 'false',
    });
    const x = attemptRow(r, { ...DEATH_SUMMARY });
    assert.deepEqual(Object.keys(x), ATTEMPT_COLUMNS);
    assert.deepEqual(x, {
      file: 'strg04m-00100.lmp', intended: 'm', sha1: 'ab12', endTic: '499', endTime: '0:14.29',
      endSector: '412', health: '0', cause: 'death', kills: '7', items: '3', secrets: '1',
      deathTic: '', killer: '', inflictor: '', damage: '', endX: '0', endY: '0', deathX: '', deathY: '', milestones: '',
    });
    assert.deepEqual(parseCsv(toCsv([x], ATTEMPT_COLUMNS)), [x]);
    assert.deepEqual(ATTEMPT_COLUMNS, ['file', 'intended', 'sha1', 'endTic', 'endTime', 'endSector', 'health',
      'cause', 'kills', 'items', 'secrets', 'deathTic', 'killer', 'inflictor', 'damage', 'endX', 'endY', 'deathX', 'deathY', 'milestones']);
  });

  // BL24 AC8: the milestone count is stored at processing time, as the last column of index.csv and attempts.csv
  test('INDEX_COLUMNS and ATTEMPT_COLUMNS end in milestones; run.json does not carry it', () => {
    assert.equal(INDEX_COLUMNS.at(-1), 'milestones');
    assert.equal(ATTEMPT_COLUMNS.at(-1), 'milestones');
    assert.ok(!RUN_KEYS.includes('milestones'));
  });

  test("attemptRow writes the summary's milestones as a string; a missing one is empty", () => {
    const r = row({ file: 'strg04m-00100.lmp', intended: 'm', sha1: 'ab12', tics: '500', finished: 'false' });
    assert.equal(attemptRow(r, { ...DEATH_SUMMARY, milestones: 3 }).milestones, '3');
    assert.equal(attemptRow(r, { ...DEATH_SUMMARY }).milestones, '');
    assert.equal(attemptRow(r, { ...DEATH_SUMMARY, milestones: null }).milestones, '');
  });

  test('attemptRow writes the death event fields (BL1 AC3)', () => {
    const r = row({ file: 'strg04m-00004.lmp', intended: 'm', sha1: 'cd34', tics: '969', finished: 'false' });
    const x = attemptRow(r, { ...DEATH_SUMMARY, deathTic: 937, killer: 'SARG', inflictor: 'SARG', damage: 12 });
    assert.deepEqual([x.deathTic, x.killer, x.inflictor, x.damage], ['937', 'SARG', 'SARG', '12']);
    assert.deepEqual(parseCsv(toCsv([x], ATTEMPT_COLUMNS)), [x]);
  });

  test('attempt rows of different intents stay distinct', () => {
    const xs = [unf({ n: 100 }), unf({ intended: 'o', n: 100 }), unf({ intended: '', n: 100 })]
      .map(r => attemptRow(r, { ...DEATH_SUMMARY }));
    assert.deepEqual(xs.map(x => x.file), ['strg04m-00100.lmp', 'strg04o-00100.lmp', 'strg04-00100.lmp']);
    assert.deepEqual(xs.map(x => x.intended), ['m', 'o', '']);
    assert.deepEqual(parseCsv(toCsv(xs, ATTEMPT_COLUMNS)), xs);
  });
});

describe("runFolderName: a player's run folder (BL19 AC5)", () => {
  test("runFolderName puts a player's name before the time", () => {
    assert.equal(runFolderName('6:10.17', 'strg04m-00189.lmp', 'someplayer'), 'someplayer_0610.17_strg04m-00189');
  });

  test("runFolderName takes a hyphenated player name and lower-cases the stem", () => {
    assert.equal(runFolderName('6:10.17', 'STRG04M-00189.LMP', 'some-player'), 'some-player_0610.17_strg04m-00189');
  });

  test("runFolderName refuses a player name outside [a-z0-9-]", () => {
    assert.throws(() => runFolderName('6:10.17', 'x.lmp', 'Some_Player'));
  });
});

describe('attemptsFile (BL19 AC8)', () => {
  test("attemptsFile names the user's file attempts.csv and a player's attempts/<player>/attempts.csv", () => {
    assert.equal(category.attemptsFile(''), 'attempts.csv');
    assert.equal(category.attemptsFile('someplayer'), 'attempts/someplayer/attempts.csv');
  });

  test('attemptsFile refuses an owner that is not [a-z0-9-]+', () => {
    assert.throws(() => category.attemptsFile('some_player'), /owner some_player is not \[a-z0-9-\]\+/);
    assert.throws(() => category.attemptsFile('some player'), /owner some player is not \[a-z0-9-\]\+/);
    assert.throws(() => category.attemptsFile('Some.Player'), /owner Some\.Player is not \[a-z0-9-\]\+/);
  });
});

describe('runFolderName / runJson (BL11 AC8)', () => {
  const R = row({
    file: 'strg04m-00189.lmp', intended: 'm', source: 'strg/strg04/strg04m-00189.lmp', sha1: 'c0ffee',
    recorded: '2026-11-23T23:37:24.656Z', tics: '13331', satisfied: 'm',
  });
  const P = {
    file: 'strg04m-00189.lmp', finished: true, map: 'MAP04', time: '6:10.17', timeTics: 12956,
    kills: '224/224', items: '43/114', secrets: '3/3', category: 'UV Max', message: '', analysis: FLAGS_189,
  };
  // scratch-era run.json shape (no sha1) plus user keys after tags
  const EXISTING = () => ({
    source: 'strg/strg04/strg04m-00189.lmp', number: 189, recorded: '2026-11-23T23:37:24.656Z', time: '6:10.17',
    timeTics: 12956, kills: '224/224', items: '43/114', secrets: '3/3', category: 'UV Max', port: 'dsda-doom',
    traceBuild: 'run-trace 506ee5e', tags: ['x'], rating: 5, comment: 'clean',
  });

  test('runFolderName pads the time and appends the file stem', () => {
    assert.equal(runFolderName('6:10.17', 'strg04m-00189'), '0610.17_strg04m-00189');
    assert.equal(runFolderName('0:58.20', 'strg04-00007'), '0058.20_strg04-00007');
  });

  test('runFolderName takes a file name or path and lower-cases the stem', () => {
    for (const f of ['STRG04M-00189.LMP', 'strg/strg04/Success/strg04m/strg04m-00189.lmp', 'C:\\demos\\strg04m-00189.lmp'])
      assert.equal(runFolderName('6:10.17', f), '0610.17_strg04m-00189', f);
  });

  // BL12 AC3: the run folder comes from the name as written
  test('runFolderName uses the name as written, lower case, without a number', () => {
    assert.equal(runFolderName('6:10.17', 'strg04m-00189.lmp'), '0610.17_strg04m-00189');
    assert.equal(runFolderName('6:10.17', 'C:\\x\\STRG04M.lmp'), '0610.17_strg04m');
    assert.equal(runFolderName('6:10.17', 'my run.lmp'), '0610.17_my run');
  });

  test('runFolderName never truncates long times', () => {
    assert.equal(runFolderName('61:02.03', 'strg04m-00005'), '6102.03_strg04m-00005');
  });

  test('runJson builds a new run.json in key order', () => {
    const j = runJson(R, P, { traceBuild: 'run-trace abc1234', port: 'dsda-doom 0.29.4' });
    assert.deepEqual(j, {
      source: 'strg/strg04/strg04m-00189.lmp', file: 'strg04m-00189.lmp', intended: 'm', sha1: 'c0ffee',
      recorded: '2026-11-23T23:37:24.656Z', time: '6:10.17', timeTics: 12956, kills: '224/224', items: '43/114',
      secrets: '3/3', category: 'UV Max', satisfied: ['m'], analysis: FLAGS_189, port: 'dsda-doom 0.29.4',
      traceBuild: 'run-trace abc1234', tags: [],
    });
    assert.deepEqual(Object.keys(j), RUN_KEYS);
    assert.deepEqual(RUN_KEYS, ['source', 'file', 'intended', 'sha1', 'recorded', 'time', 'timeTics', 'kills',
      'items', 'secrets', 'category', 'satisfied', 'analysis', 'port', 'traceBuild', 'tags']);
  });

  test('runJson stores satisfied as a list, empty for speed only', () => {
    assert.deepEqual(runJson({ ...R, satisfied: 'm;t' }, P, { traceBuild: 't' }).satisfied, ['m', 't']);
    assert.deepEqual(runJson({ ...R, satisfied: '' }, P, { traceBuild: 't' }).satisfied, []);
  });

  test('runJson stores null analysis when the replay had none', () => {
    const { analysis: _omit, ...noAnalysis } = P;
    assert.strictEqual(runJson(R, noAnalysis, { traceBuild: 't' }).analysis, null);
    assert.strictEqual(runJson(R, { ...P, analysis: null }, { traceBuild: 't' }).analysis, null);
  });

  test('runJson replaces stale file, intended, satisfied and analysis from the existing file', () => {
    const existing = { ...EXISTING(), file: 'old.lmp', intended: 'x', satisfied: ['zz'], analysis: { skill: 1 } };
    const j = runJson(R, P, { traceBuild: 'run-trace abc1234', port: 'p', existing });
    assert.equal(j.file, 'strg04m-00189.lmp');
    assert.equal(j.intended, 'm');
    assert.deepEqual(j.satisfied, ['m']);
    assert.deepEqual(j.analysis, FLAGS_189);
    assert.deepEqual(Object.keys(j), [...RUN_KEYS, 'rating', 'comment']);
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
    assert.ok(!('number' in j));
    assert.equal(j.category, 'UV Max');
  });

  // BL12 AC6: number was a standard key, not a user key
  test('runJson drops the old number key of an existing run.json', () => {
    const existing = EXISTING();
    assert.equal(existing.number, 189);
    const j = runJson(R, P, { traceBuild: 't', existing });
    assert.ok(!('number' in j));
    assert.deepEqual(Object.keys(j), [...RUN_KEYS, 'rating', 'comment']);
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
    assert.ok(j.analysis, 'run.json has the analysis');
    j.analysis.skill = 9;
    assert.equal(p.analysis.skill, 4);
    assert.equal(P.analysis.skill, 4);
  });

  test("runJson uses empty tags when the existing tags are not a list, and '' for a missing port", () => {
    const j = runJson(R, P, { traceBuild: 'run-trace abc1234', existing: { tags: 'x' } });
    assert.deepEqual(j.tags, []);
    assert.equal(j.port, '');
  });
});

describe('countsFor / mapViews (BL11 AC10)', () => {
  const only = r => VIEW_CODES.filter(c => countsFor(r, c));

  test('a finished UV Max run counts for UV Speed, m and its other codes', () => {
    assert.deepEqual(only(fin({ n: 189, satisfied: 'm;t' })), ['', 'm', 't']);
  });

  test('an unfinished run counts for nothing', () => {
    assert.deepEqual(only(unf({ n: 100 })), []);
  });

  test('a run that missed its intended category counts for speed only', () => {
    assert.deepEqual(only(fin({ n: 79, category: 'UV Speed', satisfied: '' })), ['']);
  });

  test('a Pacifist run counts for speed and p', () => {
    assert.deepEqual(only(fin({ intended: 'p', n: 3, category: 'Pacifist', satisfied: 'p' })), ['', 'p']);
  });

  test('NoMo and nightmare runs count for their codes, not for speed', () => {
    assert.deepEqual(only(fin({ intended: 'o', n: 7, category: 'NoMo 100S', satisfied: 'o;os' })), ['o', 'os']);
    assert.deepEqual(only(fin({ intended: '', n: 8, category: 'NM 100S', satisfied: 'n;s' })), ['n', 's']);
    assert.deepEqual(only(fin({ intended: 'f', n: 9, category: 'UV Fast', satisfied: 'f' })), ['f']);
  });

  test('an Other run counts for nothing', () => {
    assert.deepEqual(only(fin({ n: 5, category: 'Other', satisfied: '' })), []);
  });

  test("a finished run without dsda-doom's label counts for nothing", () => {
    assert.deepEqual(only(fin({ n: 6, category: '', satisfied: '' })), []);
  });

  test('countsFor is false for a code that is not a view', () => {
    const r = fin({ n: 189, satisfied: 'm' });
    for (const code of ['col', 'zz', 'mx']) assert.strictEqual(countsFor(r, code), false, code);
  });

  test('mapViews lists every intended code and every satisfied code of finished runs in code order', () => {
    assert.deepEqual(mapViews([
      unf({ intended: '', n: 1 }), unf({ n: 2 }), unf({ intended: 'o', n: 3 }), fin({ n: 4, satisfied: 'm;t' }),
      fin({ intended: 'r', n: 5, category: 'Other', satisfied: '' }),
    ]), ['', 'm', 't', 'r', 'o']);
  });

  test('a finished run counting for speed creates the speed view', () => {
    assert.deepEqual(mapViews([unf({ n: 1 }), fin({ n: 2 })]), ['', 'm']);
  });

  test('no speed view without a speed intent or a run counting for speed', () => {
    assert.deepEqual(mapViews([
      unf({ intended: 'o', n: 1 }), fin({ intended: 'o', n: 2, category: 'NoMo 100S', satisfied: 'o;os' }),
    ]), ['o', 'os']);
  });

  test('an Other run adds only its intended code', () => {
    assert.deepEqual(mapViews([fin({ intended: 'f', n: 1, category: 'Other', satisfied: '' })]), ['f']);
  });

  test('mapViews of unfinished rows lists their intended codes; error rows add nothing', () => {
    assert.deepEqual(mapViews([]), []);
    assert.deepEqual(mapViews([
      unf({ n: 1 }), unf({ intended: 'os', n: 2 }),
      row({ intended: 's', sha1: 'e3', error: 'unsupported demo version 255' }),
    ]), ['m', 'os']);
  });

  // BL12 AC12
  test('mapViews ignores rows with an error, even finished ones', () => {
    assert.deepEqual(mapViews([
      unf({ n: 1 }),
      row({ file: 'strg04o-00002.lmp', intended: 'o', sha1: 'e2', finished: 'true', category: 'NoMo 100S',
        satisfied: 'o;os', error: 'unsupported demo version 255' }),
    ]), ['m']);
  });

  test('mapViews ignores unknown codes and does not mutate the index', () => {
    const index = [unf({ n: 1 }), row({ intended: 'col', sha1: 'c2' })];
    const copy = structuredClone(index);
    assert.deepEqual(mapViews(index), ['m']);
    assert.deepEqual(index, copy);
  });
});

describe('pickPb / attemptCutoff (BL11 AC11)', () => {
  const S79 = fin({ intended: '', n: 79, category: 'UV Speed', satisfied: '', time: '5:00.00', timeTics: '10500' });
  const M250 = fin({ n: 250, time: '6:10.17', timeTics: '12956' });
  const M189 = fin({ n: 189, time: '6:10.17', timeTics: '12956' });
  const M300 = fin({ n: 300, time: '6:20.00', timeTics: '13300' });
  const O7 = fin({ intended: 'o', n: 7, category: 'NoMo', satisfied: 'o', time: '2:00.00', timeTics: '4200' });
  const X5 = fin({ n: 5, category: 'Other', satisfied: '', time: '1:00.00', timeTics: '2100' });
  const OPEN = unf({ n: 6, tics: '9000' });
  const ERR = row({ file: 'strg04m-00008.lmp', intended: 'm', sha1: 'e8', error: 'unsupported demo version 255' });
  const PB_ROWS = [S79, M250, M189, M300, O7, X5, OPEN, ERR];

  test('pickPb picks the fastest run counting for the view', () => {
    const pb = pickPb(PB_ROWS, { category: 'm' });
    assert.deepEqual(pb, {
      pb: 'runs/0610.17_strg04m-00189', file: 'strg04m-00189.lmp', sha1: 'sm189', time: '6:10.17', timeTics: 12956,
    });
    assert.deepEqual(Object.keys(pb), ['pb', 'file', 'sha1', 'time', 'timeTics']);
  });

  test("the UV Speed view's PB may be a UV Max run", () => {
    const pb = pickPb([
      fin({ intended: '', n: 80, category: 'UV Speed', satisfied: '', time: '6:30.00', timeTics: '13650' }), M189,
    ], { category: '' });
    assert.equal(pb.file, 'strg04m-00189.lmp');
    assert.equal(pb.pb, 'runs/0610.17_strg04m-00189');
  });

  test('an Other or NoMo run is never a UV Speed PB', () => {
    const pb = pickPb(PB_ROWS, { category: '' });
    assert.equal(pb.pb, 'runs/0500.00_strg04-00079');
    assert.equal(pb.file, 'strg04-00079.lmp');
    assert.deepEqual(pickPb([X5, OPEN, ERR], { category: '' }), { pb: null });
    assert.deepEqual(pickPb([X5, OPEN, ERR], { category: 'm' }), { pb: null });
    assert.deepEqual(pickPb([], { category: 'm' }), { pb: null });
  });

  test('a NoMo run is the PB of its own views only', () => {
    const pb = pickPb(PB_ROWS, { category: 'o' });
    assert.equal(pb.file, 'strg04o-00007.lmp');
    assert.equal(pb.pb, 'runs/0200.00_strg04o-00007');
    assert.deepEqual(pickPb(PB_ROWS, { category: 'os' }), { pb: null });
  });

  test('pickPb compares times as numbers', () => {
    const pb = pickPb([
      fin({ n: 2, time: '6:10.17', timeTics: '12956' }),
      fin({ n: 3, time: '4:45.69', timeTics: '9999' }),
    ], { category: 'm' });
    assert.equal(pb.file, 'strg04m-00003.lmp');
    assert.equal(pb.pb, 'runs/0445.69_strg04m-00003');
  });

  test('pickPb skips finished rows without a time', () => {
    const pb = pickPb([
      fin({ n: 1, time: '', timeTics: '' }),
      fin({ n: 2, time: '6:20.00', timeTics: '13300' }),
    ], { category: 'm' });
    assert.equal(pb.file, 'strg04m-00002.lmp');
  });

  test('pickPb breaks a tie of equal recorded times by file', () => {
    const pb = pickPb([
      fin({ n: 189, time: '6:10.17', timeTics: '12956' }),
      fin({ intended: '', n: 189, category: 'UV Speed', satisfied: '', time: '6:10.17', timeTics: '12956' }),
    ], { category: '' });
    assert.equal(pb.file, 'strg04-00189.lmp');
  });

  // BL12 AC3: the run folder comes from the name as written
  test('pickPb names the run folder of a demo without a number', () => {
    const pb = pickPb([fin({ n: 0, file: 'strg04m.lmp', time: '6:10.17', timeTics: '12956' })], { category: 'm' });
    assert.equal(pb.pb, 'runs/0610.17_strg04m');
    assert.equal(pb.file, 'strg04m.lmp');
  });

  // BL12 AC6: equal times go to the earlier recorded run, then to the file
  test('pickPb breaks a tie of equal times by the earlier recorded run, then file', () => {
    const t = { time: '6:10.17', timeTics: '12956' };
    const first = pickPb([
      fin({ n: 1, ...t, file: 'z.lmp', sha1: 'sz', recorded: '2026-11-20T10:00:00.000Z' }),
      fin({ n: 2, ...t, file: 'a.lmp', sha1: 'sa', recorded: '2026-11-20T11:00:00.000Z' }),
    ], { category: 'm' });
    assert.equal(first.file, 'z.lmp');
    const second = pickPb([
      fin({ n: 3, ...t, file: 'b.lmp', sha1: 'sb', recorded: '2026-11-20T10:00:00.000Z' }),
      fin({ n: 4, ...t, file: 'a.lmp', sha1: 'sa', recorded: '2026-11-20T10:00:00.000Z' }),
    ], { category: 'm' });
    assert.equal(second.file, 'a.lmp');
  });

  test("the cutoff is 10 s when the view's PB is long", () => {
    assert.equal(attemptCutoff(PB_ROWS, { category: 'm' }), 350);
  });

  test('the cutoff is 25% of a short PB, rounded down', () => {
    const got = ['1000', '1001', '1403', '1404']
      .map(T => attemptCutoff([fin({ n: 1, time: '0:28.57', timeTics: T })], { category: 'm' }));
    assert.deepEqual(got, [250, 250, 350, 350]);
  });

  test("the cutoff uses the view's PB even when another intent set it", () => {
    const rows = [fin({ n: 1, time: '0:28.57', timeTics: '1000' }), unf({ intended: '', n: 2, tics: '9000' })];
    assert.equal(attemptCutoff(rows, { category: '' }), 250);
  });

  test('without a PB the cutoff is 25% of the longest demo intended for the view', () => {
    const rows = [
      unf({ n: 1, tics: '800' }), unf({ n: 2, tics: '400' }), unf({ intended: '', n: 3, tics: '9000' }),
      unf({ n: 4, tics: '9000', error: 'no end marker (truncated?)' }),
    ];
    assert.equal(attemptCutoff(rows, { category: 'm' }), 200);
    // a finished run that missed m is still a demo intended for m
    const missed = fin({ n: 5, category: 'UV Speed', satisfied: '', tics: '1000', time: '0:28.00', timeTics: '980' });
    assert.equal(attemptCutoff([...rows, missed], { category: 'm' }), 250);
  });

  test('without a PB the cutoff is capped at 10 s', () => {
    assert.equal(attemptCutoff([unf({ n: 1, tics: '5000' })], { category: 'm' }), 350);
  });

  test('a view with no PB and no intended demo has cutoff 0', () => {
    assert.equal(attemptCutoff([], { category: 't' }), 0);
    assert.equal(attemptCutoff([unf({ n: 1, tics: '5000' })], { category: 't' }), 0);
  });

  test('an explicit attemptMinTics in category.json overrides the cutoff', () => {
    assert.equal(attemptCutoff(PB_ROWS, { category: 'm', attemptMinTics: 1000 }), 1000);
    assert.equal(attemptCutoff(PB_ROWS, { category: 'm', attemptMinTics: 0 }), 0);
    assert.equal(attemptCutoff(PB_ROWS, { category: 'm', attemptMinTics: null }), 350);
  });
});

describe('progressRows (BL11 AC11)', () => {
  const NY = 'America/New_York';
  const at = (r, recorded) => ({ ...r, recorded });
  const a4 = at(unf({ n: 4, tics: '5000', error: 'no end marker (truncated?)' }), '2026-11-24T03:00:00.000Z');
  const d2 = at(unf({ intended: 'o', n: 13, tics: '5000' }), '2026-11-25T18:00:00.000Z');
  const DAYS = () => [
    at(unf({ n: 1, tics: '400' }), '2026-11-23T23:30:00.000Z'), // a1
    at(fin({ n: 2, time: '6:30.00', timeTics: '13650' }), '2026-11-24T01:00:00.000Z'), // a2
    at(unf({ n: 3, tics: '200' }), '2026-11-24T02:00:00.000Z'), // a3
    a4,
    at(unf({ n: 5, tics: '350' }), '2026-11-24T04:59:59.000Z'), // a5
    at(unf({ intended: '', n: 6, tics: '5000' }), '2026-11-23T20:00:00.000Z'), // a6
    at(fin({ intended: '', n: 7, time: '6:40.00', timeTics: '14000' }), '2026-11-23T21:00:00.000Z'), // a7 (UV Max)
    at(unf({ n: 8, tics: '349' }), '2026-11-24T05:00:00.000Z'), // b1
    at(unf({ n: 9, tics: '5000' }), '2026-11-24T15:00:00.000Z'), // b2
    at(unf({ n: 10, tics: '1000' }), '2026-11-24T16:00:00.000Z'), // b3
    at(fin({ n: 11, category: 'UV Speed', satisfied: '', time: '6:00.00', timeTics: '12600' }), '2026-11-24T17:00:00.000Z'), // b4
    at(unf({ n: 12, tics: '100' }), '2026-11-25T17:00:00.000Z'), // d1
    d2,
    at(fin({ n: 14, time: '6:10.17', timeTics: '12956' }), '2026-11-26T18:00:00.000Z'), // c2
    at(fin({ n: 15, time: '6:20.00', timeTics: '13300' }), '2026-11-26T19:00:00.000Z'), // c3
    at(unf({ n: 16, tics: '800' }), '2026-11-26T20:00:00.000Z'), // c4
    at(fin({ n: 17, category: 'Other', satisfied: '', tics: '2200', time: '1:00.00', timeTics: '2100' }), '2026-11-26T21:00:00.000Z'), // c5
  ];
  const SHUFFLED = () => DAYS().reverse();
  const day = (date, attempts, finishes, finishRate, bestTime, pbSoFar) =>
    ({ date, attempts, finishes, finishRate, bestTime, pbSoFar });

  test('progressRows counts demos intended for the view plus finishes of other intents', () => {
    const out = progressRows(SHUFFLED(), { category: 'm' }, { timeZone: NY });
    assert.deepEqual(out, [
      day('2026-11-23', '4', '2', '0.500', '6:30.00', '6:30.00'), // a1 a2 a5 a7
      day('2026-11-24', '3', '0', '0.000', '', '6:30.00'), // b2 b3 b4
      day('2026-11-26', '4', '2', '0.500', '6:10.17', '6:10.17'), // c2 c3 c4 c5
    ]);
    for (const r of out) assert.deepEqual(Object.keys(r), PROGRESS_COLUMNS);
    assert.deepEqual(PROGRESS_COLUMNS, ['date', 'attempts', 'finishes', 'finishRate', 'bestTime', 'pbSoFar']);
  });

  test('in the speed view a missed-intent run is a finish and m attempts are not counted', () => {
    assert.deepEqual(progressRows(SHUFFLED(), { category: '' }, { timeZone: NY }), [
      day('2026-11-23', '3', '2', '0.667', '6:30.00', '6:30.00'), // a6 a7 a2
      day('2026-11-24', '1', '1', '1.000', '6:00.00', '6:00.00'), // b4
      day('2026-11-26', '2', '2', '1.000', '6:10.17', '6:00.00'), // c2 c3
    ]);
  });

  test('a view without a PB counts its own intended demos', () => {
    assert.deepEqual(progressRows(SHUFFLED(), { category: 'o' }, { timeZone: NY }), [
      day('2026-11-25', '1', '0', '0.000', '', ''),
    ]);
  });

  test('without a PB the attempt cutoff is 25% of the longest intended demo; nothing countable gives no rows', () => {
    const rows = [
      unf({ intended: 'os', n: 20, tics: '800', recorded: '2026-11-23T17:00:00.000Z' }),
      unf({ intended: 'os', n: 21, tics: '200', recorded: '2026-11-23T18:00:00.000Z' }),
      unf({ intended: 'os', n: 22, tics: '199', recorded: '2026-11-23T19:00:00.000Z' }),
    ];
    assert.deepEqual(progressRows(rows, { category: 'os' }, { timeZone: NY }), [
      day('2026-11-23', '2', '0', '0.000', '', ''),
    ]);
    assert.deepEqual(progressRows([], { category: 'm' }, { timeZone: NY }), []);
    assert.deepEqual(progressRows([a4, d2], { category: 'm' }, { timeZone: NY }), []);
  });

  test('progressRows honours an explicit attemptMinTics', () => {
    assert.deepEqual(progressRows(SHUFFLED(), { category: 'm', attemptMinTics: 1000 }, { timeZone: NY }), [
      day('2026-11-23', '2', '2', '1.000', '6:30.00', '6:30.00'),
      day('2026-11-24', '3', '0', '0.000', '', '6:30.00'),
      day('2026-11-26', '3', '2', '0.667', '6:10.17', '6:10.17'),
    ]);
  });

  test('finished runs count whatever the cutoff', () => {
    const rows = [
      fin({ n: 1, tics: '200', time: '0:05.00', timeTics: '175', recorded: '2026-11-23T17:00:00.000Z' }),
      fin({ n: 2, category: 'UV Speed', satisfied: '', tics: '100', time: '0:02.50', timeTics: '88',
        recorded: '2026-11-23T18:00:00.000Z' }),
    ];
    assert.deepEqual(progressRows(rows, { category: 'm', attemptMinTics: 1000 }, { timeZone: NY }), [
      day('2026-11-23', '2', '1', '0.500', '0:05.00', '0:05.00'),
    ]);
  });

  test('progressRows groups by the given time zone', () => {
    const out = progressRows(SHUFFLED(), { category: 'm' }, { timeZone: 'UTC' });
    const d23 = out.find(r => r.date === '2026-11-23');
    const d24 = out.find(r => r.date === '2026-11-24');
    assert.equal(d23.attempts, '2'); // a1 a7
    assert.equal(d23.finishes, '1');
    assert.equal(d24.attempts, '5'); // a2 a5 b2 b3 b4
    assert.equal(d24.finishes, '1');
  });

  test('progressRows defaults to the system time zone', () => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    assert.deepEqual(progressRows(DAYS(), { category: 'm' }), progressRows(DAYS(), { category: 'm' }, { timeZone: zone }));
  });

  test('progressRows output survives a CSV round trip', () => {
    const out = progressRows(SHUFFLED(), { category: 'm' }, { timeZone: NY });
    assert.deepEqual(parseCsv(toCsv(out, PROGRESS_COLUMNS)), out);
  });
});

describe('reportLine (AC12, BL11 finished outcome)', () => {
  const F189 = { file: 'strg04m-00189.lmp', status: 'finished', time: '6:10.17' };
  const F79 = { file: 'strg04m-00079.lmp', status: 'finished', time: '6:30.60' };

  test('reportLine names the views where a finished run set a new PB', () => {
    assert.equal(reportLine({ ...F189, intended: 'm', counts: ['', 'm'], newPb: ['strg04m', 'strg04'] }),
      'strg04m-00189.lmp  finished 6:10.17  NEW PB: strg04m, strg04');
  });

  test('reportLine prints no PB and no note when the run counts for its intent', () => {
    const line = 'strg04m-00189.lmp  finished 6:10.17';
    assert.equal(reportLine({ ...F189, intended: 'm', counts: ['', 'm'], newPb: [] }), line);
    assert.equal(reportLine({ ...F189, intended: '', counts: ['', 'm'], newPb: [] }), line);
    assert.equal(reportLine({ ...F189, intended: 'm', counts: ['', 'm', 't'], newPb: [] }), line);
    assert.equal(reportLine({ ...F189, intended: 'm' }), line);
  });

  test('reportLine notes a run that missed its intent as speed only', () => {
    assert.equal(reportLine({ ...F79, intended: 'm', counts: [''], newPb: ['strg04'] }),
      'strg04m-00079.lmp  finished 6:30.60  (recorded as m, counts as speed only)  NEW PB: strg04');
  });

  test('reportLine lists what a missed-intent run counts as', () => {
    assert.equal(reportLine({ ...F79, intended: 'p', counts: ['', 'm', 't'], newPb: [] }),
      'strg04m-00079.lmp  finished 6:30.60  (recorded as p, counts as m, t)');
    assert.equal(reportLine({ ...F79, intended: '', counts: ['o', 'os'] }),
      'strg04m-00079.lmp  finished 6:30.60  (recorded as speed, counts as o, os)');
    assert.equal(reportLine({ ...F79, intended: 'm', counts: [] }),
      'strg04m-00079.lmp  finished 6:30.60  (recorded as m, counts as nothing)');
  });

  // BL12 AC11
  test('reportLine ends the line with a recorded WAD/map mismatch', () => {
    const M = 'recorded strg MAP05; folder is strg MAP04';
    assert.equal(reportLine({ ...F189, intended: 'm', counts: ['', 'm'], newPb: ['strg04m'], mismatch: M }),
      'strg04m-00189.lmp  finished 6:10.17  NEW PB: strg04m  (recorded strg MAP05; folder is strg MAP04)');
    assert.equal(reportLine({ file: 'x.lmp', status: 'attempt', endTime: '0:11.43', endSector: 12, health: 0,
      cause: 'death', intended: 'm', mismatch: M }),
    'x.lmp  attempt  ended 0:11.43  sector 12  hp 0  death  (recorded strg MAP05; folder is strg MAP04)');
    assert.equal(reportLine({ ...F189, intended: 'm', counts: ['', 'm'], newPb: ['strg04m'], mismatch: '' }),
      'strg04m-00189.lmp  finished 6:10.17  NEW PB: strg04m');
  });

  test("reportLine reports an attempt's end", () => {
    const o = { file: 'strg04m-00100.lmp', status: 'attempt', endTime: '1:58.80', endSector: 412, health: 0, cause: 'death' };
    assert.equal(reportLine(o), 'strg04m-00100.lmp  attempt  ended 1:58.80  sector 412  hp 0  death');
    assert.ok(reportLine({ ...o, health: -20 }).includes('  hp -20  death'));
  });

  // BL12 AC5: an unknown intent is counted in no view
  test('reportLine notes an attempt with unknown intent as not counted', () => {
    const o = { file: 'mydemo.lmp', status: 'attempt', endTime: '1:58.80', endSector: 412, health: 0, cause: 'death', intended: '?' };
    assert.equal(reportLine(o),
      'mydemo.lmp  attempt  ended 1:58.80  sector 412  hp 0  death  (intended unknown: not counted)');
    assert.equal(reportLine({ ...o, intended: 'm' }), 'mydemo.lmp  attempt  ended 1:58.80  sector 412  hp 0  death');
  });

  test('reportLine names what a finish with unknown intent counts as', () => {
    const o = { file: 'other.lmp', status: 'finished', time: '6:10.17', intended: '?' };
    assert.equal(reportLine({ ...o, counts: ['', 'm'], newPb: ['strg04', 'strg04m'] }),
      'other.lmp  finished 6:10.17  (intended unknown, counts as m)  NEW PB: strg04, strg04m');
    assert.equal(reportLine({ ...o, counts: [''] }), 'other.lmp  finished 6:10.17  (intended unknown, counts as speed only)');
    assert.equal(reportLine({ ...o, counts: [] }), 'other.lmp  finished 6:10.17  (intended unknown, counts as nothing)');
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


  // Decision at approval: unknown status -> '<file>  <status>'
  test('reportLine prints an unknown status as is', () => {
    assert.equal(reportLine({ file: 'strg04m-00189.lmp', status: 'weird' }), 'strg04m-00189.lmp  weird');
  });
});

describe('satisfiedCategories with printed any_* values (BL1 AC4)', () => {
  const uv = (over) => ({ skill: 4, nomonsters: 0, respawn: 0, fast: 0, pacifist: 0, stroller: 0, '100k': 1, '100s': 1,
    missed_monsters: 0, tyson_weapons: 0, turbo: 0, reborn: 0, solo_net: 0, coop_spawns: 0, ...over });

  test('uncounted monsters only: printed any_monsters adds pacifist and stroller to a max run', () => {
    const f = uv({ pacifist: 1, stroller: 1, category: 'UV Max', any_secrets: 1, any_counted_monsters: 0, any_monsters: 1 });
    assert.deepEqual(satisfiedCategories(f, { kills: '0/0', secrets: '1/1' }), ['m', 'str', 'p']);
  });

  test('printed values win over the level totals', () => {
    const f = { skill: 4, nomonsters: 1, respawn: 0, fast: 0, '100s': 1, category: 'NoMo',
      any_secrets: 0, any_counted_monsters: 0, any_monsters: 0 };
    assert.deepEqual(satisfiedCategories(f, { kills: '0/0', secrets: '2/2' }), ['o']);
    const m = uv({ category: 'UV Speed', any_secrets: 0, any_counted_monsters: 0, any_monsters: 0 });
    assert.deepEqual(satisfiedCategories(m, { kills: '10/10', secrets: '0/0' }), []);
  });

  test('printed any_counted_monsters 0 rules out tyson even with a kill total', () => {
    const f = uv({ tyson_weapons: 1, category: 'UV Speed', any_secrets: 0, any_counted_monsters: 0, any_monsters: 1, '100s': 0 });
    assert.deepEqual(satisfiedCategories(f, { kills: '5/5', secrets: '0/1' }), []);
  });

  test('values that are not printed are still approximated from the totals', () => {
    const f = uv({ pacifist: 1, category: 'UV Max', any_monsters: 1 }); // any_secrets / any_counted_monsters missing
    assert.deepEqual(satisfiedCategories(f, { kills: '0/0', secrets: '1/1' }), ['m', 'p']);
    const old = uv({ pacifist: 1, category: 'UV Max' }); // analysis from a build before BL1
    assert.deepEqual(satisfiedCategories(old, { kills: '0/0', secrets: '1/1' }), ['m']);
  });
});

describe('satisfiedCategories (BL11 AC1-AC4)', () => {
  const F = (over = {}) => ({ ...FLAGS_189, ...over }); // 189 flags with overrides
  const T = (k, s) => ({ kills: `${k}/${k}`, secrets: `${s}/${s}` });
  // test-local, not CATEGORIES: the label dsda-doom prints -> lettered code
  const LABEL_CODE = {
    'UV Max': 'm', 'UV Tyson': 't', Stroller: 'str', Pacifist: 'p', 'UV Fast': 'f',
    'UV Respawn': 'r', NoMo: 'o', 'NoMo 100S': 'os', 'NM Speed': 'n', 'NM 100S': 's',
  };
  const { category: _omit, ...FLAGS_NO_CATEGORY } = FLAGS_189;
  // BL12 AC13: the one UV Speed rule is countsFor(row, '') on the finished row the flags would give
  const speedOf = c => countsFor(row({
    finished: 'true', category: c.flags?.category ?? '', satisfied: satisfiedCategories(c.flags, c.totals).join(';'),
  }), '');

  // speed: expected speedOf(c); omitted where the plan asserts the set only.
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
      flags: { ...FLAGS_NO_CATEGORY }, totals: T(224, 3), want: ['m'] },
    { name: 'the printed label adds its code when totals are missing', flags: F(), totals: undefined, want: ['m'], speed: true },
  ];

  test('CODE_ORDER lists the lettered codes in index order', () => {
    assert.deepEqual(CODE_ORDER, ['m', 't', 'str', 'p', 'f', 'r', 'o', 'os', 'n', 's']);
  });

  // BL12 AC13
  test("countsForSpeed is gone: countsFor(row, '') is the only UV Speed rule", () => {
    assert.strictEqual(category.countsForSpeed, undefined);
    for (const f of ['category.mjs', 'category-run.mjs']) {
      const text = readFileSync(new URL(`../../scripts/lib/${f}`, import.meta.url), 'utf8');
      assert.ok(!text.includes('countsForSpeed'), `scripts/lib/${f} mentions countsForSpeed`);
    }
  });

  for (const c of CASES) {
    test(c.name, () => {
      const before = c.checkNotMutated ? structuredClone(c.flags) : null;
      assert.deepEqual(satisfiedCategories(c.flags, c.totals), c.want);
      if (c.speed !== undefined) assert.equal(speedOf(c), c.speed);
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
        assert.equal(speedOf(c), true, `${c.name}: UV Speed label must count for speed`);
        checked++;
      } else if (label === 'Other') {
        assert.deepEqual(satisfiedCategories(c.flags, c.totals), [], `${c.name}: Other gives []`);
        assert.equal(speedOf(c), false, `${c.name}: Other does not count for speed`);
        checked++;
      }
    }
    assert.ok(checked > 30, `only ${checked} rows checked`);
  });
});

describe('checkCategory (BL12 AC14)', () => {
  const V = defaultCategory({ wad: 'strg', mapFolder: 'strg04', map: 'MAP04', code: 'm' });

  test('checkCategory accepts a valid view, including user edits', () => {
    const { attemptMinTics: _omit, ...noTics } = V;
    const cases = [
      [{ ...V, name: 'my max', attemptMinTics: 200 }, 'm'], [V, 'm'], [{ ...V, attemptMinTics: 0 }, 'm'],
      [defaultCategory({ wad: 'strg', mapFolder: 'strg04', map: 'MAP04', code: '' }), ''], [noTics, 'm'],
    ];
    for (const [obj, code] of cases) {
      const copy = structuredClone(obj);
      assert.deepEqual(checkCategory(obj, code), [], JSON.stringify(obj));
      assert.deepEqual(obj, copy);
    }
  });

  test("checkCategory reports a category that is not the view's code", () => {
    assert.deepEqual(checkCategory({ ...V, category: 'o' }, 'm'), ['category must be "m" (got "o")']);
  });

  test('checkCategory reports each unknown key', () => {
    assert.deepEqual(checkCategory({ ...V, pattern: 'x', note: 'y' }, 'm'), ['unknown key "pattern"', 'unknown key "note"']);
  });

  test('checkCategory reports an attemptMinTics that is not a whole number >= 0', () => {
    assert.deepEqual([-1, '350', 1.5].map(v => checkCategory({ ...V, attemptMinTics: v }, 'm')), [
      ['attemptMinTics must be null or a whole number >= 0 (got -1)'],
      ['attemptMinTics must be null or a whole number >= 0 (got "350")'],
      ['attemptMinTics must be null or a whole number >= 0 (got 1.5)'],
    ]);
  });

  test('checkCategory lists several faults in check order', () => {
    assert.deepEqual(checkCategory({ ...V, attemptMinTics: -1, category: 'o', pattern: 1 }, 'm'), [
      'category must be "m" (got "o")', 'unknown key "pattern"',
      'attemptMinTics must be null or a whole number >= 0 (got -1)',
    ]);
  });

  test('checkCategory refuses a value that is not an object', () => {
    for (const v of [null, [], 'm']) assert.deepEqual(checkCategory(v, 'm'), ['must be a JSON object'], JSON.stringify(v));
  });
});

describe('applyIntent (BL12 AC16)', () => {
  // the c2 row carries a stale override; its name gives '?'
  const IDX = [
    row({ file: 'a.lmp', intended: '?', sha1: 'a1' }), row({ file: 'strg04m-00002.lmp', intended: 'm', sha1: 'b2' }),
    row({ file: 'c2.lmp', intended: 'o', sha1: 'c3' }),
  ];

  test('applyIntent overrides intents by file name and warns about unknown files and codes', () => {
    const rows = [
      { file: 'A.LMP', code: 'o' }, { file: 'STRG04M-00002', code: '' }, { file: 'c.lmp', code: 'm' },
      { file: 'a.lmp', code: 'zz' },
    ];
    const idxCopy = structuredClone(IDX), rowsCopy = structuredClone(rows);
    const { index, warnings } = applyIntent(IDX, rows);
    assert.deepEqual(index.map(r => r.intended), ['o', '', '?']);
    assert.deepEqual(warnings, ['no demo named c.lmp', 'unknown category code "zz" for a.lmp (ignored)']);
    const rest = r => { const { intended: _omit, ...o } = r; return o; };
    assert.deepEqual(index.map(rest), IDX.map(rest));
    assert.deepEqual(IDX, idxCopy);
    assert.deepEqual(rows, rowsCopy);
  });

  test('applyIntent without intent rows restores every intent from the file name', () => {
    const { index, warnings } = applyIntent(IDX, []);
    assert.deepEqual(index.map(r => r.intended), ['?', 'm', '?']);
    assert.deepEqual(warnings, []);
  });

  test('the last valid intent line for a file wins', () => {
    const { index, warnings } = applyIntent(IDX, [{ file: 'a', code: 'o' }, { file: 'a.lmp', code: 'm' }]);
    assert.equal(index[0].intended, 'm');
    assert.deepEqual(warnings, []);
  });
});

describe('applyIntent: the category check follows the intent (R8, BL29)', () => {
  const OTHER = 'complevel 2 (most strg04 demos: 9)';
  const NOTE = (code, sat) => `category: the finished run does not satisfy ${code} (satisfied: ${sat})`;

  test('regression: applyIntent clears a stale category check when intent is set to UV Speed', () => {
    const r = fin({ n: 1, intended: 'm', satisfied: '', check: `${OTHER}; ${NOTE('m', 'none')}` });
    const { index } = applyIntent([r], [{ file: r.file, code: '' }]);
    assert.equal(index[0].intended, '');
    assert.equal(index[0].check, OTHER);
  });

  test('regression: applyIntent adds the category check when the new intent is not satisfied', () => {
    const r = fin({ n: 2, intended: 'm', satisfied: 'm', check: '' });
    const { index } = applyIntent([r], [{ file: r.file, code: 'o' }]);
    assert.equal(index[0].intended, 'o');
    assert.equal(index[0].check, NOTE('o', 'm'));
  });

  test('regression: applyIntent keeps check and does not repeat the category note when the intent still fails', () => {
    const r = fin({ n: 3, intended: 'm', satisfied: 'm', check: OTHER });
    const absent = fin({ n: 4, intended: 'm', satisfied: 'm', check: `${OTHER}; ${NOTE('m', 'none')}` });
    const lines = [{ file: r.file, code: 'o' }];
    const once = applyIntent([r, absent], lines).index;
    const twice = applyIntent(once, lines).index;
    assert.equal(once[0].check, `${OTHER}; ${NOTE('o', 'm')}`);
    assert.equal(twice[0].check, once[0].check);
    assert.equal(twice[0].check.split(NOTE('o', 'm')).length - 1, 1);
    assert.equal(once[1].check, absent.check);
    assert.equal(twice[1].check, absent.check);
  });
});

describe("applyIntent: a player's rows and intent lines (BL19 AC7)", () => {
  test("regression: an owner-qualified intent line does not change the user's row with the same file name", () => {
    const user = row({ file: 'strg04m-00189.lmp', owner: '', intended: 'm', sha1: 'u' });
    const player = row({ file: 'strg04m-00189.lmp', owner: 'someplayer', intended: 'm', sha1: 'p' });
    const { index } = applyIntent([user, player], [{ file: 'someplayer/strg04m-00189', code: 'o' }]);
    assert.equal(index[0].intended, 'm');
  });

  test('an intent line for a file only a player has warns and changes no row', () => {
    const user = row({ file: 'a.lmp', intended: '?', sha1: 'a1' });
    const player = row({ file: 'strg04m-00190.lmp', owner: 'someplayer', intended: 'm', sha1: 'c1' });
    const { index, warnings } = applyIntent([user, player], [{ file: 'c.lmp', code: 'o' }]);
    assert.deepEqual(warnings, ['no demo named c.lmp']);
    assert.deepEqual(index.map(r => r.intended), ['?', 'm']);
  });

  test("a player's row with the same file name does not take an intent line meant for the user's", () => {
    const player = row({ file: 'strg04m-00189.lmp', owner: 'someplayer', intended: 'm', sha1: 'p' });
    const user = row({ file: 'strg04m-00189.lmp', owner: '', intended: 'm', sha1: 'u' });
    const { index, warnings } = applyIntent([player, user], [{ file: 'strg04m-00189', code: 'o' }]);
    assert.equal(index.find(r => r.owner === '').intended, 'o');
    assert.equal(index.find(r => r.owner === 'someplayer').intended, 'm');
    assert.deepEqual(warnings, []);
  });
});

describe("applyIntent: an owner-qualified line names a player's demo (BL19 AC11)", () => {
  const userRow = () => row({ file: 'strg04m-00189.lmp', owner: '', intended: 'm', sha1: 'u' });
  const playerRow = () => row({ file: 'strg04m-00189.lmp', owner: 'someplayer', intended: 'm', sha1: 'p' });

  test('an owner-qualified intent line sets that player\'s row and the plain line still sets the user\'s', () => {
    const { index, warnings } = applyIntent([userRow(), playerRow()], [
      { file: 'strg04m-00189', code: 'o' },
      { file: 'someplayer/strg04m-00189', code: 'os' },
    ]);
    assert.equal(index.find(r => r.owner === '').intended, 'o');
    assert.equal(index.find(r => r.owner === 'someplayer').intended, 'os');
    assert.deepEqual(warnings, []);
  });

  test('an owner-qualified line sets only the named owner\'s row in either row order', () => {
    const line = [{ file: 'someplayer/strg04m-00189', code: 'o' }];
    const playerFirst = applyIntent([playerRow(), userRow()], line);
    assert.equal(playerFirst.index.find(r => r.owner === 'someplayer').intended, 'o');
    assert.equal(playerFirst.index.find(r => r.owner === '').intended, 'm');
    const userFirst = applyIntent([userRow(), playerRow()], line);
    assert.equal(userFirst.index.find(r => r.owner === 'someplayer').intended, 'o');
    assert.equal(userFirst.index.find(r => r.owner === '').intended, 'm');
  });

  test('an owner-qualified line matches the owner and the file case-insensitively, with or without .lmp', () => {
    const { index, warnings } = applyIntent([playerRow()], [{ file: 'SomePlayer/STRG04M-00189.LMP', code: 'o' }]);
    assert.equal(index[0].intended, 'o');
    assert.deepEqual(warnings, []);
  });

  test('an owner-qualified line for a file the named owner lacks warns and changes no row', () => {
    const user = userRow();
    const player = row({ file: 'strg04m-00190.lmp', owner: 'someplayer', intended: 'm', sha1: 'p' });
    const { index, warnings } = applyIntent([user, player], [{ file: 'someplayer/strg04m-00189', code: 'o' }]);
    assert.deepEqual(warnings, ['no demo named someplayer/strg04m-00189']);
    assert.deepEqual(index.map(r => r.intended), ['m', 'm']);
  });

  test('an owner-qualified line for a file that exists for no owner warns and changes no row', () => {
    const user = userRow();
    const { index, warnings } = applyIntent([user], [{ file: 'nobody/strg04m-00189', code: 'o' }]);
    assert.deepEqual(warnings, ['no demo named nobody/strg04m-00189']);
    assert.equal(index[0].intended, 'm');
  });

  test('an owner-qualified line with an unknown code warns and changes no row', () => {
    const { index, warnings } = applyIntent([playerRow()], [{ file: 'someplayer/strg04m-00189', code: 'zz' }]);
    assert.deepEqual(warnings, ['unknown category code "zz" for someplayer/strg04m-00189 (ignored)']);
    assert.equal(index[0].intended, 'm');
  });

  test('a malformed owner-qualified line warns and changes no row', () => {
    const { index, warnings } = applyIntent([userRow(), playerRow()], [
      { file: 'a/b/strg04m-00189', code: 'o' },
      { file: '/strg04m-00189', code: 'o' },
    ]);
    assert.deepEqual(warnings, ['no demo named a/b/strg04m-00189', 'no demo named /strg04m-00189']);
    assert.deepEqual(index.map(r => r.intended), ['m', 'm']);
  });
});

// BL19 AC9: the demos `update` lists for a map folder: the map's own .lmp files, then each player folder's direct .lmp
// files under others/ (one level). list(rel) is a fake folder listing keyed by the folder as listed; calls records them.
describe('mapDemoFiles (BL19 AC9)', () => {
  const f = name => ({ name, file: true });
  const d = name => ({ name, file: false });
  const fakeList = (tree, calls = []) => rel => {
    calls.push(rel);
    return tree[rel] ?? [];
  };
  const sampleTree = () => ({
    '': [f('strg04m-00189.lmp'), f('notes.txt'), d('others')],
    others: [d('alpha'), d('beta')],
    'others/alpha': [f('a.lmp'), f('b.lmp'), d('sub')],
    'others/beta': [f('notes.txt')],
    'others/alpha/sub': [f('x.lmp')],
  });

  test('mapDemoFiles lists the map\'s own .lmp files and each player folder\'s, one level deep', () => {
    assert.deepEqual(mapDemoFiles(fakeList(sampleTree())),
      ['strg04m-00189.lmp', 'others/alpha/a.lmp', 'others/alpha/b.lmp']);
  });

  test('mapDemoFiles never lists a folder nested below a player folder', () => {
    const calls = [];
    const r = mapDemoFiles(fakeList(sampleTree(), calls));
    assert.ok(!calls.includes('others/alpha/sub'), `listed: ${calls.join(', ')}`);
    assert.deepEqual(r, ['strg04m-00189.lmp', 'others/alpha/a.lmp', 'others/alpha/b.lmp']);
    assert.ok(!r.some(p => p.endsWith('x.lmp')), r.join(', '));
  });

  test('mapDemoFiles gives a map with no others folder its own .lmp files, as folderDemos did', () => {
    const tree = { '': [f('a.lmp'), f('B.LMP'), f('notes.txt'), d('Success')], Success: [f('x.lmp')] };
    const calls = [];
    const r = mapDemoFiles(fakeList(tree, calls));
    assert.deepEqual(r, ['a.lmp', 'B.LMP']);
    assert.deepEqual(r, category.folderDemos(['a.lmp', 'B.LMP', 'notes.txt']));
    assert.ok(!calls.includes('Success'), `listed: ${calls.join(', ')}`);
  });

  test('mapDemoFiles finds the others folder in any case', () => {
    const tree = { '': [d('Others')], Others: [d('alpha')], 'Others/alpha': [f('a.lmp')] };
    assert.deepEqual(mapDemoFiles(fakeList(tree)), ['Others/alpha/a.lmp']);
  });

  test('mapDemoFiles reports a .lmp directly in others as others/<name>, for processDemos to refuse', () => {
    const tree = { '': [d('others')], others: [f('stray.lmp'), d('alpha')], 'others/alpha': [] };
    assert.deepEqual(mapDemoFiles(fakeList(tree)), ['others/stray.lmp']);
  });

  test('mapDemoFiles of a player folder gives that player\'s .lmp files and no map file', () => {
    const tree = { '': [f('a.lmp'), d('others')], 'others/alpha': [f('b.lmp'), d('sub')] };
    const calls = [];
    assert.deepEqual(mapDemoFiles(fakeList(tree, calls), 'others/alpha'), ['others/alpha/b.lmp']);
    assert.ok(!calls.includes(''), `listed: ${calls.join(', ')}`);
  });

  test('mapDemoFiles of a player folder with no .lmp files gives an empty list', () => {
    const tree = { '': [d('others')], 'others/beta': [f('notes.txt')] };
    assert.deepEqual(mapDemoFiles(fakeList(tree), 'others/beta'), []);
  });
});

// BL19 AC10: a player's rows feed the player's own view set and never the user's views. Owner names: 'player4'.
describe('views, PB and progress by owner (BL19 AC10)', () => {
  const P = 'player4';
  const pFin = ({ n, ...over }) => fin({ n, owner: P, ...over });
  const pUnf = ({ n, ...over }) => unf({ n, owner: P, ...over });
  const DAY = '2026-11-23T12:00:00.000Z';
  const dayRow = (date, attempts, finishes, finishRate, bestTime, pbSoFar) =>
    ({ date, attempts, finishes, finishRate, bestTime, pbSoFar });

  test('mapViews lists only the user\'s codes when no owner is named', () => {
    const rows = [fin({ n: 189 }), pUnf({ intended: 'o', n: 2 }), pFin({ intended: 'o', n: 3, category: 'NoMo', satisfied: 'o' })];
    assert.deepEqual(category.mapViews(rows), ['', 'm']);
  });

  test('mapViews of an owner lists the codes of that owner\'s rows only', () => {
    const rows = [fin({ n: 189 }), pUnf({ intended: 'o', n: 2 }), pFin({ intended: 'o', n: 3, category: 'NoMo', satisfied: 'o' })];
    assert.deepEqual(category.mapViews(rows, P), ['o']);
  });

  test('countsFor counts a player\'s finished run for the code it satisfies', () => {
    assert.strictEqual(category.countsFor(pFin({ n: 190 }), 'm'), true);
  });

  test('pickPb of an owner names only that owner\'s run', () => {
    const rows = [fin({ n: 189, time: '6:10.17', timeTics: '12956' }), pFin({ n: 190, time: '5:00.00', timeTics: '10500' })];
    const pb = category.pickPb(rows, { category: 'm' }, P);
    assert.equal(pb.file, 'strg04m-00190.lmp');
    assert.equal(pb.pb, 'runs/player4_0500.00_strg04m-00190');
  });

  test('pickPb without an owner still names only the user\'s run', () => {
    const rows = [fin({ n: 189, time: '6:10.17', timeTics: '12956' }), pFin({ n: 190, time: '5:00.00', timeTics: '10500' })];
    const pb = category.pickPb(rows, { category: 'm' });
    assert.equal(pb.file, 'strg04m-00189.lmp');
    assert.equal(pb.pb, 'runs/0610.17_strg04m-00189');
  });

  test('attemptCutoff of an owner uses that owner\'s rows only', () => {
    // the user's PB (6:10.17) would give 350; the player's own 100-tic attempt with no PB gives 25
    const rows = [fin({ n: 189, time: '6:10.17', timeTics: '12956' }), pUnf({ n: 7, tics: '100' })];
    assert.equal(category.attemptCutoff(rows, { category: 'm' }, P), 25);
    assert.equal(category.attemptCutoff(rows, { category: 'm' }), 350);
  });

  test('progressRows of an owner counts that owner\'s runs only', () => {
    const rows = [
      { ...fin({ n: 189, time: '6:10.17', timeTics: '12956' }), recorded: DAY },
      { ...pFin({ n: 190, time: '5:00.00', timeTics: '10500' }), recorded: DAY },
    ];
    assert.deepEqual(category.progressRows(rows, { category: 'm' }, { timeZone: 'UTC', owner: P }),
      [dayRow('2026-11-23', '1', '1', '1.000', '5:00.00', '5:00.00')]);
  });

  test('progressRows of the user is unchanged by a player\'s rows', () => {
    const user = [{ ...fin({ n: 189, time: '6:10.17', timeTics: '12956' }), recorded: DAY }];
    const both = [...user, { ...pFin({ n: 190, time: '5:00.00', timeTics: '10500' }), recorded: DAY }];
    assert.deepEqual(category.progressRows(both, { category: 'm' }, { timeZone: 'UTC' }),
      category.progressRows(user, { category: 'm' }, { timeZone: 'UTC' }));
  });

  test('folderReference prefers the user\'s rows', () => {
    const at = (n, wad, map, over = {}) => row({ file: `d${n}.lmp`, sha1: `s${n}`, recorded: `2026-11-2${n}T12:00:00.000Z`, wad, map, ...over });
    const rows = [at(1, 'strg', 'MAP04'), at(2, 'strg2', 'MAP04', { owner: P }), at(3, 'strg2', 'MAP04', { owner: P })];
    assert.deepEqual(category.folderReference(rows), { wad: 'strg', map: 'MAP04' });
  });

  test('folderReference uses the player rows when there are no user rows', () => {
    const at = (n, wad, map, over = {}) => row({ file: `d${n}.lmp`, sha1: `s${n}`, recorded: `2026-11-2${n}T12:00:00.000Z`, wad, map, ...over });
    const rows = [at(2, 'strg2', 'MAP04', { owner: P }), at(3, 'strg2', 'MAP04', { owner: P })];
    assert.deepEqual(category.folderReference(rows), { wad: 'strg2', map: 'MAP04' });
  });

  test('complevelCheck takes the expected complevel from the user\'s rows', () => {
    const rows = [
      fin({ n: 189, complevel: '9' }),
      pFin({ n: 190, complevel: '2' }), pFin({ n: 191, complevel: '2' }),
    ];
    const out = category.complevelCheck(rows, null);
    assert.equal(out[0].check, '');
    assert.ok(out[1].check.includes('complevel 2'), out[1].check);
    assert.ok(out[2].check.includes('complevel 2'), out[2].check);
  });

  test('complevelCheck with no user rows takes the players\' majority', () => {
    const rows = [pFin({ n: 190, complevel: '9' }), pFin({ n: 191, complevel: '9' }), pFin({ n: 192, complevel: '2' })];
    const out = category.complevelCheck(rows, null);
    assert.equal(out[0].check, '');
    assert.equal(out[1].check, '');
    assert.ok(out[2].check.startsWith('complevel 2 ('), out[2].check);
  });
});
