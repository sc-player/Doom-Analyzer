// Doom .lmp demo parsing (pure functions on buffers/strings — no I/O).

export const TICRATE = 35;
export const DEMOMARKER = 0x80;
export const SKILL_NAMES = ['ITYTD', 'HNTR', 'HMP', 'UV', 'NM'];

export function formatTics(tics) {
  const s = tics / TICRATE;
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(2).padStart(5, '0')}`;
}

// "6:10.17" → 12956 (rounded to the nearest tic)
export function parseTime(text) {
  const m = /^(\d+):(\d+(?:\.\d+)?)$/.exec(text.trim());
  if (!m) return null;
  return Math.round((Number(m[1]) * 60 + Number(m[2])) * TICRATE);
}

// <demo name>-<number>.lmp → number, e.g. "strg04m-00189.lmp" → 189
export function demoNumber(fileName) {
  const m = /-(\d+)\.lmp$/i.exec(fileName);
  return m ? Number(m[1]) : null;
}

const CATEGORY_RE = /^(|m|f|r|t|p|n|s|o|os|str|col)(x|c|reality|cspwn|sn|tu)*$/;

// DSDA category code from the letters after the map number; '' = UV-Speed, null = unknown.
// "strg04m-00189.lmp" → "m", "strg04-0257.lmp" → "", "kditd-01367.lmp" → null.
// Only the file name is read. "30uv" (D2ALL UV-Max movie) → "m".
export function demoCategory(fileName) {
  const stem = fileName.split(/[\\/]/).pop().replace(/\.lmp$/i, '').split('-')[0];
  if (/^30uv$/i.test(stem)) return 'm';
  const m = /\d([a-z]*)$/i.exec(stem);
  if (!m) return null;
  const s = m[1].toLowerCase();
  return CATEGORY_RE.test(s) ? s : null;
}

// Drop one leading UTF-8 byte order mark (U+FEFF), e.g. from files saved by Windows editors
const stripBom = text => text.replace(/^\uFEFF/, '');

// "C:\wads\Sunder 2512.WAD" → "sunder 2512" (folder and last extension dropped, lower case)
export const wadBase = p => String(p).split(/[\\/]/).pop().replace(/\.[^.]*$/, '').toLowerCase();
const DOOM1_IWADS = new Set(['doom', 'doom1', 'doomu', 'freedoom1', 'chex', 'chex3', 'hacx1']);
const DOOM2_IWADS = new Set(['doom2', 'doom2f', 'plutonia', 'tnt', 'freedoom2', 'freedm', 'hacx']);

// Known Doom 1 style IWADs name maps ExMy, known Doom 2 style IWADs MAPxx; with no or an unknown IWAD,
// guess from the header (episode > 1 or map 0 → ExMy).
function mapName(episode, map, iwad = null) {
  const b = iwad ? wadBase(iwad) : null;
  const exmy = DOOM1_IWADS.has(b) || (!DOOM2_IWADS.has(b) && (episode > 1 || map < 1));
  return exmy ? `E${episode}M${map}` : `MAP${String(map).padStart(2, '0')}`;
}

// Header layout per demo version. Returns null for unsupported versions.
export function parseHeader(buf) {
  const v = buf[0];
  if (v >= 104 && v <= 111) {
    // vanilla 1.4-1.9 (111 = longtics): ver skill ep map dm respawn fast nomo consoleplayer players[4]
    return {
      format: v === 111 ? 'longtics' : 'vanilla', version: v, ticSize: v === 111 ? 5 : 4,
      skill: buf[1], episode: buf[2], map: buf[3], deathmatch: buf[4],
      respawn: buf[5], fast: buf[6], nomonsters: buf[7], consoleplayer: buf[8],
      players: [...buf.subarray(9, 13)], headerSize: 13,
    };
  }
  if (v >= 200 && v <= 203) {
    // boom/mbf: ver sig[6] compat skill ep map dm consoleplayer options[64] players[32]
    return {
      format: 'boom/mbf', version: v, ticSize: 4,
      skill: buf[8], episode: buf[9], map: buf[10], deathmatch: buf[11], consoleplayer: buf[12],
      players: [...buf.subarray(77, 81)], headerSize: 13 + 64 + 32,
    };
  }
  return null;
}

// dsda-doom appends a small PWAD after the end marker with PORTNAME / CMDLINE / FEATURES lumps.
// Corrupt offsets are tolerated: entries or lumps outside [start, buf.length) are ignored.
export function parseFooter(buf, start) {
  const info = { port: '', cmdline: '', features: '' };
  if (!(start >= 0) || start + 12 > buf.length || buf.toString('latin1', start, start + 4) !== 'PWAD') return info;
  const num = buf.readInt32LE(start + 4);
  const dir = buf.readInt32LE(start + 8);
  if (dir < 0) return info;
  for (let i = 0; i < num; i++) {
    const e = start + dir + 16 * i;
    if (e + 16 > buf.length) break;
    const pos = buf.readInt32LE(e), size = buf.readInt32LE(e + 4);
    if (pos < 0 || size < 0 || start + pos + size > buf.length) continue;
    const name = buf.toString('latin1', e + 8, e + 16).replace(/\0.*$/s, '');
    const text = buf.toString('latin1', start + pos, start + pos + size).replace(/^[\0\s]+|[\0\s]+$/g, '');
    if (name === 'PORTNAME') info.port = text;
    else if (name === 'CMDLINE') info.cmdline = text;
    else if (name === 'FEATURES') info.features = text.split('\n')[0];
  }
  return info;
}

// Bytes per game tic: one tic command per active player (at least one).
const ticStride = h => h.ticSize * Math.max(1, h.players.filter(Boolean).length);

// Offset of the end marker that follows the tic commands, or -1 if there is none (truncated demo).
// h is the parseHeader(buf) result. The dsda-doom footer, if any, starts right after the marker.
export function findEndMarker(buf, h) {
  const stride = ticStride(h);
  let p = h.headerSize;
  while (p < buf.length && buf[p] !== DEMOMARKER) p += stride;
  return p < buf.length ? p : -1;
}

// complevel_t values a Boom/MBF header implies (g_game.c G_ReadDemoHeader; doomtype.h complevel_t):
// v200/201 → boom_201 (8), v202 → boom_202 (9), either with the compat byte set → boom_compatibility (7);
// v203 with the MBF signature → mbf (11), with the LxDoom one → lxdoom_1 (10). Vanilla demos: null.
function headerComplevel(buf) {
  const v = buf[0];
  if (v === 200 || v === 201) return buf[7] ? 7 : 8;
  if (v === 202) return buf[7] ? 7 : 9;
  if (v === 203) return buf[2] === 0x4d /* 'M' */ ? 11 : buf[2] === 0x42 /* 'B' */ ? 10 : null;
  return null;
}

// The level the engine infers for a vanilla demo without -complevel (g_game.c G_GetOriginalDoomCompatLevel):
// v110 → tasdoom (6), v<107 → doom_1666 (1), retail IWAD → ultdoom (3), TNT/Plutonia → finaldoom (4), else
// doom2_19 (2). The IWAD is known only by name: doom.wad is taken to be Ultimate Doom (registered Doom shares the
// name and plays at 2). No IWAD → null.
const RETAIL_IWADS = new Set(['doom', 'doomu', 'freedoom1']);
const FINAL_IWADS = new Set(['tnt', 'plutonia']);
function vanillaComplevel(version, iwad) {
  if (!iwad) return null;
  if (version === 110) return 6;
  if (version < 107) return 1;
  const b = wadBase(iwad);
  return RETAIL_IWADS.has(b) ? 3 : FINAL_IWADS.has(b) ? 4 : 2;
}

// Full static parse: header, tic count (up to the end marker), footer.
export function parseDemo(buf) {
  const r = {
    format: '', version: buf[0], skill: '', map: '', players: 0, tics: null, time: '',
    port: '', cmdline: '', features: '', wad: null, pwads: [], complevel: null, error: '',
  };
  const h = parseHeader(buf);
  if (!h) return { ...r, error: `unsupported demo version ${buf[0]}` };
  r.complevel = headerComplevel(buf);
  r.format = h.format;
  r.skill = SKILL_NAMES[h.skill] ?? String(h.skill);
  r.map = mapName(h.episode, h.map);
  r.players = h.players.filter(Boolean).length;
  if (h.nomonsters !== undefined) r.nomonsters = !!h.nomonsters;

  const end = findEndMarker(buf, h);
  if (end < 0) r.error = 'no end marker (truncated?)';
  const ticBytes = (end < 0 ? buf.length : end) - h.headerSize;
  r.tics = Math.max(0, Math.floor(ticBytes / ticStride(h)));
  r.time = formatTics(r.tics);
  if (end >= 0) Object.assign(r, parseFooter(buf, end + 1));
  if (r.cmdline) {
    // Identity from the footer: WAD = first -file PWAD, else the IWAD; Doom 1 IWADs name maps ExMy
    const { iwad, files, complevel } = parseCmdline(r.cmdline);
    r.pwads = files;
    // recorded complevel: a Boom/MBF header's level wins (as on playback), else the footer -complevel, else (vanilla)
    // the level the engine infers from the version and IWAD; an unreadable -complevel value stays null
    if (r.complevel === null) {
      if (complevel === null) r.complevel = h.format === 'boom/mbf' ? null : vanillaComplevel(h.version, iwad);
      else if (Number.isInteger(complevel) && complevel >= 0) r.complevel = complevel;
    }
    const src = files[0] ?? iwad;
    if (src) r.wad = wadBase(src);
    if (iwad) r.map = mapName(h.episode, h.map, iwad);
  }
  return r;
}

// Footer CMDLINE → { iwad, files[], deh[], complevel }
export function parseCmdline(cmdline) {
  const tokens = [...cmdline.matchAll(/"([^"]*)"|(\S+)/g)].map(m => m[1] ?? m[2]);
  const res = { iwad: null, files: [], deh: [], complevel: null };
  let mode = '';
  for (const t of tokens) {
    if (t.startsWith('-')) { mode = t; continue; }
    if (mode === '-iwad') res.iwad = t;
    else if (mode === '-file') res.files.push(t);
    else if (mode === '-deh') res.deh.push(t);
    else if (mode === '-complevel') {
      // like the engine (M_CheckParmEx): the first -complevel, and only the token right after it
      if (res.complevel === null) res.complevel = Number(t);
      mode = '';
    }
  }
  return res;
}

// levelstat.txt line → { map, timeTics, time, kills, items, secrets } (last level listed)
export function parseLevelstat(text) {
  text = stripBom(text);
  const line = text.split(/\r?\n/).filter(l => l.trim()).at(-1);
  if (!line) return null;
  const m = /^(\S+) - +(\d+:\d+\.\d+) .*K: *(-?\d+\/\d+).*I: *(\d+\/\d+).*S: *(\d+\/\d+)/.exec(line);
  if (!m) return null;
  return { map: m[1], time: m[2], timeTics: parseTime(m[2]), kills: m[3], items: m[4], secrets: m[5] };
}

// analysis.txt → { key: value } (numbers converted)
export function parseAnalysis(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^(\S+) (.*)$/.exec(line.trim());
    if (m) out[m[1]] = /^-?\d+$/.test(m[2]) ? Number(m[2]) : m[2];
  }
  return out;
}

// Minimal CSV writer/reader for our own files (quotes fields containing , " or newlines).
export function toCsv(rows, columns = Object.keys(rows[0] || {})) {
  const esc = v => {
    const s = v == null ? '' : v instanceof Date ? (isNaN(v) ? '' : v.toISOString()) : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns.map(esc).join(','), ...rows.map(r => columns.map(c => esc(r[c])).join(','))].join('\n') + '\n';
}

export function parseCsv(text) {
  text = stripBom(text);
  const rows = [];
  let row = [], field = '', q = false, sawQuote = false;
  const endRow = () => {
    row.push(field); if (sawQuote) row.quoted = true; rows.push(row);
    row = []; field = ''; sawQuote = false;
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') q = false;
      else field += ch;
    } else if (ch === '"') { q = true; sawQuote = true; }
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      endRow();
    } else field += ch;
  }
  if (field || row.length || sawQuote) endRow();
  const [header, ...body] = rows;
  // a row with a quoted field is data even if it is a single empty value (blank lines are skipped)
  return body.filter(r => r.length > 1 || r[0] || r.quoted).map(r => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
}
