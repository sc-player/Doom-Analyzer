import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { formatTics, parseTime, demoNumber, TICRATE } from '../../scripts/lib/demo.mjs';
import { parseHeader, parseDemo, parseFooter, parseCmdline } from '../../scripts/lib/demo.mjs';
import {
  buildDemo, buildFooter, DEFAULT_PORT, DEFAULT_CMDLINE, DEFAULT_FEATURES,
} from '../helpers/build-demo.mjs';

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
