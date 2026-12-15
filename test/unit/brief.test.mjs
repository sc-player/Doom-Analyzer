// BL9 (user, 2026-12-06): the map briefing is context for Claude, not a page for the user. `query <map> map brief` and `stats brief [--cat c]` (BL22 AC7: the flat brief split in two)
// condense what the other steps already produce: the map (WAD, game data, regions, groups, what needs which key,
// milestones), one line per category, and with --cat that category's detail; and it names the notes files to read next
// (the map's notes.md, the category's notes.md) and where the detail lives. Nothing new is computed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { briefMapText, briefStatsText } from '../../scripts/lib/brief.mjs';

const MAP = {
  map: 'strg/strg04', mapName: 'MAP04', wad: 'strg', complevels: ['2'], gameData: 'strg', weaponNames: { 3: 'dual-wield', 4: 'grenade launcher' },
  regions: 53, groups: [{ name: 'lower base', regions: ['start room', 'central hall'] }, { name: 'upper base', regions: ['final arena'] }],
  keys: [{ key: 'red', region: 'red key pool', needed: ['soulsphere room', 'final arena'] }, { key: 'blue', region: 'north gorge', needed: [] }],
  milestones: { 'tag:7': 'hell knight switch', exit: 'exit' },
  categories: [{ code: 'm', name: 'UV Max', finished: 24, attempts: 927, pb: '6:02.94', pbRun: 'strg04m-01114' },
    { code: 'o', name: 'NoMo', finished: 3, attempts: 0, pb: '1:37.20', pbRun: 'strg04o-00049' }],
  notes: { map: 'data/runs/strg/strg04/notes.md', mapExists: true },
};
const CAT = {
  code: 'm', name: 'UV Max', finished: 24, attempts: 927, pb: '6:02.94', pbRun: 'strg04m-01114',
  routes: [{ id: 'record', finished: 3, attempts: 242, best: '6:02.94' }, { id: 'old', finished: 21, attempts: 722, best: '6:10.14' }],
  pbGroups: [{ group: 'lower base', enter: '0:00.00', leave: '2:08.71', time: '128.71' }],
  fights: [{ name: 'hell knight switch cave', entered: 421, through: 276, died: 144, best: '14.9', median: '22.1' }],
  funnel: [{ route: 'record', steps: [['start', 245], ['hell knight switch', 55], ['exit', 3]] }],
  notes: { path: 'data/runs/strg/strg04/strg04m/notes.md', exists: false },
};

test('briefMapText: WAD and game data, regions and groups, what needs which key, milestones, the map notes; none of the statistics', () => {
  const t = briefMapText(MAP);
  assert.match(t, /^# strg\/strg04 \(MAP04, strg, complevel 2\)/m);
  assert.match(t, /game data: data\/game\/strg \(weapons: 3 dual-wield, 4 grenade launcher\)/);
  assert.match(t, /^- lower base \(2\): start room, central hall$/m);
  assert.match(t, /^- red key \(red key pool\): needed for soulsphere room, final arena$/m);
  assert.match(t, /^- blue key \(north gorge\): needed for nothing$/m);
  assert.match(t, /tag:7 hell knight switch/);
  assert.match(t, /read next: data\/runs\/strg\/strg04\/notes\.md/);
  assert.match(t, /brief --cat <code>/);
  assert.doesNotMatch(t, /not processed/);
  assert.doesNotMatch(t, /## Categories/);
  assert.doesNotMatch(t, /UV Max: PB|NoMo: PB/);
  const w = briefMapText({ ...MAP, unprocessed: { folder: 'strg/strg04', count: 65 } });
  assert.match(w.split('\n')[1], /^warning: 65 demos in strg\/strg04 are not processed yet: run node scripts\/category\.mjs update strg\/strg04 first \(workflow step 10\)$/);
});

test('briefMapText works from a map without a categories field', () => {
  const { categories, ...bare } = MAP;
  assert.match(briefMapText(bare), /^# strg\/strg04 \(MAP04/m);
});

test('briefMapText: the title line carries the owner', () => {
  const t = briefMapText({ ...MAP, owner: 'alpha' });
  assert.equal(t.split('\n')[1], '(runs of player alpha)');
  assert.doesNotMatch(briefMapText(MAP), /runs of player/);
});

test('briefStatsText: a line per category (PB, finished, attempts) and nothing of the map part', () => {
  const t = briefStatsText(MAP.categories, null);
  assert.match(t, /^## Categories$/m);
  assert.match(t, /^- m UV Max: PB 6:02\.94 \(strg04m-01114\), 24 finished, 927 attempts$/m);
  assert.match(t, /^- o NoMo: PB 1:37\.20 \(strg04o-00049\), 3 finished, 0 attempts$/m);
  assert.doesNotMatch(t, /^## UV Max/m);
  assert.doesNotMatch(t, /^# strg\/strg04|## Regions|## Keys|## Milestones|game data:/m);
});

test('briefStatsText with a category: its routes, the PB per group, fights by deaths, the funnel per route, and its notes file', () => {
  const t = briefStatsText(MAP.categories, CAT);
  assert.match(t, /^## Categories$/m);
  assert.match(t, /^## UV Max \(m\)/m);
  assert.match(t, /^- record: 3 finished, 242 attempts, best 6:02\.94$/m);
  assert.match(t, /^- lower base 0:00\.00-2:08\.71 \(128\.71\)$/m);
  assert.match(t, /^- hell knight switch cave: 421 entered, 144 died \(34%\), 276 through, best 14\.9, median 22\.1$/m);
  assert.match(t, /^- record: start 245 > hell knight switch 55 \(22%\) > exit 3 \(1%\)$/m);
  assert.match(t, /no notes yet: data\/runs\/strg\/strg04\/strg04m\/notes\.md \(write it at the end of the analysis\)/);
  assert.doesNotMatch(briefMapText(MAP), /^## UV Max/m);
});

test('briefStatsText with no categories still prints the heading', () => {
  assert.match(briefStatsText([], null), /^## Categories$/m);
});

// BL19 AC17: a player's unprocessed demos are named under the owner, with the map folder (the command names no player folder)
test('briefMapText names the owner of a player\'s unprocessed demos', () => {
  const t = briefMapText({ ...MAP, unprocessedOthers: [{ owner: 'alpha', count: 1 }] });
  const w = t.split('\n').filter(l => /not processed/.test(l));
  assert.equal(w.length, 1, `expected one warning line, got: ${JSON.stringify(w)}`);
  assert.match(w[0], /^warning: 1 demos? of player alpha are not processed yet: run node scripts\/category\.mjs update strg\/strg04 first \(workflow step 10\)$/);
});

// BL28 AC3: the unnamed units, one line under the category
test('briefStatsText prints one line for the unnamed units under the category, nothing for none or an absent field', () => {
  const rows = [{ unit: 'a+b', parts: ['a', 'b'], regions: [], routes: ['r1'] }, { unit: 'tag:9', parts: ['tag 9'], regions: [], routes: ['r1', 'r2'] }];
  const t = briefStatsText(MAP.categories, { ...CAT, unnamedUnits: rows });
  const lines = t.split('\n').filter(l => /without a name/.test(l));
  assert.equal(lines.length, 1, t);
  assert.match(t, /^- 2 units without a name: a\+b, tag:9/m);
  assert.doesNotMatch(briefStatsText(MAP.categories, CAT), /without a name/);
  assert.doesNotMatch(briefStatsText(MAP.categories, { ...CAT, unnamedUnits: [] }), /without a name/);
});
