import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { formatTics, parseTime, demoNumber, TICRATE } from '../../scripts/lib/demo.mjs';
import { parseHeader, parseDemo, parseFooter, parseCmdline } from '../../scripts/lib/demo.mjs';
import {
  buildDemo, buildFooter, DEFAULT_PORT, DEFAULT_CMDLINE, DEFAULT_FEATURES,
} from '../helpers/build-demo.mjs';
import { readFileSync } from 'node:fs';
import { parseLevelstat, parseAnalysis, toCsv, parseCsv } from '../../scripts/lib/demo.mjs';
import * as demoLib from '../../scripts/lib/demo.mjs';
import { engineSource } from '../helpers/engine-src.mjs';

const fixture = name => readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'latin1');
const crlf = t => t.replace(/\r?\n/g, '\r\n');
const lf = t => t.replace(/\r\n/g, '\n');
const BOM = '﻿';

describe('formatTics', () => {
  test('formatTics formats 12956 tics as 6:10.17', () => {
    assert.equal(formatTics(12956), '6:10.17');
  });

  test('formatTics formats 0 tics as 0:00.00', () => {
    assert.equal(formatTics(0), '0:00.00');
  });

  test('formatTics formats exactly one minute as 1:00.00', () => {
    assert.equal(formatTics(60 * TICRATE), '1:00.00');
  });

  test('formatTics pads seconds below ten and stays under the minute one tic before it', () => {
    assert.equal(formatTics(2099), '0:59.97');
  });

  test('formatTics formats runs over ten minutes with two-digit minutes', () => {
    assert.equal(formatTics(22771), '10:50.60');
  });

  test('formatTics keeps counting minutes past an hour', () => {
    assert.equal(formatTics(126000), '60:00.00');
  });
});

describe('parseTime', () => {
  test('parseTime converts 6:10.17 to 12956 tics', () => {
    assert.equal(parseTime('6:10.17'), 12956);
  });

  test('parseTime ignores surrounding whitespace', () => {
    assert.equal(parseTime(' 6:10.17 \n'), 12956);
  });

  test('parseTime accepts whole seconds', () => {
    assert.equal(parseTime('6:10'), 12950);
  });

  test('parseTime round-trips every formatted tic count', () => {
    const mismatches = [];
    for (let t = 0; t <= 50000; t++) {
      const text = formatTics(t);
      const back = parseTime(text);
      if (back !== t) mismatches.push({ t, text, back });
    }
    assert.deepEqual(mismatches, []);
  });

  test('parseTime returns null for text that is not m:ss', () => {
    for (const x of ['', 'abc', '6:10.17x', '-1:00', '6']) {
      assert.equal(parseTime(x), null, `parseTime(${JSON.stringify(x)})`);
    }
  });
});

describe('demoNumber', () => {
  test('demoNumber reads the number from strg04m-00189.lmp', () => {
    assert.equal(demoNumber('strg04m-00189.lmp'), 189);
  });

  test('demoNumber is case-insensitive about the .lmp extension', () => {
    assert.equal(demoNumber('STRG04M-00189.LMP'), 189);
  });

  test('demoNumber works on a full path', () => {
    assert.equal(demoNumber('C:/demos/strg04m-00007.lmp'), 7);
  });

  test('demoNumber returns null for names without a number', () => {
    for (const x of ['strg04m.lmp', 'foo-.lmp', 'strg04m-00189', 'strg04m-00189.txt']) {
      assert.equal(demoNumber(x), null, `demoNumber(${JSON.stringify(x)})`);
    }
  });
});

describe('build-demo helper', () => {
  test('buildDemo lays out header, tics and end marker per format', () => {
    for (const [version, headerSize, ticSize] of [[109, 13, 4], [111, 13, 5], [202, 109, 4], [203, 109, 4]]) {
      for (let players = 1; players <= 4; players++) {
        const label = `v${version} players ${players}`;
        const buf = buildDemo({ version, players, tics: 3 });
        assert.equal(buf.length, headerSize + 3 * ticSize * players + 1, label);
        assert.equal(buf[0], version, label);
        assert.equal(buf.at(-1), 0x80, label);
        const bare = buildDemo({ version, players, tics: 3, marker: false });
        assert.equal(bare.length, headerSize + 3 * ticSize * players, `${label} without marker`);
      }
    }
  });

  test('buildDemo writes Boom and MBF signatures and the player slots at their offsets', () => {
    const boom = buildDemo({ version: 202, players: [1, 0, 0, 1] });
    assert.deepEqual([...boom.subarray(1, 7)], [0x1d, 0x42, 0x6f, 0x6f, 0x6d, 0xe6]);
    assert.equal(boom[7], 0);
    assert.deepEqual([...boom.subarray(77, 81)], [1, 0, 0, 1]);
    assert.deepEqual([...boom.subarray(81, 109)], Array(28).fill(0));

    const mbf = buildDemo({ version: 203 });
    assert.deepEqual([...mbf.subarray(1, 7)], [0x1d, 0x4d, 0x42, 0x46, 0xe6, 0x00]);
    assert.equal(mbf[7], 0);

    const vanilla = buildDemo({ players: [1, 0, 1, 0] });
    assert.deepEqual([...vanilla.subarray(9, 13)], [1, 0, 1, 0]);
  });

  test('buildFooter writes a PWAD the way dsda-doom does', () => {
    const features = 'F\n0x00-abc';
    const f = buildFooter({ port: 'P', cmdline: 'C ', features });
    assert.equal(f.toString('latin1', 0, 4), 'PWAD');
    assert.equal(f.readInt32LE(4), 3);
    const dir = f.readInt32LE(8);
    assert.equal(f.length, dir + 3 * 16);
    assert.equal(f.toString('latin1', 12, 14), '\n\n');
    const expected = [
      ['FEATURES', Buffer.concat([Buffer.from(features, 'latin1'), Buffer.alloc(8)])],
      ['PORTNAME', Buffer.from('P', 'latin1')],
      ['CMDLINE', Buffer.from('C ', 'latin1')],
    ];
    expected.forEach(([name, data], i) => {
      const e = dir + 16 * i;
      const pos = f.readInt32LE(e), size = f.readInt32LE(e + 4);
      const rawName = Buffer.alloc(8);
      Buffer.from(name, 'latin1').copy(rawName);
      assert.deepEqual(f.subarray(e + 8, e + 16), rawName, `entry ${i} name`);
      assert.deepEqual(f.subarray(pos, pos + size), data, `${name} data`);
      assert.equal(f.toString('latin1', pos + size, pos + size + 1), '\n', `separator after ${name}`);
    });
  });
});

describe('parseHeader', () => {
  test('parseHeader reads every vanilla 1.9 header field', () => {
    const buf = buildDemo({
      version: 109, skill: 2, episode: 3, map: 7, deathmatch: 1, respawn: 1, fast: 1,
      nomonsters: 1, consoleplayer: 2, players: [1, 0, 1, 0],
    });
    assert.deepEqual(parseHeader(buf), {
      format: 'vanilla', version: 109, ticSize: 4, skill: 2, episode: 3, map: 7, deathmatch: 1,
      respawn: 1, fast: 1, nomonsters: 1, consoleplayer: 2, players: [1, 0, 1, 0], headerSize: 13,
    });
  });

  test('parseHeader treats versions 104 to 110 as vanilla with 4-byte tics', () => {
    for (let v = 104; v <= 110; v++) {
      const h = parseHeader(buildDemo({ version: v }));
      assert.equal(h.format, 'vanilla', `v${v}`);
      assert.equal(h.ticSize, 4, `v${v}`);
      assert.equal(h.headerSize, 13, `v${v}`);
      assert.equal(h.version, v, `v${v}`);
    }
  });

  test('parseHeader reads version 111 as longtics with 5-byte tics', () => {
    const h = parseHeader(buildDemo({ version: 111, skill: 4, map: 4 }));
    assert.equal(h.format, 'longtics');
    assert.equal(h.ticSize, 5);
    assert.equal(h.headerSize, 13);
    assert.equal(h.skill, 4);
    assert.equal(h.map, 4);
  });

  const boomOpts = (version) => ({
    version, skill: 4, episode: 1, map: 12, deathmatch: 2, consoleplayer: 1,
    players: [1, 1, 0, 0], options: Buffer.alloc(64, 0xee),
  });
  const boomExpected = (version) => ({
    format: 'boom/mbf', version, ticSize: 4, skill: 4, episode: 1, map: 12, deathmatch: 2,
    consoleplayer: 1, players: [1, 1, 0, 0], headerSize: 109,
  });

  test('parseHeader reads Boom 202 fields at the Boom offsets', () => {
    assert.deepEqual(parseHeader(buildDemo(boomOpts(202))), boomExpected(202));
  });

  test('parseHeader reads MBF 203 fields at the same offsets', () => {
    assert.deepEqual(parseHeader(buildDemo(boomOpts(203))), boomExpected(203));
  });

  test('parseHeader returns null for unsupported versions', () => {
    for (const v of [0, 4, 103, 112, 199, 204, 210, 214, 221, 255]) {
      assert.equal(parseHeader(Buffer.from([v, ...Array(120).fill(0)])), null, `version ${v}`);
    }
  });
});

describe('parseDemo', () => {
  test('parseDemo reports format, skill, map, players, tics and time', () => {
    const r = parseDemo(buildDemo({ version: 109, skill: 3, episode: 1, map: 4, tics: 350 }));
    assert.equal(r.format, 'vanilla');
    assert.equal(r.version, 109);
    assert.equal(r.skill, 'UV');
    assert.equal(r.map, 'MAP04');
    assert.equal(r.players, 1);
    assert.equal(r.tics, 350);
    assert.equal(r.time, '0:10.00');
    assert.equal(r.error, '');
    assert.equal(r.nomonsters, false);
  });

  test('parseDemo names maps MAPxx for episode 1 and ExMy for later episodes', () => {
    const names = [[1, 4], [2, 3], [4, 1]].map(([episode, map]) => parseDemo(buildDemo({ episode, map })).map);
    assert.deepEqual(names, ['MAP04', 'E2M3', 'E4M1']);
  });

  test('parseDemo names skills ITYTD to NM and shows unknown skills as numbers', () => {
    const names = [0, 1, 2, 3, 4, 5].map((skill) => parseDemo(buildDemo({ skill })).skill);
    assert.deepEqual(names, ['ITYTD', 'HNTR', 'HMP', 'UV', 'NM', '5']);
  });

  test('parseDemo reports nomonsters from a vanilla header', () => {
    assert.equal(parseDemo(buildDemo({ nomonsters: 1 })).nomonsters, true);
  });

  test('parseDemo stops at the end marker right after the header', () => {
    for (const version of [109, 202]) {
      const r = parseDemo(buildDemo({ version, tics: 0 }));
      assert.equal(r.tics, 0, `v${version}`);
      assert.equal(r.time, '0:00.00', `v${version}`);
      assert.equal(r.error, '', `v${version}`);
    }
  });

  test('parseDemo ignores 0x80 bytes inside a tic', () => {
    for (const version of [109, 202]) {
      const r = parseDemo(buildDemo({ version, tics: 10, cmd: [0x19, 0x80, 0x80, 0x80] }));
      assert.equal(r.tics, 10, `v${version}`);
      assert.equal(r.error, '', `v${version}`);
    }
  });

  test('parseDemo steps 5 bytes per tic in longtics demos', () => {
    const r = parseDemo(buildDemo({ version: 111, tics: 10, cmd: [0, 0, 0, 0, 0x80] }));
    assert.equal(r.tics, 10);
    assert.equal(r.error, '');
    assert.equal(r.format, 'longtics');
  });

  test('parseDemo counts one tic per round of player commands', () => {
    for (const version of [109, 111, 202, 203]) {
      for (let players = 1; players <= 4; players++) {
        const label = `v${version} players ${players}`;
        const r = parseDemo(buildDemo({ version, players, tics: 10, cmd: [0x19, 0x80, 0x80, 0x80, 0x80] }));
        assert.equal(r.tics, 10, label);
        assert.equal(r.players, players, label);
        assert.equal(r.error, '', label);
      }
    }
  });

  test('parseDemo counts only players in the game when slots are not contiguous', () => {
    const r = parseDemo(buildDemo({ version: 109, players: [1, 0, 0, 1], tics: 7 }));
    assert.equal(r.players, 2);
    assert.equal(r.tics, 7);
  });

  test('parseDemo ignores 0x80 bytes inside the Boom options block', () => {
    const r = parseDemo(buildDemo({ version: 202, options: Buffer.alloc(64, 0x80), tics: 7 }));
    assert.equal(r.tics, 7);
    assert.equal(r.error, '');
  });

  test('parseDemo reports a missing end marker as truncated', () => {
    const r = parseDemo(buildDemo({ tics: 5, marker: false }));
    assert.match(r.error, /truncated/);
    assert.equal(r.tics, 5);
    assert.equal(r.port, '');
    assert.equal(r.cmdline, '');
  });

  test('parseDemo counts whole tics when the file ends inside a tic', () => {
    const r = parseDemo(Buffer.concat([buildDemo({ tics: 5, marker: false }), Buffer.from([1, 2])]));
    assert.match(r.error, /truncated/);
    assert.equal(r.tics, 5);
  });

  test('parseDemo reports a file cut inside its header as truncated with 0 tics', () => {
    for (const [version, length] of [[109, 5], [202, 50]]) {
      const label = `v${version} cut to ${length} bytes`;
      const r = parseDemo(buildDemo({ version }).subarray(0, length));
      assert.match(r.error, /truncated/, label);
      assert.equal(r.tics, 0, label);
      assert.equal(r.time, '0:00.00', label);
    }
  });

  test('parseDemo gives an error, not a crash, for unsupported versions', () => {
    for (const v of [221, 214, 0]) {
      const buf = Buffer.from([v, 0, 0, 0]);
      assert.doesNotThrow(() => parseDemo(buf), `version ${v}`);
      const r = parseDemo(buf);
      assert.equal(r.error, 'unsupported demo version ' + v);
      assert.equal(r.tics, null, `version ${v}`);
      assert.equal(r.format, '', `version ${v}`);
    }
  });

  test('parseDemo gives an error, not a crash, for an empty file', () => {
    assert.doesNotThrow(() => parseDemo(Buffer.alloc(0)));
    const r = parseDemo(Buffer.alloc(0));
    assert.match(r.error, /unsupported demo version/);
    assert.equal(r.tics, null);
  });

  test('parseDemo reads the dsda-doom footer after the end marker', () => {
    const r = parseDemo(buildDemo({
      version: 109, tics: 3,
      footer: {
        port: 'dsda-doom v0.29.4',
        cmdline: '-iwad "DOOM2.WAD" -file "Sunder 2512.wad" -complevel 2 ',
        features: 'Turbo\n0x0000000000000004-0123456789abcdef0123456789abcdef',
      },
    }));
    assert.equal(r.port, 'dsda-doom v0.29.4');
    assert.equal(r.cmdline, '-iwad "DOOM2.WAD" -file "Sunder 2512.wad" -complevel 2');
    assert.equal(r.features, 'Turbo');
    assert.equal(r.tics, 3);
    assert.equal(r.error, '');
  });

  test('parseDemo leaves footer fields empty when the demo has no footer', () => {
    const r = parseDemo(buildDemo({ tics: 3 }));
    assert.equal(r.port, '');
    assert.equal(r.cmdline, '');
    assert.equal(r.features, '');
    assert.equal(r.error, '');
    assert.equal(r.tics, 3);
  });

  test('parseDemo ignores bytes after the marker that are not a PWAD', () => {
    const r = parseDemo(buildDemo({ tics: 3, footer: Buffer.from('JUNKJUNKJUNKJUNK') }));
    assert.equal(r.port, '');
    assert.equal(r.cmdline, '');
    assert.equal(r.features, '');
    assert.equal(r.tics, 3);
    assert.equal(r.error, '');
  });

  test('parseDemo survives a footer with a negative directory offset', () => {
    const r = parseDemo(buildDemo({ tics: 3, footer: { dirOffset: -100000 } }));
    assert.equal(r.tics, 3);
    assert.equal(r.error, '');
    assert.equal(r.port, '');
    assert.equal(r.cmdline, '');
    assert.equal(r.features, '');
  });
});

// B02 AC3/AC4: the demo's recorded complevel. Rule (engine-faithful, decision 1 at approval):
// Boom/MBF header -> header-implied level; else footer -complevel; else null.
describe('parseDemo recorded complevel', () => {
  const withCl = (cmdline, opts = {}) => buildDemo({ tics: 2, ...opts, footer: { cmdline } });
  const LXDOOM_SIG = [0x1d, 0x42, 0x6f, 0x6f, 0x6d, 0xe6];
  const lxdoom = () => { const b = buildDemo({ version: 203, tics: 2 }); Buffer.from(LXDOOM_SIG).copy(b, 1); return b; };
  // complevel_t names -> values, from dsda-doom's doomtype.h (enum order)
  const complevels = () => {
    const src = engineSource('doomtype.h');
    const body = src.slice(src.indexOf('typedef enum {'), src.indexOf('} complevel_t_e'));
    const names = [...body.matchAll(/^\s*(\w+_compatibility)\s*,/gm)].map((m) => m[1]);
    return Object.fromEntries(names.map((n, i) => [n, i]));
  };
  const cl = (buf) => parseDemo(buf).complevel;

  test('parseDemo reports the footer -complevel of a vanilla demo', () => {
    assert.strictEqual(cl(withCl('-iwad "DOOM.WAD" -complevel 3')), 3);
    assert.strictEqual(cl(withCl('-iwad "DOOM2.WAD" -file "strg.wad" -complevel 2')), 2);
  });

  // Changed after the B-02 code review: like G_GetOriginalDoomCompatLevel (g_game.c), a vanilla demo without
  // -complevel gets the level the engine infers from its version and footer IWAD; with no footer it stays null.
  test('regression: a vanilla demo without -complevel gets the level the engine infers', () => {
    const lv = complevels();
    assert.strictEqual(cl(withCl('-iwad "DOOM2.WAD" -file "strg.wad"')), lv.doom2_19_compatibility, 'Doom 2 IWAD');
    assert.strictEqual(cl(withCl('-iwad "DOOM.WAD"')), lv.ultdoom_compatibility, 'Doom 1 IWAD (Ultimate Doom)');
    assert.strictEqual(cl(withCl('-iwad "plutonia.wad"')), lv.finaldoom_compatibility, 'Plutonia');
    assert.strictEqual(cl(withCl('-iwad "TNT.WAD"')), lv.finaldoom_compatibility, 'TNT');
    assert.strictEqual(cl(withCl('-iwad "DOOM2.WAD"', { version: 106 })), lv.doom_1666_compatibility, 'version < 107');
    assert.strictEqual(cl(withCl('-iwad "DOOM2.WAD"', { version: 110 })), lv.tasdoom_compatibility, 'version 110');
    assert.strictEqual(cl(buildDemo({ tics: 2 })), null, 'no footer');
    assert.strictEqual(cl(buildDemo({ version: 111, tics: 2 })), null, 'longtics, no footer');
  });

  test('parseDemo reports no complevel for an unsupported version or an empty file', () => {
    assert.strictEqual(cl(Buffer.from([99, 0, 0, 0])), null, 'unsupported version');
    assert.strictEqual(cl(Buffer.alloc(0)), null, 'empty file');
  });

  test('parseDemo ignores a footer -complevel that is not a number', () => {
    assert.strictEqual(cl(withCl('-iwad "DOOM.WAD" -complevel x')), null);
  });

  test("parseDemo derives complevel 9 or 7 from a Boom 202 header's compat byte", () => {
    assert.strictEqual(cl(buildDemo({ version: 202, compat: 0, tics: 2 })), 9, '202 compat 0');
    assert.strictEqual(cl(buildDemo({ version: 202, compat: 1, tics: 2 })), 7, '202 compat 1');
    assert.strictEqual(cl(withCl('-iwad "DOOM2.WAD" -file "haste.wad"', { version: 202 })), 9,
      '202 + footer without -complevel');
  });

  test("parseDemo derives complevel 8 or 7 from a Boom 200/201 header's compat byte", () => {
    const rows = [[200, 0, 8], [200, 1, 7], [201, 0, 8], [201, 1, 7]];
    const actual = rows.map(([version, compat]) => cl(buildDemo({ version, compat, tics: 2 })));
    assert.deepEqual(actual, rows.map((r) => r[2]));
  });

  test('parseDemo derives complevel 11 from an MBF 203 header and 10 from an LxDoom 203 header', () => {
    assert.strictEqual(cl(buildDemo({ version: 203, tics: 2 })), 11, 'MBF');
    assert.strictEqual(cl(lxdoom()), 10, 'LxDoom');
  });

  // Decision 1 at approval: G_ReadDemoHeader sets the Boom/MBF level from the header and ignores -complevel.
  test("parseDemo prefers a Boom/MBF header's complevel over the footer -complevel, like the engine", () => {
    assert.strictEqual(cl(withCl('-iwad "DOOM2.WAD" -file "x.wad" -complevel 11', { version: 202 })), 9);
  });

  test('parseDemo derives the header complevel of a truncated Boom demo', () => {
    const r = parseDemo(buildDemo({ version: 202, tics: 2, marker: false }));
    assert.strictEqual(r.complevel, 9);
    assert.match(r.error, /truncated/);
  });

  test("parseDemo's header-implied complevels match complevel_t in dsda-doom", () => {
    const c = complevels();
    const actual = [
      buildDemo({ version: 200, compat: 0, tics: 2 }),
      buildDemo({ version: 202, compat: 0, tics: 2 }),
      buildDemo({ version: 202, compat: 1, tics: 2 }),
      buildDemo({ version: 203, tics: 2 }),
      lxdoom(),
    ].map(cl);
    assert.deepEqual(actual, [c.boom_201_compatibility, c.boom_202_compatibility,
      c.boom_compatibility_compatibility, c.mbf_compatibility, c.lxdoom_1_compatibility]);
  });
});

describe('parseFooter', () => {
  const prefix = Buffer.from('XXXXXXXXXXXXXXXX');
  const behindPrefix = (opts) => Buffer.concat([prefix, buildFooter(opts)]);
  const EMPTY = { port: '', cmdline: '', features: '' };
  const DEFAULT_RESULT = {
    port: DEFAULT_PORT, cmdline: DEFAULT_CMDLINE.trim(), features: DEFAULT_FEATURES.split('\n')[0],
  };

  test('parseFooter reads PORTNAME, CMDLINE and FEATURES from the footer at start', () => {
    assert.deepEqual(parseFooter(behindPrefix(), 16), DEFAULT_RESULT);
  });

  test('parseFooter trims NUL padding and whitespace and keeps the first FEATURES line', () => {
    const r = parseFooter(behindPrefix({
      port: '  dsda-doom v0.29.4\n', cmdline: '-file "a b.wad" ', features: 'Pacifist\n0x01-ffff',
    }), 16);
    assert.equal(r.port, 'dsda-doom v0.29.4');
    assert.equal(r.cmdline, '-file "a b.wad"');
    assert.equal(r.features, 'Pacifist');
  });

  test('parseFooter finds lumps by name in any order and ignores unknown lumps', () => {
    const buf = behindPrefix({
      lumps: [
        { name: 'CMDLINE', data: '-file x.wad' },
        { name: 'EXTRA', data: 'zzz' },
        { name: 'PORTNAME', data: 'P' },
      ],
    });
    assert.deepEqual(parseFooter(buf, 16), { port: 'P', cmdline: '-file x.wad', features: '' });
  });

  test('parseFooter returns empty fields when there is no PWAD at start', () => {
    const buf = behindPrefix();
    assert.deepEqual(parseFooter(buf, buf.length), EMPTY, 'start at the end');
    assert.deepEqual(parseFooter(buf, buf.length + 100), EMPTY, 'start beyond the end');
    assert.deepEqual(parseFooter(Buffer.from('PWAD\x01\x00', 'latin1'), 0), EMPTY, 'short header');
    assert.deepEqual(parseFooter(Buffer.from('IWAD' + '\0'.repeat(20), 'latin1'), 0), EMPTY, 'IWAD');
  });

  test('parseFooter tolerates a directory offset past the end of the buffer', () => {
    const buf = behindPrefix({ dirOffset: 0x7fffffff });
    assert.doesNotThrow(() => parseFooter(buf, 16));
    assert.deepEqual(parseFooter(buf, 16), EMPTY);
  });

  test('parseFooter reads the entries that exist when numlumps is too large', () => {
    const buf = behindPrefix({ numlumps: 0x7fffffff });
    assert.doesNotThrow(() => parseFooter(buf, 16));
    assert.deepEqual(parseFooter(buf, 16), DEFAULT_RESULT);
  });

  test('parseFooter reads nothing when numlumps is negative', () => {
    assert.deepEqual(parseFooter(behindPrefix({ numlumps: -1 }), 16), EMPTY);
  });

  test('parseFooter skips a lump that runs past the end and still reads the others', () => {
    const r = parseFooter(behindPrefix({
      lumps: [
        { name: 'PORTNAME', data: 'P' },
        { name: 'CMDLINE', data: '-file a.wad', size: 1_000_000 },
      ],
    }), 16);
    assert.equal(r.port, 'P');
    assert.equal(r.cmdline, '');
  });

  test('parseFooter tolerates a negative directory offset', () => {
    const buf = behindPrefix({ dirOffset: -1000 });
    let r;
    assert.doesNotThrow(() => { r = parseFooter(buf, 16); });
    assert.deepEqual(r, EMPTY);
  });

  test('parseFooter ignores a lump whose position points before the footer', () => {
    const r = parseFooter(behindPrefix({
      lumps: [
        { name: 'PORTNAME', data: 'P', pos: -8, size: 8 },
        { name: 'CMDLINE', data: '-file a.wad' },
      ],
    }), 16);
    assert.equal(r.port, '');
    assert.equal(r.cmdline, '-file a.wad');
  });
});

describe('parseCmdline', () => {
  test('parseCmdline reads a command line written by dsda-doom', () => {
    assert.deepEqual(
      parseCmdline('-iwad "DOOM2.WAD" -file "Sunder 2512.wad" "extra.wad" -deh "fix.deh" -complevel 2 '),
      { iwad: 'DOOM2.WAD', files: ['Sunder 2512.wad', 'extra.wad'], deh: ['fix.deh'], complevel: 2 },
    );
  });

  test('parseCmdline keeps quoted paths with spaces whole', () => {
    const r = parseCmdline('-iwad "C:\\Doom WADs\\DOOM2.WAD" -file "Sunder 2512.wad" "My Map Pack v1.wad"');
    assert.equal(r.iwad, 'C:\\Doom WADs\\DOOM2.WAD');
    assert.deepEqual(r.files, ['Sunder 2512.wad', 'My Map Pack v1.wad']);
  });

  test('parseCmdline collects files from several -file flags in order', () => {
    assert.deepEqual(parseCmdline('-file a.wad -file "b c.wad" d.wad').files, ['a.wad', 'b c.wad', 'd.wad']);
  });

  test('parseCmdline collects several -deh patches', () => {
    assert.deepEqual(parseCmdline('-deh a.deh -deh "b c.deh"').deh, ['a.deh', 'b c.deh']);
  });

  test('parseCmdline reads -complevel as a number and null when absent', () => {
    assert.strictEqual(parseCmdline('-complevel 21').complevel, 21);
    assert.strictEqual(parseCmdline('-iwad DOOM2.WAD').complevel, null);
  });

  test('parseCmdline ignores other flags and their values', () => {
    assert.deepEqual(
      parseCmdline('-file a.wad -solo-net -emulate 1.9 -set spechit=1 -spechit 123 -skill 4 -coop_spawns'),
      { iwad: null, files: ['a.wad'], deh: [], complevel: null },
    );
  });

  test('parseCmdline returns empty results for an empty command line', () => {
    assert.deepEqual(parseCmdline(''), { iwad: null, files: [], deh: [], complevel: null });
  });

  test('parseCmdline reads the CMDLINE of a built demo', () => {
    const buf = buildDemo({
      tics: 1,
      footer: { cmdline: '-iwad "DOOM2.WAD" -file "Sunder 2512.wad" "b.wad" -deh "x y.deh" -complevel 2 ' },
    });
    assert.deepEqual(parseCmdline(parseDemo(buf).cmdline), {
      iwad: 'DOOM2.WAD', files: ['Sunder 2512.wad', 'b.wad'], deh: ['x y.deh'], complevel: 2,
    });
  });
});

describe('parseDemo identity from the footer', () => {
  const withCmdline = (cmdline, opts = {}) => buildDemo({ tics: 1, ...opts, footer: { cmdline } });
  const wadOf = (cmdline) => parseDemo(withCmdline(cmdline)).wad;

  test('parseDemo names the map by the footer IWAD', () => {
    const rows = [
      ['-iwad "doom.wad" -complevel 3', 1, 4, 'E1M4'],
      ['-iwad "doom.wad" -complevel 3', 2, 1, 'E2M1'],
      ['-iwad "doom.wad" -complevel 3', 4, 9, 'E4M9'],
      ['-iwad "DOOM.WAD"', 1, 1, 'E1M1'],
      ['-iwad "C:\\Doom WADs\\doom1.wad"', 1, 9, 'E1M9'],
      ['-iwad "doomu.wad"', 1, 2, 'E1M2'],
      ['-iwad "doom2.wad" -file "strg.wad"', 1, 4, 'MAP04'],
      ['-iwad "DOOM2.WAD"', 1, 32, 'MAP32'],
      ['-iwad "plutonia.wad"', 1, 1, 'MAP01'],
      ['-iwad "tnt.wad"', 1, 7, 'MAP07'],
      ['-iwad "freedoom2.wad"', 1, 5, 'MAP05'],
      ['-file "x.wad"', 1, 4, 'MAP04'],
      ['-file "x.wad"', 3, 2, 'E3M2'],
    ];
    const actual = rows.map(([cmdline, episode, map]) => parseDemo(withCmdline(cmdline, { episode, map })).map);
    assert.deepEqual(actual, rows.map((r) => r[3]));
  });

  test('parseDemo reads the WAD from the first -file PWAD in lower case without extension', () => {
    assert.equal(wadOf('-iwad "doom2.wad" -file "STRG.wad" -complevel 2'), 'strg');
  });

  test('parseDemo takes the first of several PWADs and drops the folder path', () => {
    const rows = [
      ['-iwad "doom2.wad" -file "sunlust.wad" "Evit2_demo.wad"', 'sunlust'],
      ['-iwad "doom2.wad" -file "btsx_e1a.wad" "btsx_e1b.wad" -deh "btsx_e1.deh"', 'btsx_e1a'],
      ['-iwad "doom2.wad" -file "C:\\wads\\Sunder 2512.WAD"', 'sunder 2512'],
      ['-iwad "doom2.wad" -file "wads/MSCP_v1a.wad"', 'mscp_v1a'],
    ];
    assert.deepEqual(rows.map(([c]) => wadOf(c)), rows.map((r) => r[1]));
  });

  test('parseDemo uses the IWAD as the WAD when there is no PWAD', () => {
    const rows = [
      ['-iwad "doom.wad" -complevel 3', 'doom'],
      ['-iwad "DOOM2.WAD" -deh "x.deh"', 'doom2'],
      ['-iwad "C:\\iwads\\Plutonia.wad"', 'plutonia'],
    ];
    assert.deepEqual(rows.map(([c]) => wadOf(c)), rows.map((r) => r[1]));
  });

  test('parseDemo reports no WAD without a footer command line', () => {
    assert.strictEqual(parseDemo(buildDemo({ tics: 3 })).wad, null, 'no footer');
    assert.strictEqual(parseDemo(buildDemo({ tics: 3, footer: { cmdline: null } })).wad, null, 'no CMDLINE lump');
    assert.strictEqual(parseDemo(buildDemo({ tics: 3, footer: { cmdline: '' } })).wad, null, 'empty CMDLINE');
    assert.strictEqual(parseDemo(Buffer.from([221, 0, 0, 0])).wad, null, 'unsupported version');
  });

  test('parseDemo returns every PWAD in footer order as written', () => {
    const r = parseDemo(withCmdline('-iwad "DOOM2.WAD" -file "sunlust.wad" "Evit2_demo.wad"'));
    assert.deepEqual(r.pwads, ['sunlust.wad', 'Evit2_demo.wad']);
    assert.equal(r.wad, 'sunlust');
  });

  test('parseDemo pwads is empty without a footer or -file', () => {
    assert.deepEqual(parseDemo(buildDemo({ tics: 3 })).pwads, [], 'no footer');
    assert.deepEqual(parseDemo(withCmdline('-iwad "DOOM2.WAD"')).pwads, [], 'no -file');
  });
});

describe('demoCategory', () => {
  test('demoCategory reads the category letters after the map number', () => {
    const rows = [
      ['strg04m-00189.lmp', 'm'],
      ['strg04os-0148.lmp', 'os'],
      ['strg04-0257.lmp', ''],
      ['E1M2-0150.lmp', ''],
      ['Valiant28m-00145.lmp', 'm'],
      ['strg04o-0124.6.lmp', 'o'],
      ['E1M1-0146-2.lmp', ''],
      ['E1M1-0034-goal.lmp', ''],
      ['lor16m.lmp', 'm'],
      ['Eviternity II14m-00002.lmp', 'm'],
      ['10X1006m-00002.lmp', 'm'],
      ['STRG04M-00189.LMP', 'm'],
      ['30uv-00256.lmp', 'm'], // D2ALL UV-Max movie (decision at approval)
    ];
    assert.deepEqual(rows.map(([n]) => demoLib.demoCategory(n)), rows.map((r) => r[1]));
  });

  test('demoCategory accepts every DSDA category code', () => {
    for (const code of ['', 'm', 'f', 'r', 't', 'p', 'n', 's', 'o', 'os', 'str']) {
      assert.equal(demoLib.demoCategory(`map01${code}-00001.lmp`), code, `code ${JSON.stringify(code)}`);
    }
  });

  // BL11: Collector is not a DSDA category code any more
  test('demoCategory rejects the legacy col code', () => {
    assert.strictEqual(demoLib.demoCategory('map01col-00001.lmp'), null);
    assert.strictEqual(demoLib.demoCategory('strg04col-00001.lmp'), null);
  });

  test('demoCategory accepts type modifiers after the category', () => {
    for (const s of ['x', 'mx', 'c', 'mc', 'tu', 'ntu', 'sn', 'cspwn', 'reality', 'ox']) {
      assert.equal(demoLib.demoCategory(`strg04${s}-00001.lmp`), s, `suffix ${s}`);
    }
  });

  test('demoCategory returns null for names without a map number or with unknown letters', () => {
    for (const n of ['kditd-01367.lmp', 'lor-00002.lmp', 'strg04q-00001.lmp', 'strg04mm-00001.lmp']) {
      assert.strictEqual(demoLib.demoCategory(n), null, n);
    }
  });

  test('demoCategory reads only the file name, never the folder', () => {
    const rows = [
      ['C:/demos/strg/strg04os/strg04m-00189.lmp', 'm'],
      ['C:\\demos\\strg04m\\strg04-0257.lmp', ''],
      ['C:/demos/strg04m/kditd-01367.lmp', null],
    ];
    assert.deepEqual(rows.map(([n]) => demoLib.demoCategory(n)), rows.map((r) => r[1]));
  });
});

const S189 = {
  map: 'MAP04', time: '6:10.17', timeTics: 12956, kills: '224/224', items: '43/114', secrets: '3/3',
};

describe('parseLevelstat', () => {
  test('parseLevelstat reads the strg04m-00189 sample', () => {
    assert.deepEqual(parseLevelstat(fixture('levelstat-189.txt')), S189);
  });

  test('parseLevelstat gives the same result for CRLF and LF text', () => {
    const t = fixture('levelstat-189.txt');
    assert.deepEqual(parseLevelstat(crlf(t)), S189);
    assert.deepEqual(parseLevelstat(lf(t)), S189);
  });

  test('parseLevelstat reads a line without a trailing newline', () => {
    assert.deepEqual(parseLevelstat('MAP04 - 6:10.17 (6:10)  K: 224/224  I: 43/114  S: 3/3 '), S189);
  });

  test('parseLevelstat returns the last level of a multi-level file (current behaviour; B-03 will keep every level)', () => {
    assert.deepEqual(parseLevelstat(fixture('levelstat-multi.txt')), {
      map: 'MAP03', time: '1:05.71', timeTics: 2300, kills: '7/9', items: '0/2', secrets: '1/1',
    });
  });

  test('parseLevelstat reads padded columns from a multi-level file', () => {
    const first = lf(fixture('levelstat-multi.txt')).split('\n')[0];
    assert.deepEqual(parseLevelstat(first), {
      map: 'MAP01', time: '0:41.20', timeTics: 1442, kills: '45/45', items: '12/12', secrets: '2/2',
    });
  });

  test('parseLevelstat ignores trailing blank lines', () => {
    assert.deepEqual(parseLevelstat(crlf(fixture('levelstat-189.txt')) + '\r\n\r\n'), S189);
  });

  test('parseLevelstat reads level times of an hour or more', () => {
    const hour = parseLevelstat('MAP01 - 60:00.00 (60:00)  K: 1/1  I: 0/0  S: 0/0 \r\n');
    assert.equal(hour.time, '60:00.00');
    assert.equal(hour.timeTics, 126000);
    const long = parseLevelstat('MAP01 - 125:03.40 (125:03)  K: 1/1  I: 0/0  S: 0/0 \r\n');
    assert.equal(long.time, '125:03.40');
    assert.equal(long.timeTics, 262619);
  });

  test('parseLevelstat takes the totals from a coop line, not the per-player breakdown', () => {
    assert.deepEqual(
      parseLevelstat('MAP04 - 6:10.17 (6:10)  K: 224/224 (100+124)  I: 43/114 (20+23)  S: 3/3  (1+2)\r\n'),
      S189,
    );
  });

  test('parseLevelstat keeps the secret-exit suffix in the map name', () => {
    const r = parseLevelstat('MAP15s - 1:00.00 (1:00)  K: 1/1  I: 0/0  S: 0/0 \r\n');
    assert.equal(r.map, 'MAP15s');
    assert.equal(r.timeTics, 2100);
  });

  test('parseLevelstat reads a kill count above the total', () => {
    const r = parseLevelstat('MAP01 - 1:00.00 (1:00)  K: 230/224  I: 0/0  S: 0/0 \r\n');
    assert.equal(r.kills, '230/224');
  });

  test('parseLevelstat reads a negative kill count (resurrections discounted below zero)', () => {
    assert.deepEqual(parseLevelstat('MAP01 - 1:00.00 (1:00)  K: -1/224  I: 0/0  S: 0/0 \r\n'), {
      map: 'MAP01', time: '1:00.00', timeTics: 2100, kills: '-1/224', items: '0/0', secrets: '0/0',
    });
  });

  test('parseLevelstat returns null for an empty file, blank lines or an unrecognised line', () => {
    assert.equal(parseLevelstat(''), null);
    assert.equal(parseLevelstat('\r\n\r\n'), null);
    assert.equal(parseLevelstat('hello\r\n'), null);
  });

  test('parseLevelstat ignores a leading BOM', () => {
    assert.deepEqual(parseLevelstat(BOM + fixture('levelstat-189.txt')), S189);
  });
});

const A189 = {
  skill: 4, nomonsters: 0, respawn: 0, fast: 0, pacifist: 0, stroller: 0, reality: 0,
  almost_reality: 0, reborn: 0, '100k': 1, '100s': 1, missed_monsters: 0, missed_secrets: 0,
  weapon_collector: 0, tyson_weapons: 0, turbo: 0, solo_net: 0, coop_spawns: 0,
  category: 'UV Max', signature: 1,
};

describe('parseAnalysis', () => {
  test('parseAnalysis reads the strg04m-00189 sample', () => {
    assert.deepEqual(parseAnalysis(fixture('analysis-189.txt')), A189);
  });

  test('parseAnalysis gives the same result for CRLF and LF text', () => {
    const t = fixture('analysis-189.txt');
    const a = parseAnalysis(crlf(t));
    const b = parseAnalysis(lf(t));
    assert.deepEqual(a, b);
    assert.equal(a.category, 'UV Max');
  });

  test('parseAnalysis keeps spaces inside a value', () => {
    assert.equal(parseAnalysis('category NM 100S\n').category, 'NM 100S');
    assert.equal(parseAnalysis('category NoMo 100S\r\n').category, 'NoMo 100S');
    assert.equal(parseAnalysis('category UV Tyson').category, 'UV Tyson');
  });

  test('parseAnalysis trims trailing whitespace from a value', () => {
    assert.deepEqual(parseAnalysis('category UV Max   \r\n'), { category: 'UV Max' });
  });

  test('parseAnalysis converts integers, including negative ones, and leaves other values as text', () => {
    assert.deepEqual(parseAnalysis('skill 4\nmissed_monsters -1\nratio 1.5\n'), {
      skill: 4, missed_monsters: -1, ratio: '1.5',
    });
  });

  test('parseAnalysis ignores blank lines and keys without a value', () => {
    assert.deepEqual(parseAnalysis(''), {});
    assert.deepEqual(parseAnalysis('\r\ncategory\r\n\r\nskill 4\r\n'), { skill: 4 });
  });

  test('parseAnalysis ignores a leading BOM', () => {
    assert.deepEqual(parseAnalysis(BOM + fixture('analysis-189.txt')), A189);
  });
});

describe('toCsv', () => {
  test("toCsv writes a header from the first row's keys and one line per row", () => {
    assert.equal(toCsv([{ a: 1, b: 'x' }, { a: 2, b: 'y' }]), 'a,b\n1,x\n2,y\n');
  });

  test('toCsv writes only the given columns, in the given order', () => {
    assert.equal(toCsv([{ a: 1, b: 2, c: 3 }], ['c', 'a']), 'c,a\n3,1\n');
  });

  test('toCsv quotes fields containing commas, quotes, LF or CR and doubles inner quotes', () => {
    assert.equal(
      toCsv([{ a: 'x,y', b: 'say "hi"', c: 'l1\nl2', d: 'l1\r\nl2', e: 'plain' }]),
      'a,b,c,d,e\n"x,y","say ""hi""","l1\nl2","l1\r\nl2",plain\n',
    );
  });

  test('toCsv writes null and undefined as empty, a Date as ISO text, 0 and false as text', () => {
    assert.equal(
      toCsv([{ d: new Date(Date.UTC(2026, 10, 26, 1, 2, 3)), n: null, u: undefined, z: 0, f: false }]),
      'd,n,u,z,f\n2026-11-26T01:02:03.000Z,,,0,false\n',
    );
  });

  test('toCsv with no rows writes just the header line', () => {
    assert.equal(toCsv([]), '\n');
    assert.equal(toCsv([], ['a', 'b']), 'a,b\n');
  });

  test('toCsv quotes column names that contain commas or quotes', () => {
    const out = toCsv([{ 'a,b': 1, 'say "x"': 2, c: 3 }]);
    assert.equal(out.split('\n')[0], '"a,b","say ""x""",c');
    assert.deepEqual(parseCsv(out), [{ 'a,b': '1', 'say "x"': '2', c: '3' }]);
  });

  test('toCsv writes an invalid Date as an empty field instead of throwing', () => {
    assert.equal(toCsv([{ d: new Date('x') }]), 'd\n\n');
  });
});

describe('parseCsv', () => {
  test('parseCsv round-trips commas, quotes, newlines, spaces and empty fields written by toCsv', () => {
    const rows = [
      { a: 'x,y', b: 'say "hi"', c: 'l1\nl2', d: 'l1\r\nl2', e: ' pad ', f: '' },
      { a: '1', b: '2', c: '3', d: '4', e: '5', f: '6' },
    ];
    assert.deepEqual(parseCsv(toCsv(rows)), rows);
  });

  test('parseCsv round-trips a footer command line with quoted paths', () => {
    const rows = [{
      file: 'strg04m-00189.lmp',
      cmdline: '-iwad "DOOM2.WAD" -file "STRG.wad" "My Wads/x y.wad" -complevel 2',
    }];
    assert.deepEqual(parseCsv(toCsv(rows)), rows);
  });

  test('parseCsv reads CRLF input the same as LF input', () => {
    const t = 'a,b\r\n1,2\r\n3,4\r\n';
    const expected = [{ a: '1', b: '2' }, { a: '3', b: '4' }];
    assert.deepEqual(parseCsv(t), expected);
    assert.deepEqual(parseCsv(lf(t)), expected);
  });

  test('parseCsv keeps a CRLF inside a quoted field of a CRLF file', () => {
    assert.deepEqual(parseCsv('a,b\r\n"x\r\ny",2\r\n'), [{ a: 'x\r\ny', b: '2' }]);
  });

  test('parseCsv reads an empty trailing field, fills missing fields and drops extra ones', () => {
    assert.deepEqual(parseCsv('a,b\n1,\n2\n3,4,5\n'), [
      { a: '1', b: '' }, { a: '2', b: '' }, { a: '3', b: '4' },
    ]);
  });

  test('parseCsv reads a last line without a newline and lone-CR line endings', () => {
    assert.deepEqual(parseCsv('a,b\n1,2'), [{ a: '1', b: '2' }]);
    assert.deepEqual(parseCsv('a,b\r1,2\r'), [{ a: '1', b: '2' }]);
  });

  test('parseCsv skips blank lines and returns no rows for empty or header-only text', () => {
    assert.deepEqual(parseCsv('a,b\n1,2\n\n3,4\n'), [{ a: '1', b: '2' }, { a: '3', b: '4' }]);
    assert.deepEqual(parseCsv(''), []);
    assert.deepEqual(parseCsv('a,b\r\n'), []);
  });

  test('parseCsv returns every value as text', () => {
    assert.deepEqual(parseCsv(toCsv([{ n: 12956, f: false }])), [{ n: '12956', f: 'false' }]);
  });

  test('parseCsv ignores a UTF-8 byte order mark before the header', () => {
    assert.deepEqual(parseCsv(BOM + 'a,b\r\n1,2\r\n'), [{ a: '1', b: '2' }]);
  });

  test('parseCsv keeps a single-column row whose value is empty', () => {
    assert.deepEqual(parseCsv('a\n""\nx\n'), [{ a: '' }, { a: 'x' }]);
  });
});

// From the B-01 code review: Doom 1 style IWADs other than doom/doom1/doomu name maps ExMy too, and an
// unknown IWAD falls back to the header guess instead of always MAPxx.
describe('regression: map names for other Doom 1 style IWADs', () => {
  const withIwad = (iwad, episode, map) => parseDemo(buildDemo({
    version: 109, episode, map, tics: 1, footer: { port: 'dsda-doom', cmdline: `-iwad "${iwad}"`, features: '' },
  })).map;
  test('freedoom1 and chex name maps ExMy', () => {
    assert.equal(withIwad('freedoom1.wad', 2, 3), 'E2M3');
    assert.equal(withIwad('freedoom1.wad', 1, 1), 'E1M1');
    assert.equal(withIwad('chex.wad', 1, 2), 'E1M2');
  });
  test('Doom 2 style IWADs still name maps MAPxx', () => {
    for (const iwad of ['DOOM2.WAD', 'plutonia.wad', 'tnt.wad', 'freedoom2.wad']) assert.equal(withIwad(iwad, 1, 4), 'MAP04', iwad);
  });
  test('an unknown IWAD falls back to the header guess', () => {
    assert.equal(withIwad('mystery.wad', 2, 3), 'E2M3');
    assert.equal(withIwad('mystery.wad', 1, 7), 'MAP07');
  });
});

// From the B-02 code review: the engine (exdemo.c, M_CheckParmEx) takes the first -complevel and only the token
// right after it.
test('regression: parseCmdline reads -complevel like the engine (first one, next token only)', () => {
  assert.strictEqual(parseCmdline('-iwad DOOM2.WAD -complevel 2 junk').complevel, 2);
  assert.strictEqual(parseCmdline('-complevel 2 -file a.wad -complevel 9').complevel, 2);
  assert.deepEqual(parseCmdline('-complevel 2 x.wad').files, [], 'a token after the value is not a file');
});
