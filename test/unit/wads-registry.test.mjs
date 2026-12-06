import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildWad, mapLumps } from '../helpers/build-wad.mjs';
import { parseWad } from '../../scripts/lib/wad/wad.mjs';
import { GAMEPLAY_LUMPS, isGameplayWad, loadRegistry, identifyWad } from '../../scripts/lib/wads-registry.mjs';
import * as registryLib from '../../scripts/lib/wads-registry.mjs';

// Namespace access so a missing export fails each test with a TypeError instead of breaking module linking.

// AC18: WAD identity via the registry. Pure module; only cases 29-31 touch the disk
// (the repo's own tracked data/wads.json and git check-ignore).

const wad = (names) => parseWad(buildWad({ lumps: names.map((n) => ({ name: n })) }), 'x.wad');

// Returns the parsed WAD for a base name (path stripped, extension dropped, lower case), or null.
const baseOf = (f) => f.split(/[\\/]/).pop().replace(/\.[^.]*$/, '').toLowerCase();
const stubInspect = (byBase) => (file) => byBase[baseOf(file)] ?? null;
const noInspect = (file) => { throw new Error(`inspect must not be called (${file})`); };

const REG_OBJ = {
  wads: {
    lor: { files: ['id1.wad', 'id1-res.wad', 'id1-mus.wad', 'id1-tex.wad', 'id1-weap.wad', 'iddm1.wad'] },
    btsx_e1: { files: ['btsx_e1a.wad', 'btsx_e1b.wad'] },
    sodfinal: { files: ['sodfinal.wad'], aliases: ['sod.wad'] },
    sunlust: { files: ['sunlust.wad'] },
  },
  cosmetic: ['Evit2_demo.wad'],
};
const REG = loadRegistry(JSON.stringify(REG_OBJ));

const CL_OBJ = {
  wads: {
    strg: { files: ['strg.wad'] },
    sunlust: { files: ['sunlust.wad'] },
    doom: { files: [] },
    doom2: { files: [] },
    plutonia: { files: ['plutonia.wad'] },
  },
  cosmetic: ['Evit2_demo.wad'],
};
const CL_REG = loadRegistry(JSON.stringify(CL_OBJ));
const ID1_SET = ['id1.wad', 'id1-res.wad', 'id1-mus.wad', 'id1-tex.wad', 'id1-weap.wad', 'iddm1.wad'];

// DSDHACKED is in the plan's contract list, but at 9 characters it cannot be a WAD lump name
// (8-byte limit; buildWad rejects it), so it gets no single-lump subtest.
const LISTED_GAMEPLAY_LUMPS = [
  'DEHACKED', 'MAPINFO', 'UMAPINFO', 'ZMAPINFO', 'EMAPINFO', 'DMAPINFO', 'DECORATE', 'ZSCRIPT',
  'OPTIONS', 'COMPLVL', 'GAMECONF',
  'THINGS', 'LINEDEFS', 'SIDEDEFS', 'VERTEXES', 'SECTORS', 'SEGS', 'SSECTORS', 'NODES', 'TEXTMAP', 'BEHAVIOR',
];

describe('isGameplayWad', () => {
  test('isGameplayWad: palette and sprites only is cosmetic', () => {
    assert.equal(isGameplayWad(wad(['PLAYPAL', 'S_START', 'TROOA1', 'S_END'])), false);
  });

  test('isGameplayWad: a lone DSDAPREF lump is cosmetic', () => {
    assert.equal(isGameplayWad(wad(['DSDAPREF'])), false);
  });

  test('isGameplayWad: names that only look like maps are not maps', () => {
    assert.equal(isGameplayWad(wad(['MAPTITLE', 'INTERPIC', 'D_RUNNIN', 'CWILV00'])), false);
  });

  test('isGameplayWad: a MAPxx or ExMy map is gameplay', () => {
    const map01 = parseWad(buildWad({ lumps: mapLumps('MAP01', { THINGS: Buffer.alloc(10) }) }), 'x.wad');
    assert.equal(isGameplayWad(map01), true, 'MAP01 with THINGS');
    assert.equal(isGameplayWad(wad(['E1M1'])), true, 'bare E1M1 marker');
  });

  test('isGameplayWad: each gameplay lump alone makes it gameplay', async (t) => {
    assert.ok(GAMEPLAY_LUMPS instanceof Set, 'GAMEPLAY_LUMPS is a Set');
    for (const name of LISTED_GAMEPLAY_LUMPS) {
      await t.test(name, () => {
        assert.ok(GAMEPLAY_LUMPS.has(name), `GAMEPLAY_LUMPS has ${name}`);
        assert.equal(isGameplayWad(wad([name])), true);
      });
    }
  });

  test('isGameplayWad: lump names are compared case-insensitively', () => {
    assert.equal(isGameplayWad(wad(['dehacked'])), true);
  });
});

describe('loadRegistry', () => {
  test('loadRegistry accepts JSON text or an object', () => {
    for (const [label, input] of [['text', JSON.stringify(REG_OBJ)], ['object', structuredClone(REG_OBJ)]]) {
      const r = identifyWad({ iwad: 'doom2.wad', pwads: ['sod.wad'] }, loadRegistry(input), { inspect: noInspect });
      assert.equal(r.id, 'sodfinal', label);
      assert.equal(r.known, true, label);
    }
  });

  test('loadRegistry rejects invalid JSON', () => {
    assert.throws(() => loadRegistry('{ "wads": '));
  });

  test('loadRegistry rejects a file listed in two entries', () => {
    const reg = { wads: { a: { files: ['x.wad'] }, b: { files: ['y.wad'], aliases: ['X.WAD'] } } };
    assert.throws(() => loadRegistry(JSON.stringify(reg)), /x/i);
  });

  test('loadRegistry rejects a file that is both cosmetic and in an entry', () => {
    const reg = { wads: { a: { files: ['x.wad'] } }, cosmetic: ['x.wad'] };
    assert.throws(() => loadRegistry(JSON.stringify(reg)), /x/i);
  });
});

describe('identifyWad', () => {
  const id = (pwads, opts = { inspect: noInspect }, iwad = 'doom2.wad') => identifyWad({ iwad, pwads }, REG, opts);

  test('identifyWad maps a single registered PWAD to its id', () => {
    assert.deepEqual(id(['sunlust.wad']), { id: 'sunlust', known: true, cosmetic: [], unknownFiles: [] });
  });

  test('identifyWad matches a multi-file set in any order, case and path', () => {
    const r = id(['C:\\w\\IDDM1.WAD', 'id1-weap.wad', 'ID1.wad', 'id1-tex.wad', 'id1-mus.wad', 'id1-res.wad']);
    assert.equal(r.id, 'lor');
    assert.equal(r.known, true);
  });

  test('identifyWad matches btsx_e1 from its two PWADs', () => {
    const r = id(['btsx_e1a.wad', 'btsx_e1b.wad']);
    assert.equal(r.id, 'btsx_e1');
    assert.equal(r.known, true);
  });

  test('identifyWad does not match part of a set', () => {
    const r = id(['btsx_e1a.wad']);
    assert.equal(r.id, 'btsx_e1a');
    assert.equal(r.known, false);
    assert.deepEqual(r.unknownFiles, []);
  });

  test('identifyWad does not match a superset', () => {
    const r = id(['sunlust.wad', 'btsx_e1a.wad']);
    assert.equal(r.id, 'sunlust');
    assert.equal(r.known, false);
  });

  test('identifyWad resolves a renamed file through an alias', () => {
    const r = id(['SOD.WAD']);
    assert.equal(r.id, 'sodfinal');
    assert.equal(r.known, true);
  });

  test('identifyWad ignores a PWAD listed as cosmetic without inspecting it', () => {
    assert.deepEqual(id(['sunlust.wad', 'Evit2_demo.wad']),
      { id: 'sunlust', known: true, cosmetic: ['Evit2_demo.wad'], unknownFiles: [] });
  });

  test('identifyWad ignores an unlisted PWAD with no gameplay lumps', () => {
    const r = id(['sunlust.wad', 'hud.wad'], { inspect: stubInspect({ hud: wad(['PLAYPAL', 'STBAR']) }) });
    assert.deepEqual(r, { id: 'sunlust', known: true, cosmetic: ['hud.wad'], unknownFiles: [] });
  });

  test('identifyWad counts an unlisted PWAD with gameplay lumps', () => {
    const r = id(['sunlust.wad', 'fix.wad'], { inspect: stubInspect({ fix: wad(['DEHACKED']) }) });
    assert.equal(r.id, 'sunlust');
    assert.equal(r.known, false);
    assert.deepEqual(r.cosmetic, []);
    assert.deepEqual(r.unknownFiles, []);
  });

  test('identifyWad falls back to the first gameplay PWAD, skipping cosmetic ones', () => {
    const sunder = parseWad(buildWad({ lumps: mapLumps('MAP01', { THINGS: Buffer.alloc(10) }) }), 'Sunder 2512.wad');
    const r = id(['hud.wad', 'Sunder 2512.wad'], { inspect: stubInspect({ hud: wad(['PLAYPAL']), 'sunder 2512': sunder }) });
    assert.equal(r.id, 'sunder 2512');
    assert.equal(r.known, false);
    assert.deepEqual(r.cosmetic, ['hud.wad']);
  });

  test('identifyWad flags an unlisted PWAD it cannot inspect instead of guessing', () => {
    const r = id(['sunlust.wad', 'missing.wad'], { inspect: () => null });
    assert.equal(r.id, 'sunlust');
    assert.equal(r.known, false);
    assert.deepEqual(r.unknownFiles, ['missing.wad']);
    assert.deepEqual(r.cosmetic, []);
  });

  test('identifyWad without inspect flags every unlisted PWAD', () => {
    const r = identifyWad({ iwad: 'doom2.wad', pwads: ['strg.wad'] }, REG);
    assert.equal(r.id, 'strg');
    assert.equal(r.known, false);
    assert.deepEqual(r.unknownFiles, ['strg.wad']);
  });

  test('identifyWad never inspects registered set members', () => {
    let r;
    assert.doesNotThrow(() => { r = id([...ID1_SET]); });
    assert.equal(r.id, 'lor');
  });

  test('identifyWad uses the IWAD base name when there are no PWADs', () => {
    const a = identifyWad({ iwad: 'C:\\iwads\\DOOM2.WAD', pwads: [] }, REG, { inspect: noInspect });
    assert.equal(a.id, 'doom2');
    assert.equal(a.known, true);
    const b = identifyWad({ iwad: 'plutonia.wad', pwads: [] }, REG, { inspect: noInspect });
    assert.equal(b.id, 'plutonia');
    assert.equal(b.known, true);
  });

  test('identifyWad uses the IWAD when every PWAD is cosmetic', () => {
    const r = id(['Evit2_demo.wad']);
    assert.equal(r.id, 'doom2');
    assert.equal(r.known, true);
    assert.deepEqual(r.cosmetic, ['Evit2_demo.wad']);
  });

  test('identifyWad returns null without an IWAD or PWADs', () => {
    const r = identifyWad({ iwad: null, pwads: [] }, REG, { inspect: noInspect });
    assert.strictEqual(r.id, null);
    assert.equal(r.known, false);
  });

  test('identifyWad returns the registry id exactly as written', () => {
    const reg = loadRegistry({ wads: { AAliens: { files: ['aaliens.wad'] } } });
    const r = identifyWad({ iwad: 'doom2.wad', pwads: ['AAliens.wad'] }, reg, { inspect: noInspect });
    assert.equal(r.id, 'AAliens');
    assert.equal(r.known, true);
  });
});

describe('the registry holds identity only (user, 2026-12-06: complevel is per demo)', () => {
  test('there is no wadComplevel and entries carry no complevel', () => {
    assert.equal(registryLib.wadComplevel, undefined);
    assert.equal('complevel' in CL_REG.entries.find(e => e.id === 'strg'), false);
  });

  test('an entry with a complevel is an error naming the id and saying where complevels are kept', () => {
    const reg = { wads: { myid: { files: ['x.wad'], complevel: 2 } } };
    assert.throws(() => loadRegistry(JSON.stringify(reg)),
      (e) => /myid/.test(e.message) && /complevel/i.test(e.message) && /per demo/.test(e.message));
  });
});

describe('IWAD-only registry entries', () => {
  test('an IWAD-only demo is identified as the plain entry keyed by its IWAD', () => {
    const r = identifyWad({ iwad: 'C:\\iwads\\DOOM.WAD', pwads: [] }, CL_REG, { inspect: noInspect });
    assert.deepEqual(r, { id: 'doom', known: true, cosmetic: [], unknownFiles: [] });
  });

  test('the plutonia entry serves both -iwad and -file use', () => {
    const a = identifyWad({ iwad: 'plutonia.wad', pwads: [] }, CL_REG, { inspect: noInspect });
    const b = identifyWad({ iwad: 'doom2.wad', pwads: ['PLUTONIA.WAD'] }, CL_REG, { inspect: noInspect });
    for (const [label, r] of [['-iwad', a], ['-file', b]]) {
      assert.equal(r.id, 'plutonia', label);
      assert.equal(r.known, true, label);
      assert.deepEqual(r.unknownFiles, [], label);
    }
  });

  test('an entry without files never matches a PWAD set', () => {
    const inspect = stubInspect({ doom: wad(['E1M1']), x: wad(['E1M1']) });
    const a = identifyWad({ iwad: 'doom.wad', pwads: ['x.wad'] }, CL_REG, { inspect });
    assert.equal(a.id, 'x');
    assert.equal(a.known, false);
    const b = identifyWad({ iwad: 'doom.wad', pwads: ['doom.wad'] }, CL_REG, { inspect });
    assert.equal(b.id, 'doom');
    assert.equal(b.known, false, 'a PWAD named doom.wad is not owned by the files-less doom entry');
  });

  test('files-less entries load side by side', () => {
    const r = identifyWad({ iwad: 'DOOM2.WAD', pwads: ['Evit2_demo.wad'] }, CL_REG, { inspect: noInspect });
    assert.deepEqual(r, { id: 'doom2', known: true, cosmetic: ['Evit2_demo.wad'], unknownFiles: [] });
  });
});

describe('committed data/wads.json', () => {
  const WADS_JSON = new URL('../../data/wads.json', import.meta.url);
  const REPO = fileURLToPath(new URL('../../', import.meta.url));
  const committed = () => loadRegistry(readFileSync(WADS_JSON, 'utf8'));

  test('the committed data/wads.json loads', () => {
    assert.doesNotThrow(committed);
  });

  test("the committed registry maps the user's real WAD sets", () => {
    const reg = committed();
    const rows = [
      [['id1-tex.wad', 'iddm1.wad', 'id1.wad', 'id1-weap.wad', 'id1-mus.wad', 'id1-res.wad'], 'lor', []],
      [['btsx_e1a.wad', 'btsx_e1b.wad'], 'btsx_e1', []],
      [['sod.wad'], 'sodfinal', []],
      [['sodfinal.wad'], 'sodfinal', []],
      [['sunlust.wad', 'Evit2_demo.wad'], 'sunlust', ['Evit2_demo.wad']],
      [['strg.wad'], 'strg', []],
      [['sunder_old.wad'], 'sunder', []],
    ];
    for (const [pwads, wantId, wantCosmetic] of rows) {
      const r = identifyWad({ iwad: 'DOOM2.WAD', pwads }, reg);
      assert.deepEqual(r, { id: wantId, known: true, cosmetic: wantCosmetic, unknownFiles: [] }, pwads.join(' '));
    }
    const mscp = ['MSCP.wad', 'mscp.wad', 'mscp_v1a.wad', 'MSCP_v1a.wad']
      .map((f) => identifyWad({ iwad: 'DOOM2.WAD', pwads: [f] }, reg));
    for (const r of mscp) {
      assert.equal(r.known, true);
      assert.deepEqual(r.unknownFiles, []);
    }
    assert.deepEqual(mscp.map((r) => r.id), ['mscp', 'mscp', 'mscp', 'mscp']);
  });

  test('the committed registry identifies the IWADs by their plain entries', () => {
    const reg = committed();
    for (const [iwad, wantId] of [['DOOM.WAD', 'doom'], ['doom2.wad', 'doom2'], ['PLUTONIA.WAD', 'plutonia']]) {
      const r = identifyWad({ iwad, pwads: [] }, reg);
      assert.equal(r.id, wantId, iwad);
      assert.equal(r.known, true, iwad);
    }
    for (const id of ['doom', 'doom2']) {
      assert.equal(reg.entries.find((e) => e.id === id)?.files.size, 0, `${id} has no files`);
    }
  });

  test('data/wads.json is not git-ignored', (t) => {
    const r = spawnSync('git', ['check-ignore', '-q', 'data/wads.json'], { cwd: REPO });
    if (r.error) { t.skip('git is not available'); return; }
    assert.equal(r.status, 1);
  });
});

describe('registering a WAD from its file (user, 2026-12-06: the registry step of the WAD ingest)', () => {
  test('registerWad adds an entry named after the file (lower case, no extension); a cosmetic WAD goes to the cosmetic list', () => {
    const raw = { wads: { doom2: { files: [] } }, cosmetic: [] };
    const a = registryLib.registerWad(raw, { file: 'HolyHell.wad', gameplay: true });
    assert.deepEqual([a.id, a.kind, a.changed], ['holyhell', 'gameplay', true]);
    assert.deepEqual(a.raw.wads.holyhell, { files: ['HolyHell.wad'] });
    assert.deepEqual(raw.wads.holyhell, undefined, 'the input is not changed');
    const b = registryLib.registerWad(a.raw, { file: 'hud.wad', gameplay: false });
    assert.deepEqual([b.kind, b.raw.cosmetic], ['cosmetic', ['hud.wad']]);
  });

  test('registering a WAD that is already listed changes nothing', () => {
    const raw = { wads: { strg: { files: ['strg.wad'] } }, cosmetic: ['hud.wad'] };
    assert.deepEqual(registryLib.registerWad(raw, { file: 'STRG.wad', gameplay: true }), { raw, id: 'strg', kind: 'gameplay', changed: false });
    assert.equal(registryLib.registerWad(raw, { file: 'hud.wad', gameplay: false }).changed, false);
  });

  test('a file another entry owns, or an id taken by other files, is an error naming them; a path is read as its file name', () => {
    const raw = { wads: { sodfinal: { files: ['sodfinal.wad'], aliases: ['sod.wad'] }, mscp: { files: ['mscp_v1a.wad'], aliases: ['mscp.wad'] } } };
    assert.throws(() => registryLib.registerWad(raw, { file: 'sod.wad', gameplay: true }), /sod\.wad.*sodfinal/);
    // its own entry's alias: already listed
    assert.equal(registryLib.registerWad(raw, { file: 'C:\\wads\\mscp.wad', gameplay: true }).changed, false);
    assert.throws(() => registryLib.registerWad({ wads: { strg: { files: ['other.wad'] } } }, { file: 'strg.wad', gameplay: true }),
      /strg/);
  });

  test('formatRegistry writes one entry per line: the committed data/wads.json round-trips', () => {
    const text = readFileSync(new URL('../../data/wads.json', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    assert.equal(registryLib.formatRegistry(JSON.parse(text)), text);
  });
});
