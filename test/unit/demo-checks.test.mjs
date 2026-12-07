// BL18 (user, 2026-12-06): what a demo's names say against what the demo records. The file name and the folders on its
// path can name a WAD and a map; the file name names a category. A WAD or map that differs from the demo is an error (the
// demo is indexed, not replayed); a category that doesn't fit is a flag. Complevel, the widest setting, is checked per
// map folder (complevelCheck). Names that say nothing (no map number, not a WAD's name) are not checked.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { demoChecks, complevelCheck, withReplay, indexRow } from '../../scripts/lib/category.mjs';
import { loadRegistry } from '../../scripts/lib/wads-registry.mjs';
import { buildDemo } from '../helpers/build-demo.mjs';

const REG = loadRegistry({ wads: { strg: { files: ['strg.wad'], aliases: ['strg_v1.wad'] }, scythe2: { files: ['scythe2.wad'] },
  '10x10': { files: ['10x10.wad'] }, doom: { files: [] } } });
const demo = ({ cmdline = '-iwad "DOOM2.WAD" -file "STRG.wad"', map = 4, episode = 1, ...o } = {}) =>
  buildDemo({ map, episode, tics: 10, footer: { cmdline }, ...o });
const check = (file, folder, buf = demo()) => demoChecks(file, buf, REG, { folder });

describe('demoChecks: WAD and map named by the file name and folders (errors)', () => {
  test('names that agree with the demo: no error, no flags', () => {
    assert.deepEqual(check('strg04m-00189.lmp', 'strg/strg04'), { error: null, flags: [] });
  });

  test('a map number in the file name that is not the demo\'s map', () => {
    assert.match(check('strg02m-1.lmp', 'strg/strg04').error, /file name strg02m-1 says MAP02, but the demo is on MAP04/);
  });

  test('a map number at the end of the map folder\'s name that is not the demo\'s map', () => {
    assert.match(check('strg04m-1.lmp', 'strg/strg02').error, /folder strg02 says MAP02, but the demo is on MAP04/);
  });

  test('BB1\'s case: E1M1 demos named E1M2 in an e1m2 folder fail on both names', () => {
    const buf = demo({ cmdline: '-iwad "DOOM.WAD"', episode: 1, map: 1 });
    const e = check('E1M2-0150.lmp', 'kditd/success/e1m2', buf).error;
    assert.match(e, /file name E1M2-0150 says E1M2, but the demo is on E1M1/);
    assert.match(e, /folder e1m2 says E1M2/);
  });

  test('a WAD named by the file name or a folder that is not the demo\'s WAD', () => {
    assert.match(check('scythe204m-1.lmp', 'strg/strg04').error, /file name scythe204m-1 says scythe2, but the demo's footer names strg/);
    assert.match(check('strg04m-1.lmp', 'scythe2/strg04').error, /folder scythe2 says scythe2, but the demo's footer names strg/);
  });

  test('regression: a number followed by letters that are no category code is not a map (30uv = D2ALL, 30 maps UV)', () => {
    assert.deepEqual(check('30uv-00002.lmp', 'doom2/30uv', demo({ cmdline: '-iwad "DOOM2.WAD"', map: 1 })), { error: null, flags: [] });
  });

  test('aliases count as the WAD; names that are no WAD\'s name and have no map number say nothing', () => {
    assert.deepEqual(check('strg_v104m-1.lmp', 'strg/strg04'), { error: null, flags: [] });
    assert.deepEqual(check('mydemo.lmp', 'evit2/success'), { error: null, flags: [] });
    assert.deepEqual(check('10x1004m-1.lmp', '10x10', demo({ cmdline: '-iwad "DOOM2.WAD" -file "10x10.wad"' })), { error: null, flags: [] },
      'a folder that is a WAD\'s name is not read as a map (10x10 is not MAP10)');
  });
});

describe('demoChecks: the category in the file name against the header (flags)', () => {
  test('skill, players and the nomonsters / fast / respawn settings must fit the code', () => {
    assert.match(check('strg04m-1.lmp', 'strg/strg04', demo({ skill: 4 })).flags.join(), /m needs UV, the demo is NM/);
    assert.match(check('strg04n-1.lmp', 'strg/strg04', demo({ skill: 3 })).flags.join(), /n needs NM, the demo is UV/);
    assert.match(check('strg04o-1.lmp', 'strg/strg04').flags.join(), /o needs -nomonsters/);
    assert.match(check('strg04m-1.lmp', 'strg/strg04', demo({ nomonsters: 1 })).flags.join(), /m must not use -nomonsters/);
    assert.match(check('strg04m-1.lmp', 'strg/strg04', demo({ players: 2 })).flags.join(), /2 players/);
    assert.deepEqual(check('strg04f-1.lmp', 'strg/strg04', demo({ fast: 1 })).flags, []);
    assert.deepEqual(check('strg04-1.lmp', 'strg/strg04').flags, [], 'UV Speed');
    assert.deepEqual(check('strg04x-1.lmp', 'strg/strg04').flags, [], 'no known code: nothing to check');
  });

  test('a Boom/MBF header carries no flags: they come from the footer\'s command line', () => {
    const buf = demo({ version: 203, cmdline: '-iwad "DOOM2.WAD" -file "STRG.wad" -fast' });
    assert.match(check('strg04m-1.lmp', 'strg/strg04', buf).flags.join(), /m must not use -fast/);
  });
});

describe('category after replay and complevel (flags)', () => {
  test('withReplay flags a finished run that does not satisfy the category in its name', () => {
    const row = { file: 'strg04m-1.lmp', intended: 'm', check: '' };
    const done = withReplay(row, { finished: true, analysis: { skill: 4, '100k': false, '100s': true }, kills: 1, secrets: 1, time: '1:00.00', timeTics: 2100 });
    assert.match(done.check, /finished run does not satisfy m/);
    assert.equal(withReplay(row, { finished: false }).check, '', 'an attempt says nothing about the category');
  });

  test('indexRow keeps the checks; complevelCheck flags rows off the expected complevel (the WAD\'s COMPLVL, else most rows)', () => {
    const r = indexRow({ path: 'strg/strg04/strg04m-1.lmp', buf: demo(), mtime: new Date(0), wad: 'strg', map: 'MAP04', check: 'x' });
    assert.equal(r.check, 'x');
    const rows = ['21', '21', '9', ''].map((complevel, i) => ({ file: `f${i}.lmp`, complevel, check: '' }));
    assert.deepEqual(complevelCheck(rows).map(x => x.check), ['', '', 'complevel 9 (most demos here: 21)', '']);
    assert.deepEqual(complevelCheck(rows, 9).map(x => x.check), ['complevel 21 (the WAD\'s COMPLVL: 9)', 'complevel 21 (the WAD\'s COMPLVL: 9)', '', '']);
    assert.deepEqual(complevelCheck(rows.slice(1, 3)).map(x => x.check), ['', ''], 'a tie: no expected complevel');
    const again = complevelCheck(complevelCheck(rows));
    assert.equal(again[2].check, 'complevel 9 (most demos here: 21)', 'rerunning replaces the complevel flag, never repeats it');
  });
});

// BL19 AC4 (user, 2026-12-07): a player's demo is checked against its map folder. The owner folder (`others/<player>`)
// is never a WAD or map claim; a user's demo keeps the claims of its own folders.
describe('demoChecks with an owner folder (BL19 AC4)', () => {
  const MAP01 = demo({ map: 1, episode: 1 });
  const SCYTHE2_FOOTER = demo({ cmdline: '-iwad "DOOM2.WAD" -file "SCYTHE2.wad"' });
  const STRG_FOOTER_MAP04 = demo();

  test('a player\'s demo in an owner folder named like another map does not claim that map', () => {
    const r = check('strg04m-00189.lmp', 'strg/strg04/others/player02', STRG_FOOTER_MAP04);
    assert.equal(r.error, null);
    assert.deepEqual(r.flags, []);
  });

  test('a player\'s demo in an owner folder named like a WAD does not claim that WAD', () => {
    const r = check('strg04m-00189.lmp', 'strg/strg04/others/scythe2', STRG_FOOTER_MAP04);
    assert.equal(r.error, null);
  });

  test('a player\'s demo on another map is named by its file name and map folder, never its owner folder', () => {
    const e = check('strg04m-00189.lmp', 'strg/strg04/others/player04', MAP01).error;
    assert.match(e, /file name strg04m-00189 says MAP04, but the demo is on MAP01/);
    assert.match(e, /folder strg04 says MAP04, but the demo is on MAP01/);
    assert.doesNotMatch(e, /player04/);
  });

  test('a player\'s demo whose WAD differs from the footer is still an error, named by the map folder', () => {
    const e = check('strg04m-00189.lmp', 'strg/strg04/others/player04', SCYTHE2_FOOTER).error;
    assert.match(e, /folder strg says strg, but the demo's footer names scythe2/);
    assert.doesNotMatch(e, /player04/);
  });

  test('GUARD: a user\'s demo keeps the claims of its own folders', () => {
    assert.equal(check('strg04m-00189.lmp', 'strg/strg02', STRG_FOOTER_MAP04).error,
      'folder strg02 says MAP02, but the demo is on MAP04');
    assert.equal(check('strg04m-00189.lmp', 'scythe2/strg04', STRG_FOOTER_MAP04).error,
      'folder scythe2 says scythe2, but the demo\'s footer names strg');
  });
});
