// Test helper: builds synthetic Doom .lmp demos and dsda-doom footers in memory.
// Layouts follow dsda-doom: g_game.c G_ReadDemoHeaderEx (header) and
// dsda/exdemo.c dsda_WriteExDemoFooter + wadtbl.c AddPWADTableLump (footer PWAD).
// No dependencies, no file I/O.

export const DEFAULT_PORT = 'dsda-doom v0.29.4';
export const DEFAULT_CMDLINE = '-iwad "DOOM2.WAD" -file "Sunder 2512.wad" ';
export const DEFAULT_FEATURES = 'Vanilla\n0x0000000000000000-0123456789abcdef0123456789abcdef';

const BOOM_SIG = [0x1d, 0x42, 0x6f, 0x6f, 0x6d, 0xe6]; // "\x1DBoom\xE6"
const MBF_SIG = [0x1d, 0x4d, 0x42, 0x46, 0xe6, 0x00]; // "\x1DMBF\xE6\0"

const toBuf = (data) => (Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'latin1'));

function playerFlags(players) {
  if (Array.isArray(players)) {
    const flags = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) flags[i] = players[i] ? 1 : 0;
    return flags;
  }
  return [0, 1, 2, 3].map((i) => (i < players ? 1 : 0));
}

function buildHeader(o) {
  const flags = playerFlags(o.players);
  const v = o.version;
  if (v >= 200 && v <= 203) {
    const h = Buffer.alloc(109);
    h[0] = v;
    Buffer.from(v === 203 ? MBF_SIG : BOOM_SIG).copy(h, 1);
    h[7] = o.compat;
    h[8] = o.skill;
    h[9] = o.episode;
    h[10] = o.map;
    h[11] = o.deathmatch;
    h[12] = o.consoleplayer;
    const opts = toBuf(o.options);
    if (opts.length !== 64) throw new Error(`options must be exactly 64 bytes, got ${opts.length}`);
    opts.copy(h, 13);
    Buffer.from(flags).copy(h, 77);
    return h;
  }
  return Buffer.from([
    v, o.skill, o.episode, o.map, o.deathmatch, o.respawn, o.fast, o.nomonsters,
    o.consoleplayer, ...flags,
  ]);
}

// Returns a Buffer: header + tics + (0x80 marker) + (footer).
export function buildDemo({
  version = 109,
  skill = 3, episode = 1, map = 1, deathmatch = 0, consoleplayer = 0,
  respawn = 0, fast = 0, nomonsters = 0,
  compat = 0,
  options = Buffer.alloc(64),
  players = 1,
  tics = 0,
  cmd,
  marker = true,
  footer,
} = {}) {
  const header = buildHeader({
    version, skill, episode, map, deathmatch, consoleplayer, respawn, fast, nomonsters,
    compat, options, players,
  });
  const ticSize = version === 111 ? 5 : 4;
  const inGame = playerFlags(players).filter(Boolean).length;
  const body = Buffer.alloc(tics * inGame * ticSize);
  let off = 0;
  for (let t = 0; t < tics; t++) {
    for (let p = 0; p < inGame; p++) {
      const bytes = typeof cmd === 'function' ? cmd(t, p) : cmd ?? [];
      for (let i = 0; i < ticSize; i++) body[off + i] = bytes[i] ?? 0;
      off += ticSize;
    }
  }
  const parts = [header, body];
  if (marker) parts.push(Buffer.from([0x80]));
  if (footer !== undefined) parts.push(Buffer.isBuffer(footer) ? footer : buildFooter(footer));
  return Buffer.concat(parts);
}

// dsda-doom footer PWAD (layout as in exdemo.c). filepos is counted from the footer start.
export function buildFooter({
  port = DEFAULT_PORT, cmdline = DEFAULT_CMDLINE, features = DEFAULT_FEATURES,
  lumps,
  numlumps,
  dirOffset,
} = {}) {
  const NL = Buffer.from('\n', 'latin1');
  const data = []; // chunks after the 12-byte header
  const entries = []; // { name, pos, size }
  let off = 12;
  const push = (chunk) => { data.push(chunk); off += chunk.length; };

  if (lumps) {
    for (const l of lumps) {
      const b = toBuf(l.data);
      entries.push({ name: l.name, pos: l.pos ?? off, size: l.size ?? b.length });
      push(b);
    }
  } else {
    push(NL);
    push(NL);
    const add = (name, buf) => {
      entries.push({ name, pos: off, size: buf.length });
      push(buf);
      push(NL);
    };
    if (features !== null) add('FEATURES', Buffer.concat([toBuf(features), Buffer.alloc(8)]));
    if (port !== null) add('PORTNAME', toBuf(port));
    if (cmdline !== null) add('CMDLINE', toBuf(cmdline));
  }

  const dirPos = off;
  const dir = Buffer.alloc(16 * entries.length);
  entries.forEach((e, i) => {
    dir.writeInt32LE(e.pos, 16 * i);
    dir.writeInt32LE(e.size, 16 * i + 4);
    Buffer.from(e.name.slice(0, 8), 'latin1').copy(dir, 16 * i + 8);
  });

  const head = Buffer.alloc(12);
  head.write('PWAD', 0, 'latin1');
  head.writeInt32LE(numlumps ?? entries.length, 4);
  head.writeInt32LE(dirOffset ?? dirPos, 8);
  return Buffer.concat([head, ...data, dir]);
}
