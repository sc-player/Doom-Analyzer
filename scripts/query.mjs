// Run queries (BL6): answer questions about a map's finished runs from their stored traces.
//   node scripts/query.mjs <map path> <group> <command> [args] [--cat <code>] [--json | --csv]
// Groups (BL22): map, routes, stats, run (GROUPS below). An old flat command name is a usage error saying where it went.
// The command list below names the commands by their internal (case) names; USAGE has the grouped names.
// <map path>: the map's folder under data/ (same as the demo folder), e.g. strg/strg04. --cat: a category code (m, o,
// os, ...); default UV Speed (every finished run). Runs are named by file stem; a unique part of it (189) or 'pb' works.
// Commands:
//   runs                          finished runs of the category, fastest first
//   milestones <run>              keys, secrets, trigger lines (by tag), exit
//   compare <a> [<b>=pb] [--by regions]  (the only command with --by)  segments between shared milestones (or region-route steps with --by regions):
//                                 same section or route difference, running gap; --by regions also kills,
//                                 damage taken and ammo spent per stretch for both runs
//   routes deaths [--route R] [--owner p]  per catalogue route: finished runs, attempts that match it (kept traces), finish rate,
//                                 deaths, resets, the region with most deaths and the top killer; needs region-map.json (BL25)
//   stats sections [--all]                    per-section PB / best / median over runs, sum of best (--all: off-PB-route sections too)
//   routes                        route variants where runs differ, whole-run routes
//   stats bursts [--n 5]          fastest n kills per section by a non-PB run vs the PB
//   pickups <run> [<b>=pb] [--all] items one takes and the other skips (placed items only unless --all)
//   sectors <a> [<b>=pb] [--from M] [--to M]  first sector entries after milestone M (default start), relative times
//   stats regions [--owner <p>]   time spent in each region: PB, best, median (needs scripts/regions.mjs); flat `regions` moved (BL22 AC6)
//   route <run>                   a run's regions in entry order, with time spent in each
//   routes regions [--all]        runs grouped by region route: best time, sum of best; where routes differ (was routes --by regions)
//   deaths                        where attempts of the category end, per region: deaths, resets, killers
//   ammo <run>                    ammo per region visit: held at entry -> exit, spent, picked up; time and attacks per
//                                 weapon; run totals (BL16; needs regions and a trace with ammo columns)
//   run herding <run>             big fights (6+ kills, gaps <= 3 s) and the herded strays each collected: monsters killed
//                                 away from their spawn region by splash/projectiles or infighting, not aimed at (BL14)
//   stats herding [--things a,b]  strays per run and fight region, fastest run first; --things: when, where and how
//                                 those things (things.json ids) died in each run
//   map weapons                   the reference without runs: weapons (engine numbers), ammo worth and caps, the map's monsters
//                                 (map/things.json) with the weapons that suit them; map-level (no --owner)
//   map pickups                   the items the map places (weapon, ammo, health, armor, powerup, key) per region and kind,
//                                 with how many are in secret sectors; map-level (no --owner), needs region-map.json (BL25)
//   stats pickups [--owner p]     per placed item (as map pickups): in how many finished runs of the owner it was picked up
//                                 (took/runs) and the median tic; position match; attempts never read; needs region-map.json (BL25)
//   stats ammo [--owner p]        per region and ammo type over the owner's finished runs: the PB's spent, best, median spent,
//                                 median picked up, runs; runs without ammo columns are left out; needs region-map.json (BL25)
//   stats weapons [--owner p]     weapons measured from the traces (every run of the view, attempts included), and
//   run weapons <run>             one run's: attacks, ammo
//                                 and tics per attack, damage per attack, dps, damage per ammo and per ammo worth; the
//                                 monsters killed with their health and the weapons that suit them, with the reason
//                                 (Doom II defaults, data/<wad>/balance.json over them; BL16 step 3)
//   stats fights [<run>] [--describe]  the PB view of the catalogue's fights (--describe: what naming needs);
//   routes fights --propose [<run>] [--write] [--route R] [--min-kills 0]  the map's fights (fights.json: stretches of the route between two
//                                 milestones where the killing happens; weapon pickups count as milestones) with their PB
//                                 spans; --propose drafts them from a run (default the PB: every stretch between milestone units, split at 5 s kill pauses,
//                                 named by region), --write saves the draft as fights.json; with --route <name> it adds the run's
//                                 route to an existing one (fights with the same boundaries are reused from the catalogue)
//   outline <run> [--weapons]     the route as milestones and fights: time, kills, damage taken, attacks per fight;
//                                 --weapons adds per fight what you did (actual and with every attack hitting, efficiency),
//                                 every weapon you owned used alone, and flags where one is clearly faster and you had the
//                                 ammo (Doom II game data, data/game/doom2; vanilla or boom by the WAD's complevel)
//   attempts                      attempts and finished runs on the declared fights (fights.json): per fight how many
//                                 entered it, got through, died or reset there, best and median time through; attempts
//                                 need their kept traces (attempts/<stem>.csv.gz); --cat filters by intended category
// With map/region-map.json (scripts/regions.mjs), milestones, sectors, bursts and pickups also name the region.
// Monsters and items are shown by name (things.json, DEHACKED renames included), not by sprite (BL15).
// Times in text output are seconds; --json / --csv print the raw rows (tics). BL24: every command declares its options (OPTIONS; an
// undeclared one is a usage error); --json prints { rows, ...extras }, region = id and regionName = name, tic columns end in
// Tic/Tics, ammo columns in Spent/PickedUp/Held (scripts/CLAUDE.md).
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join, relative } from 'node:path';
import { parseArgs } from 'node:util';

import { getConfig } from './lib/config.mjs';
import { countsFor, runFolderName, mapViews, CATEGORIES, folderDemos, attemptsFile } from './lib/category.mjs';
import { parseCsv, toCsv, formatTics } from './lib/demo.mjs';
import {
  timeline, milestones, milestoneCount, compareRuns, sectionTable, routeGroups, killBursts, pickupDiff, sectorDeltas, ticPositions,
  regionTimes, routeWithItems, routeIds, regionRouteGroups, deathsByRegion, stretchTotals, regionRoute,
} from './lib/timeline.mjs';
import { sectorGraph, areaAt } from './lib/regions.mjs';
import { raycastSectorLocator } from './lib/wad/wad.mjs';
import { herding, herdingAcross, fightRows } from './lib/herding.mjs';
import { thingNamer } from './lib/names.mjs';
import { parseTrace } from './lib/trace.mjs';
import { AMMO_TYPES, WEAPON_NAMES, ammoByVisit, ammoLabels, ammoStretch } from './lib/ammo.mjs';
import { weaponStats, monsterHealth, readBalance, readWadBalance } from './lib/balance.mjs';
import { routeMilestones, milestoneUnits, proposeFights, fightSpans, fightStats, outline, routesOf, addRoute, referenceOf, setRouteFights, limitToRoute } from './lib/fights.mjs';
import { routeTree, matchRoutes, mergeUnits, followsRoute } from './lib/routetree.mjs';
import { fightData, stateFromTrace } from './lib/fightdata.mjs';
import { describeMilestone, fightProfile } from './lib/fightdescribe.mjs';
import { ownedWeapons, compareFightWeapons, SLOT_TO_ID } from './lib/fightweapons.mjs';
import { attemptProgress, bestRoute } from './lib/attempts.mjs';
import { groupSpans, groupTotals } from './lib/groups.mjs';
import { accessGraph, reachableWith } from './lib/access.mjs';
import { briefMapText, briefStatsText } from './lib/brief.mjs';
import { buildCatalogue, unnamedUnits, unnamedUnitsText, numberedRoutesText, catalogueRoutes, listRoutes, pickRoute, followedRoutes, cutAfterLastUnit } from './lib/routecatalogue.mjs';
import { routeSections } from './lib/routesections.mjs';
import { placedPickups, pickupStats } from './lib/pickups.mjs';
import { ammoStats } from './lib/ammostats.mjs';
import { routeDeaths, routeDeathsTotal } from './lib/routedeaths.mjs';

const USAGE = [
  'usage: node scripts/query.mjs <map path> <group> <command> [args] [--cat <code>] [--json | --csv]',
  '  groups: map | routes | stats | run',
  '  map <command>: map runs | map deaths | map attempts   (all take [--owner <player>]; attempts lists the attempts.csv rows)',
  '    | map brief [--owner <player>]   (the map part of the briefing, for Claude: regions, keys, milestones, notes)',
  '    | map regions   (the regions with group, sectors, monsters; map-level: no --owner, needs no runs)',
  '    | map weapons   (the WAD\'s weapons, ammo worth and caps, and this map\'s monsters with advice; map-level: no --owner, needs no runs)',
  '    | map pickups   (the items the map places per region and kind, secret ones counted; map-level: no --owner, needs no runs)',
  '  routes <command>: routes list [--match <run>] [--route R] [--owner <player>]',
  '    | routes regions [--all] [--owner <player>]   (runs grouped by region route: best time, sum of best; where routes differ)',
  '    | routes fights --propose [<run>] [--write] [--route R] [--min-kills N]',
  '    | routes deaths [--route R] [--owner <player>]   (per catalogue route: finished, attempts, finish rate, deaths, top region and killer)',
  '    | routes build [--cat <code>]   (writes the catalogue routes into fights.json from the runs and attempts of every owner)',
  '  stats <command>: stats regions [--owner <player>]   (time per region, from the PB)',
  '    | stats sections [--all] [--owner <player>]   (per-section PB / best / median)',
  '    | stats bursts [--n N] [--owner <player>]   (fastest kills per section by a non-PB run)',
  '    | stats brief [--cat c] [--owner <player>]   (a line per category; with --cat that category: routes, PB per group, fights, funnel)',
  '    | stats herding [--things a,b] [--owner <player>]   (big fights and the herded strays, per run and fight region)',
  '    | stats groups [--owner <player>]   (every run: first entry and time per region group)',
  '    | stats fights [<run>] [--describe]   (the catalogue\'s fights with their PB spans, or one run\'s; --describe: what naming needs)',
  '    | stats fights --build [--cat c] [--owner <player>]   (writes the view\'s analysis/fight-data.json from every run and attempt)',
  '    | stats attempts [--owner <player>]   (per fight: how many entered, got through, died or reset there)',
  '    | stats weapons [--owner <player>]   (weapons measured from every run of the view, attempts included)',
  '    | stats pickups [--owner <player>]   (per placed item: runs that took it and the median tic, from the finished runs)',
  '    | stats ammo [--owner <player>]   (per region and ammo type: PB, best and median spent, median picked up, from the finished runs)',
  "  run <command> (one run; another player's run is named <player>/<run>):",
  '    run milestones <run> | run compare <a> [b] [--by regions] | run pickups <run> [b] [--all] | run sectors <a> [b] [--from M] [--to M]',
  '    | run route <run> | run ammo <run> | run outline <run> [--weapons] [--route R]',
  '    | run herding <run> | run groups <run> | run weapons <run>   (one run: fights and strays; stretches per region group; weapons measured from the trace)',
  '  (b defaults to the PB)',
].join('\n');

// BL22: <map> <group> <command>. GROUPS is the command surface: group -> { command -> the internal case name of the switch
// in main() }. The internal name equals the command unless two groups share it (map attempts / stats attempts), then the
// map one is 'map-attempts'; map brief, map regions and map weapons have their own functions. A command is added here (and
// to USAGE, and to OPTIONS); a name that is not a group is a usage error, with MOVED saying where
// the old flat command went.
const GROUPS = {
  map: { runs: 'runs', deaths: 'deaths', attempts: 'map-attempts', regions: 'map-regions', brief: 'map-brief', weapons: 'map-weapons', pickups: 'map-pickups' },
  routes: { list: 'routes', fights: 'fights', build: 'routes-build', regions: 'routes-regions', deaths: 'routes-deaths' },
  stats: { regions: 'regions', brief: 'stats-brief', sections: 'sections', bursts: 'bursts', herding: 'herding', groups: 'groups', fights: 'fights', attempts: 'attempts', weapons: 'weapons', pickups: 'stats-pickups', ammo: 'stats-ammo' },
  run: Object.fromEntries(['milestones', 'compare', 'pickups', 'sectors', 'route', 'ammo', 'outline', 'herding', 'groups', 'weapons'].map(c => [c, c])),
};
// Where each old flat command went (the final places, for the usage error).
const MOVED = {
  brief: 'map brief and stats brief', runs: 'map runs', attempts: 'map attempts and stats attempts', deaths: 'map deaths',
  sections: 'stats sections', routes: 'routes list', bursts: 'stats bursts',
  fights: 'routes fights (--propose, --write, --route) and stats fights',
  regions: 'map regions and stats regions', milestones: 'run milestones <run>', compare: 'run compare <a> [<b>]',
  pickups: 'run pickups <run>', sectors: 'run sectors <a> [<b>]', route: 'run route <run>', ammo: 'run ammo <run>',
  outline: 'run outline <run>', groups: 'stats groups and run groups <run>', herding: 'stats herding and run herding <run>',
  weapons: 'map weapons, stats weapons and run weapons <run>',
};
// The one place that says which options each command takes (BL24): one '<group> <command>' key per GROUPS pair. An option
// outside the list is a usage error (--json and --csv are taken by every command, and are not listed). --detail and --finished
// go with every command that loads runs; 'stats fights' takes --owner only with --build, 'routes list' not with --match
// (checked in main()). Reasons for a refused --owner are in OWNER_REASON (the run commands: a run is named <player>/<run>).
const RUNLOAD = ['cat', 'finished', 'detail'];
const OPTIONS = {
  'map runs': [...RUNLOAD, 'owner'],
  'map deaths': [...RUNLOAD, 'owner'],
  'map attempts': [...RUNLOAD, 'owner'],
  'map regions': [],
  'map brief': ['owner'],
  'map weapons': [],
  'map pickups': [],
  'routes list': [...RUNLOAD, 'owner', 'route', 'match'],
  'routes regions': [...RUNLOAD, 'all', 'owner'],
  'routes fights': [...RUNLOAD, 'route', 'propose', 'write', 'min-kills'],
  'routes deaths': [...RUNLOAD, 'owner', 'route'],
  'routes build': [...RUNLOAD],
  'stats regions': [...RUNLOAD, 'owner'],
  'stats brief': [...RUNLOAD, 'owner'],
  'stats sections': [...RUNLOAD, 'all', 'owner', 'route'],
  'stats bursts': [...RUNLOAD, 'n', 'owner'],
  'stats herding': [...RUNLOAD, 'owner', 'things'],
  'stats groups': [...RUNLOAD, 'owner'],
  'stats fights': [...RUNLOAD, 'owner', 'route', 'build', 'describe'],
  'stats attempts': [...RUNLOAD, 'owner', 'route'],
  'stats weapons': [...RUNLOAD, 'owner'],
  'stats pickups': [...RUNLOAD, 'owner'],
  'stats ammo': [...RUNLOAD, 'owner'],
  'run milestones': [...RUNLOAD],
  'run route': [...RUNLOAD],
  'run ammo': [...RUNLOAD],
  'run herding': [...RUNLOAD],
  'run groups': [...RUNLOAD],
  'run weapons': [...RUNLOAD],
  'run compare': [...RUNLOAD, 'by'],
  'run pickups': [...RUNLOAD, 'all'],
  'run sectors': [...RUNLOAD, 'from', 'to'],
  'run outline': [...RUNLOAD, 'weapons', 'route'],
};
const OWNER_REASON = {
  'map regions': 'the listing is map-level',
  'map weapons': 'the reference is map-level',
  'map pickups': 'the listing is map-level',
  'routes fights': 'a run is named <player>/<run>',
  'routes build': 'the catalogue is built from every owner',
};

const OPTION_REASON = { 'routes list': { by: 'use routes regions' } };
const fail = msg => { console.error(msg); process.exit(1); };
const usage = msg => fail(`${msg ? msg + '\n' : ''}${USAGE}`);
const sec = t => (t == null ? '-' : (t / 35).toFixed(2));
// BL24 AC18/AC19: a copy of o with some keys renamed (names by map; order kept) -- the JSON/CSV names of lib and stored shapes
const renameKeys = (o, map) => (o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [map[k] ?? k, v])) : o);
const TIC_SPAN = { start: 'startTic', end: 'endTic' };
const TIC_STATS = { best: 'bestTics', median: 'medianTics' };
const HELD = { entry: 'heldEntry', exit: 'heldExit' };
const stem = file => file.replace(/\.lmp$/i, '');

function table(rows, cols) {
  const w = cols.map(c => Math.max(c.length, ...rows.map(r => String(r[c] ?? '').length)));
  const line = r => cols.map((c, i) => String(r[c] ?? '').padEnd(w[i])).join('  ').trimEnd();
  return [line(Object.fromEntries(cols.map(c => [c, c]))), ...rows.map(line)].join('\n');
}

// A name as shown: a player's is '<player>/<name>', the user's ('' owner) stays bare (BL19 AC19)
const qualify = (who, s) => (who ? `${who}/${s}` : s);

// The map's runs and attempts for one owner ('' = the user; a player's rows, attempts file and trace folder, their view
// is <owner><code>; BL19 AC10). The user's
// pb.json flags its run; a player has no pb flag, and their fastest finished run stands in as their PB (pbRun).
function load(mapPath, code, { detail = false, owner = '', listOnly = false } = {}) {
  const { runsDir } = getConfig();
  const parts = mapPath.split(/[\\/]+/).filter(Boolean);
  const dir = join(runsDir, ...parts);
  if (!existsSync(join(dir, 'index.csv'))) fail(`no map data for ${mapPath} (no ${join(dir, 'index.csv')})`);
  const index = parseCsv(readFileSync(join(dir, 'index.csv'), 'utf8'));
  const lines = existsSync(join(dir, 'map', 'lines.json')) ? JSON.parse(readFileSync(join(dir, 'map', 'lines.json'), 'utf8')) : [];
  const thingsRaw = existsSync(join(dir, 'map', 'things.json')) ? JSON.parse(readFileSync(join(dir, 'map', 'things.json'), 'utf8')) : [];
  const things = Array.isArray(thingsRaw) ? thingsRaw : thingsRaw.things ?? [];
  const regions = listOnly ? null : loadRegions(dir, lines);
  const outside = new Set();
  // a run from its trace text: finished (end 'exit') or an attempt (end 'death' | 'reset' at endTic)
  // listOnly (map runs, BL24 AC9): the listing needs the milestone count only: the stored one (index.csv / attempts.csv
  // `milestones`, empty = unknown) when there is one, else counted from the trace; no timeline is kept
  const makeRun = (readTrace, fields, stored = '') => {
    if (listOnly) {
      const count = stored !== '' && stored != null && Number.isFinite(Number(stored)) ? Number(stored) : milestoneCount(readTrace(), lines);
      return { ...fields, milestones: [], events: [], count };
    }
    const text = readTrace();
    const tl = timeline(text);
    const run = { ...fields, tl, milestones: milestones(tl, lines), events: tl.events };
    if (regions) {
      const pos = ticPositions(text);
      run.regionByTic = pos.map(p => regions.at(p));
      // time in no region (an area the map calls unreachable): point at the side check once, when the command ends
      if (run.regionByTic.includes(null) && !outside.size) process.once('exit', () => console.error(
        `note: ${outside.size} run${outside.size === 1 ? '' : 's'} entered areas outside every region (${[...outside].slice(0, 3).join(', ')}${outside.size > 3 ? ', ...' : ''}): node scripts/regions.mjs ${mapPath} --check-runs`));
      if (run.regionByTic.includes(null)) outside.add(fields.name);
      run.regionAtTic = new Map(pos.map((p, i) => [p.tic, run.regionByTic[i]]));
    }
    return run;
  };
  // which trace is read (user, 2026-12-06: both are always written): the event log, or with --detail the detail trace
  const readText = p => (p.endsWith('.gz') ? gunzipSync(readFileSync(p)).toString('utf8') : readFileSync(p, 'utf8'));
  // the complevel a demo was recorded at, from its index.csv row (null when unknown)
  const indexByFile = new Map(index.map(r => [`${r.owner ?? ''}|${r.file.toLowerCase()}`, r]));
  const complevelOf = (who, file) => { const v = indexByFile.get(`${who}|${file.toLowerCase()}`)?.complevel; return v === '' || v == null ? null : Number(v); };
  const buildOwner = who => {
    const pbPath = join(dir, (who || parts.at(-1)) + code, 'analysis', 'pb.json');
    const pbFile = who === '' && existsSync(pbPath) ? JSON.parse(readFileSync(pbPath, 'utf8')).file : null;
    const runs = index
      .filter(r => (r.owner ?? '') === who && r.time !== '' && countsFor(r, code))
      .map(r => {
        const folder = join(dir, 'runs', runFolderName(r.time, r.file, r.owner));
        if (!existsSync(join(folder, 'trace.csv'))) return null;
        const tp = join(folder, detail ? 'trace-detail.csv.gz' : 'trace.csv');
        if (!existsSync(tp)) fail(`no detail trace for ${qualify(who, stem(r.file))} (${tp}): node scripts/category.mjs update ${mapPath} --retrace`);
        const bare = stem(r.file).toLowerCase();
        return makeRun(() => readText(tp), { stem: bare, name: qualify(who, bare), file: r.file, wad: r.wad || parts[0], tracePath: tp,
          kind: 'run', end: 'exit', complevel: r.complevel === '' || r.complevel == null ? null : Number(r.complevel), time: r.time, timeTics: Number(r.timeTics), endTic: Number(r.timeTics),
          pb: !!pbFile && r.file.toLowerCase() === pbFile.toLowerCase() }, r.milestones);
      })
      .filter(Boolean)
      .sort((a, b) => a.timeTics - b.timeTics || a.name.localeCompare(b.name));
    // attempts of the category with a kept trace (attempts/<stem>.csv.gz, or <stem>.detail.csv.gz with --detail), as runs
    // ending at endTic; loaded on first use
    // each attempt is a job, built into a run only when read (sorted by name)
    const attemptJobs = () => {
      const af = join(dir, ...attemptsFile(who).split('/'));
      const rows = existsSync(af) ? parseCsv(readFileSync(af, 'utf8')) : [];
      const attDir = who ? join(dir, 'attempts', who) : join(dir, 'attempts');
      return rows.filter(a => a.intended === code).map(a => {
        const tp = join(attDir, `${stem(a.file).toLowerCase()}${detail ? '.detail' : ''}.csv.gz`);
        if (!existsSync(tp)) return null;
        const endTic = Number(a.endTic);
        const bare = stem(a.file).toLowerCase();
        const name = qualify(who, bare);
        return { name, make: () => makeRun(() => readText(tp), { stem: bare, name, file: a.file, wad: parts[0],
          tracePath: tp, kind: 'attempt', end: a.cause || 'reset', complevel: complevelOf(who, a.file), time: a.endTime || formatTics(endTic), timeTics: endTic, endTic, pb: false,
          attempt: a }, a.milestones) };
      }).filter(Boolean).sort((x, y) => x.name.localeCompare(y.name));
    };
    let attemptRuns = null;
    const attempts = () => (attemptRuns ??= attemptJobs().map(j => j.make()));
    // one attempt at a time, none kept: for readers that reduce every run to a small record (fights --build, BR10)
    const eachAttempt = fn => { for (const j of attemptJobs()) fn(j.make()); };
    return { runs, attempts, eachAttempt, pbRun: who === '' ? runs.find(r => r.pb) ?? null : runs[0] ?? null };
  };
  // the owners on this map: the index's owners and the player folders under attempts/ (no owner: the user's '')
  const owners = () => {
    const set = new Set(index.map(r => r.owner ?? '').filter(Boolean));
    const ad = join(dir, 'attempts');
    if (existsSync(ad)) for (const n of readdirSync(ad)) if (statSync(join(ad, n)).isDirectory()) set.add(n.toLowerCase());
    return [...set].sort();
  };
  const memo = new Map();
  const ownerRuns = who => {
    if (!memo.has(who)) memo.set(who, buildOwner(who));
    return memo.get(who);
  };
  // some run of any owner in this category (the command guard: a map with no user runs still works)
  const hasRuns = () => index.some(r => r.time !== '' && countsFor(r, code));
  return { ...ownerRuns(owner), ownerRuns, owners, hasRuns, things, regions, dir, lines, wad: parts[0] };
}

// The map's fights.json (next to index.csv): a catalogue of fights and the routes that use them; null when there is none
function readFights(dir) {
  const p = join(dir, 'fights.json');
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null;
}

// Game data for the weapon comparison: the WAD's own (data/game/<wad>, built from its DEHACKED by sim/build-game-data.mjs)
// when it exists, else Doom II's (data/game/doom2), with a warning if the WAD has DEHACKED (data/runs/<wad>/wad.json).
// Vanilla or boom numbers by the run's recorded complevel (its index.csv row; below 7 is vanilla; user, 2026-12-06: per demo).
// optional: null instead of failing when there is no game data at all (query weapons then shows the measured numbers alone).
// -> { model, complevel, source, ammo (caps), health (sprite -> spawn health), game }
function loadGame(wad, complevel = null, { optional = false } = {}) {
  const { dataDir, gameDir, runsDir } = getConfig();
  const own = existsSync(join(gameDir, wad, 'weapons.json'));
  const source = own ? wad : 'doom2';
  const dir = join(gameDir, source);
  if (optional && !existsSync(join(dir, 'weapons.json'))) return null;
  const need = f => { const p = join(dir, f); if (!existsSync(p)) fail(`no game data (${p}): run node sim/build-game-data.mjs`); return JSON.parse(readFileSync(p, 'utf8')); };

  const model = complevel != null && complevel >= 7 ? 'boom' : 'vanilla';
  const wadJson = join(runsDir, wad, 'wad.json');
  if (!own && existsSync(wadJson) && (JSON.parse(readFileSync(wadJson, 'utf8')).dehacked ?? []).length)
    console.error(`warning: ${wad} changes things by DEHACKED; the weapon numbers are Doom II defaults (build its own: node sim/build-game-data.mjs ${wad})`);
  const weapons = need('weapons.json'), kills = need('kills.json'), monsters = need('monsters.json').monsters;
  const sprites = {}, health = {};
  for (const [name, m] of Object.entries(monsters)) if (m.sprite && !(m.sprite in sprites)) { sprites[m.sprite] = name; health[m.sprite] = m.health; }
  // damage rolls per hit (damage.json): efficiency by damage and kills from part health; without it the older measures
  const damageJson = join(dir, 'damage.json');
  const damage = existsSync(damageJson) ? JSON.parse(readFileSync(damageJson, 'utf8'))[model] ?? null : null;
  return { model, complevel, source, ammo: weapons.ammo ?? {}, health,
    game: { switchTics: weapons.switch?.total ?? 32, weapons: weapons.weapons, kills: kills[model], damage, sprites } };
}

// map/region-map.json (scripts/regions.mjs) + map/map.json: { list: [{ id, name }], name(id), at({ sector, x, y }) ->
// region id }; null without them (or when region-map.json no longer matches the map's areas). Without a sector, at()
// finds the sector containing (x, y) first (ray casting over map.json; null outside every sector).
function loadRegions(dir, lines) {
  const rmPath = join(dir, 'map', 'region-map.json'), mapPath = join(dir, 'map', 'map.json');
  if (!existsSync(rmPath) || !existsSync(mapPath)) return null;
  const rm = JSON.parse(readFileSync(rmPath, 'utf8'));
  const map = JSON.parse(readFileSync(mapPath, 'utf8'));
  const graph = sectorGraph(map, lines);
  if (!Array.isArray(rm.areaRegion) || rm.areaRegion.length !== graph.areas.length) {
    console.error('warning: region-map.json does not match the map (run scripts/regions.mjs again); regions not used');
    return null;
  }
  const names = new Map(rm.regions.map(r => [r.id, r.name]));
  const contexts = new Map(rm.regions.map(r => [r.id, r.context?.label ?? null]));
  const cache = new Map();
  let sectorAt = null;
  return {
    list: rm.regions.map(r => ({ id: r.id, name: r.name })),
    // BL20: named region groups (regions.json regionGroups), [{ name, regions: [ids] }]
    groups: rm.regionGroups ?? [],
    name: id => (id == null ? null : names.get(id) ?? id),
    // the region's texture context label (region-map.json, scripts/regions.mjs), null before it was made
    context: id => contexts.get(id) ?? null,
    at: p => {
      if (p.sector == null) {
        sectorAt ??= raycastSectorLocator(map);
        const sector = sectorAt(p.x, p.y);
        if (sector == null) return null;
        p = { ...p, sector };
      }
      const many = (graph.sectorAreas[p.sector]?.length ?? 0) > 1;
      const key = many ? `${p.sector},${p.x},${p.y}` : p.sector;
      if (!cache.has(key)) cache.set(key, rm.areaRegion[areaAt(map, graph, p.sector, p.x, p.y)] ?? null);
      return cache.get(key);
    },
  };
}

// a run's trace text: a finished run's trace.csv, or an attempt's kept attempts/<stem>.csv.gz
const traceText = r => (r.tracePath.endsWith('.gz') ? gunzipSync(readFileSync(r.tracePath)).toString('utf8') : readFileSync(r.tracePath, 'utf8'));

// a run's trace as parseTrace rows (ammo and weapon on every row), null when it has no ammo columns (traces before
// BL16); read on demand (only the ammo views need them)
function ammoRows(r) {
  const rows = parseTrace(traceText(r));
  return rows.length && rows[0].ammo ? rows : null;
}
function traceRows(r) {
  return ammoRows(r) ?? fail(`the trace of ${r.name} has no ammo columns (retrace: node scripts/category.mjs update <map path> --retrace)`);
}
// ammo spent in a stretch, short labels, non-zero types only ('0' when none, '-' without ammo data)
function spentCell(spent, short) {
  if (!spent) return '-';
  return AMMO_TYPES.filter(k => spent[k]).map(k => `${short[k]} ${spent[k]}`).join(', ') || '0';
}
// one ammo type of a stretch: entry->exit -spent +picked (just the count when nothing changed)
function ammoCell(s, k) {
  if (!s.entry) return '-';
  const e = s.entry[k], x = s.exit[k], sp = s.spent[k], pu = s.pickedUp[k];
  if (e === x && !sp && !pu) return String(e);
  return `${e}->${x}${sp ? ` -${sp}` : ''}${pu ? ` +${pu}` : ''}`;
}
// weapons by time held, most first (up to max): name, seconds, attacks started
function weaponList(s, max = Infinity) {
  return Object.entries(s.weaponTics).sort((x, y) => y[1] - x[1] || x[0] - y[0]).slice(0, max).map(([w, tics]) => {
    const n = s.fires[w] ?? 0;
    return `${WEAPON_NAMES[w] ?? 'weapon ' + w} ${sec(tics)}s${n ? ` (${n} shot${n === 1 ? '' : 's'})` : ''}`;
  }).join(', ');
}

// a comparison as far as both runs got: with an attempt in it, the stretch after the last shared anchor (what it never
// reached) is dropped and the totals are at that anchor
function asFarAsBoth(c, a, b) {
  if (a.kind !== 'attempt' && b.kind !== 'attempt') return c;
  const segments = c.segments.filter(s => s.to !== 'end');
  const last = segments.at(-1);
  const ta = last ? last.a.endTic : 0, tb = last ? last.b.endTic : 0;
  return { ...c, segments, total: { aTics: ta, bTics: tb, deltaTics: tb - ta } };
}

// a run by name (pb, or a unique part of the name): finished runs first, then attempts (attempts: () => [...], optional)
function pick(runs, pbRun, name, attempts = () => []) {
  if (name === undefined || name === 'pb') {
    if (!pbRun) fail('no PB for this category');
    return pbRun;
  }
  const q = String(name).toLowerCase();
  // matched on the bare stem (BL19 AC19: a player's name is '<player>/<stem>', but a bare name under --owner still finds it)
  const exact = runs.find(r => r.stem === q);
  if (exact) return exact;
  let hits = runs.filter(r => r.stem.includes(q));
  if (!hits.length) {
    const more = attempts();
    const ex = more.find(r => r.stem === q);
    if (ex) return ex;
    hits = more.filter(r => r.stem.includes(q));
  }
  if (!hits.length) fail(`no run matching ${name}`);
  if (hits.length > 1) fail(`ambiguous run ${name}: ${hits.map(r => r.name).join(', ')}`);
  return hits[0];
}

// BL19 AC14: '<player>/<run>' (or '<player>/pb') resolves among that player's runs only (owner and run matched
// case-insensitively). The run is returned as a copy named '<player>/<stem>' with its owner and no pb flag. Bare names
// never come here (they are the user's, through pick).
function resolveOwned(L, name, { finishedOnly = false } = {}) {
  const cut = String(name).indexOf('/');
  const owner = name.slice(0, cut).toLowerCase(), run = name.slice(cut + 1).toLowerCase();
  if (!/^[a-z0-9-]+$/.test(owner) || !run) fail(`no run matching ${name}`);
  if (!L.owners().includes(owner)) fail(`no player ${owner} on this map`);
  const p = L.ownerRuns(owner);
  const attempts = finishedOnly ? [] : p.attempts();
  // the owner's runs are already named '<owner>/<stem>' (load), so only the bare stem is matched
  const qualified = r => ({ ...r, owner, pb: false });
  if (run === 'pb') {
    if (!p.pbRun) fail(`no PB of ${owner} for this category`);
    return qualified(p.pbRun);
  }
  const exact = p.runs.find(r => r.stem === run) ?? attempts.find(r => r.stem === run);
  if (exact) return qualified(exact);
  const hits = [...p.runs, ...attempts].filter(r => r.stem.includes(run));
  if (!hits.length) fail(`no run matching ${name}`);
  if (hits.length > 1) fail(`ambiguous run ${name}: ${hits.map(r => r.name).join(', ')}`);
  return qualified(hits[0]);
}


// BL9 (user, 2026-12-06): the briefing, context for Claude before an analysis. It condenses what the other steps
// produced (index.csv, region-map.json, the access layer, fights.json, each view's pb.json and fight data) and names the
// notes to read next: the map's notes.md and, with --cat, the category's (<view>/notes.md). Parts whose data is missing are
// left out. Nothing is written.
function brief(mapPath, o, part) {
  const { runsDir, gameDir } = getConfig();
  const dir = join(runsDir, ...mapPath.split(/[\\/]+/).filter(Boolean));
  const readJson = p => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null);
  // a path as the user would type it: relative to where the command runs when inside it
  const shown = p => { const r = relative(process.cwd(), p); return (r.startsWith('..') ? p : r).split('\\').join('/'); };
  const index = existsSync(join(dir, 'index.csv')) ? parseCsv(readFileSync(join(dir, 'index.csv'), 'utf8')) : [];
  if (!index.length) fail(`no index.csv in ${dir}: process the demos first (node scripts/category.mjs update ${mapPath})`);
  // BL19 AC13: the aggregates (finished, attempts, PB, complevels, route bests) are one owner's rows: the user's by
  // default, a player's with --owner. The map identity (name, WAD) and the views are the whole map's.
  const who = o.owner ?? '';
  const ownerRows = index.filter(r => (r.owner ?? '') === who);
  const most = k => { const n = new Map(); for (const r of index) if (r[k] && !r.error) n.set(r[k], (n.get(r[k]) ?? 0) + 1); return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''; };
  const wad = most('wad'), folder = dir.split(/[\\/]/).pop();
  const complevels = [...new Set(ownerRows.filter(r => !r.error && r.complevel).map(r => r.complevel))].sort((a, b) => a - b);
  const wb = readWadBalance(runsDir, wad);
  const weaponNames = Object.fromEntries(Object.entries(wb.weapons ?? {}).filter(([, w]) => w?.name).map(([k, w]) => [k, w.name]));
  const rm = readJson(join(dir, 'map', 'region-map.json'));
  const nameOf = new Map((rm?.regions ?? []).map(r => [r.id, r.name]));
  // keys: where each lies and what can't be reached without it (the access layer, from the player start)
  const keys = [];
  const md = join(dir, 'map');
  if (rm && ['map.json', 'lines.json', 'things.json'].every(f => existsSync(join(md, f)))) {
    const [map, lines, things] = ['map.json', 'lines.json', 'things.json'].map(f => readJson(join(md, f)));
    const g = sectorGraph(map, lines), acc = accessGraph(map, lines, things, g);
    const start = things.find(t => t.type === 1);
    const sa = start ? areaAt(map, g, start.sector, start.x, start.y) : null;
    const regionsIn = set => new Set([...set].map(a => rm.areaRegion[a]).filter(x => x != null));
    if (sa != null) {
      const all = regionsIn(reachableWith(acc, sa));
      for (const t of things.filter(x => x.category === 'key' && x.key)) {
        const without = regionsIn(reachableWith(acc, sa, { without: [`key:${t.key}`] }));
        keys.push({ key: t.key, region: nameOf.get(rm.areaRegion[areaAt(map, g, t.sector, t.x, t.y)]) ?? null,
          needed: [...all].filter(r => !without.has(r)).map(r => nameOf.get(r)) });
      }
    }
  }
  const fights = readJson(join(dir, 'fights.json'));
  // the user's views: every code of the map's rows, a zero-user map's included (a player's codes show with no user runs)
  const codes = who ? mapViews(index, who) : mapViews(index.map(r => ({ ...r, owner: '' })));
  const attRows = existsSync(join(dir, ...attemptsFile(who).split('/'))) ? parseCsv(readFileSync(join(dir, ...attemptsFile(who).split('/')), 'utf8')) : [];
  const categories = codes.map(code => {
    // the PB: the user's pb.json; a player's is their fastest finished run of the category (the owner's rows, sorted)
    const pb = who === '' ? readJson(join(dir, folder + code, 'analysis', 'pb.json'))
      : (ownerRows.filter(r => countsFor(r, code) && r.time !== '').sort((a, b) => Number(a.timeTics) - Number(b.timeTics) || a.file.localeCompare(b.file))[0] ?? null);
    // a player's PB run is shown owner-qualified (BL19 AC19), its file name too; the user's stay bare
    const pbObj = pb ? { file: qualify(who, pb.file), time: pb.time } : null;
    return { code, name: CATEGORIES[code]?.name ?? code, finished: ownerRows.filter(r => countsFor(r, code)).length,
      attempts: attRows.filter(a => a.intended === code).length,
      pb: pbObj, pbRun: pb?.file ? qualify(who, pb.file.replace(/\.lmp$/i, '')) : null };
  });
  // demos in the map's demo folder (the folder its indexed demos came from, under the demo dir; .lmp files directly in it,
  // as processing reads them) that index.csv doesn't have: read only, never written
  let unprocessed = null;
  const { demoDir } = getConfig();
  const folders = [...new Set(index.map(r => String(r.source ?? '').replace(/\\/g, '/')).filter(s => s && !/^([a-z]:)?\//i.test(s))
    .map(s => s.split('/').slice(0, -1).join('/').replace(/(^|\/)others\/[^/]+$/, '')).filter(Boolean))];
  const knownKey = (owner, file) => `${String(owner ?? '').toLowerCase()}\0${String(file).toLowerCase()}`;
  const known = new Set(index.map(r => knownKey(r.owner, r.file)));
  const others = new Map();
  for (const f of folders) {
    const abs = join(demoDir, ...f.split('/'));
    if (!existsSync(abs)) continue;
    const count = folderDemos(readdirSync(abs).filter(n => statSync(join(abs, n)).isFile())).filter(n => !known.has(knownKey('', n))).length;
    if (count) unprocessed = { folder: f, count: (unprocessed?.count ?? 0) + count };
    const oAbs = join(abs, 'others');
    if (!existsSync(oAbs)) continue;
    for (const p of readdirSync(oAbs)) {
      const pAbs = join(oAbs, p);
      if (!/^[a-z0-9-]+$/.test(p) || !statSync(pAbs).isDirectory()) continue;
      const n = folderDemos(readdirSync(pAbs).filter(x => statSync(join(pAbs, x)).isFile())).filter(x => !known.has(knownKey(p, x))).length;
      if (n) others.set(p, (others.get(p) ?? 0) + n);
    }
  }
  const unprocessedOthers = [...others].map(([owner, count]) => ({ owner, count })).sort((x, y) => x.owner.localeCompare(y.owner));
  const mapData = { map: mapPath, ...(who ? { owner: who } : {}), mapName: most('map'), wad, complevels, unprocessed, unprocessedOthers, gameData: existsSync(join(gameDir, wad, 'weapons.json')) ? wad : null,
    weaponNames, regions: rm?.regions?.length ?? 0, groups: (rm?.regionGroups ?? []).map(gr => ({ name: gr.name, regions: gr.regions.map(id => nameOf.get(id) ?? id) })),
    keys, milestones: fights?.milestones ?? {},
    notes: { map: shown(join(dir, 'notes.md')), mapExists: existsSync(join(dir, 'notes.md')) } };
  if (part === 'map') {
    if (o.json) console.log(JSON.stringify({ map: mapData }, null, 2)); else console.log(briefMapText(mapData));
    return;
  }
  let cat = null;
  if (o.cat !== undefined && process.argv.includes('--cat')) {
    const code = o.cat, view = join(dir, (who || folder) + code);
    const c = categories.find(x => x.code === code) ?? { code, name: CATEGORIES[code]?.name ?? code, finished: 0, attempts: 0, pb: null, pbRun: null };
    const fd = readJson(join(view, 'analysis', 'fight-data.json'));
    // finish times from index.csv (dsda-doom's level stats), as everywhere else; the owner's rows only (BL19 AC13)
    const timeOf = new Map(ownerRows.filter(r => r.finished === 'true' && r.timeTics).map(r => [r.file.replace(/\.lmp$/i, '').toLowerCase(), Number(r.timeTics)]));
    const routes = (fd?.routes ?? []).map(r => {
      const fin = (r.runs ?? []).map(n => timeOf.get(n.toLowerCase())).filter(x => x != null);
      return { id: r.id, finished: (r.runs ?? []).length, attempts: Array.isArray(r.attempts) ? r.attempts.length : (r.attempts ?? 0),
        best: fin.length ? formatTics(Math.min(...fin)) : null };
    }).filter(r => r.finished || r.attempts >= 10);
    const fightRows = (fd?.fights ?? []).filter(f => f.died > 0).sort((a, b) => b.died - a.died).slice(0, 10)
      .map(f => ({ name: f.name, entered: f.entered, through: f.through, died: f.died, best: f.best != null ? sec(f.best) : null, median: f.median != null ? sec(f.median) : null }));
    const funnel = (fd?.routes ?? []).filter(r => (r.runs ?? []).length)
      .map(r => ({ route: r.id, steps: r.items.filter(i => i.kind === 'milestone').map(i => [i.name ?? i.id, i.reached ?? 0]) }));
    let pbGroups = [];
    if (c.pb && rm?.regionGroups?.length) {
      const { pbRun, regions } = load(mapPath, code, { owner: who });
      if (pbRun && regions) pbGroups = groupSpans(regionRoute(pbRun.regionByTic), regions.groups)
        .map(x => ({ group: x.group, enter: formatTics(x.enter), leave: formatTics(x.leave), time: sec(x.tics) }));
    }
    const unnamedList = unnamedUnits(catalogueRoutes(fights, code).filter(r => !r.noUnits), { milestoneName: k => fights?.milestones?.[k], unitNames: fights?.unitNames });
    cat = { ...c, routes, pbGroups, fights: fightRows, funnel, unnamedUnits: unnamedList,
      notes: { path: shown(join(view, 'notes.md')), exists: existsSync(join(view, 'notes.md')) } };
  }
  if (o.json) { console.log(JSON.stringify({ rows: categories, cat }, null, 2)); return; }
  console.log(briefStatsText(categories, cat));
}

// The reference part shared by the flat weapons and map weapons: the balance (the WAD's over Doom II's) with ammo caps from the
// game data, the game data (null when there is none), weapon names and each weapon's engine numbers per attack (one weapon
// cycle, every shot in it: the chaingun slot fires 2 a cycle)
function weaponReference(runsDir, wad, complevel) {
  const bal = readBalance(runsDir, wad), wadBal = readWadBalance(runsDir, wad);
  const g = loadGame(wad, complevel, { optional: true });
  if (g) for (const [k, a] of Object.entries(g.ammo)) if (bal.ammo[k] && a.max != null) bal.ammo[k].max = a.max;
  const wname = w => bal.weapons[w]?.name ?? WEAPON_NAMES[w] ?? `weapon ${w}`;
  const engineOf = slot => {
    const e = g?.game.weapons[SLOT_TO_ID[slot]];
    if (!e) return null;
    const shots = Math.max(1, e.hits?.length ?? 1);
    return { ammo: e.ammo, shots, ammoPerAttack: e.ammo ? (e.ammoPerAttack ?? 1) * shots : 0, pellets: e.pellets ?? 1, ticsPerAttack: e.heldCycle };
  };
  return { bal, wadBal, g, wname, engineOf };
}
// the weapons that suit a monster and where the advice comes from: the WAD's balance or the Doom II defaults
const monsterAdvice = (bal, wadBal, wname, sprite) => ({
  use: (bal.monsters[sprite]?.use ?? []).map(u => ({ weapon: u.weapon, name: wname(u.weapon), why: u.why })),
  advice: wadBal.monsters?.[sprite]?.use ? 'wad' : 'doom2',
});

// map weapons (BL22 AC13): the reference for the map's WAD (the first folder of the map path): weapons with their engine
// numbers, ammo worth and caps, and the monsters map/things.json places with advice. No runs, no PB, no trace.
function mapWeapons(mapPath, o) {
  const { runsDir } = getConfig();
  const parts = mapPath.split(/[\\/]+/).filter(Boolean);
  const dir = join(runsDir, ...parts);
  const tp = join(dir, 'map', 'things.json'), mp = join(dir, 'map', 'map.json');
  if (!existsSync(tp)) fail(`no map data for ${mapPath} (no ${tp})`);
  const raw = JSON.parse(readFileSync(tp, 'utf8'));
  const placed = Array.isArray(raw) ? raw : raw.things ?? [];
  const cl = existsSync(mp) ? JSON.parse(readFileSync(mp, 'utf8')).complevel : null;
  const { bal, wadBal, g, wname, engineOf } = weaponReference(runsDir, parts[0], cl == null || cl === '' ? null : Number(cl));
  const weapons = Object.keys(bal.weapons).map(Number).sort((a, b) => a - b)
    .map(w => ({ weapon: w, name: wname(w), ammoType: bal.weapons[w].ammo ?? null, engine: engineOf(w) }));
  const counts = new Map();
  let noSprite = 0;
  for (const t of placed) {
    if (t.category !== 'monster' || t.spawns === false) continue;
    const sprite = t.sprite;
    if (!sprite) { noSprite++; continue; }
    const c = counts.get(sprite) ?? { n: 0, name: String(t.name ?? sprite).toLowerCase() };
    c.n++; counts.set(sprite, c);
  }
  const monsters = [...counts].filter(([sp]) => !bal.monsters[sp]?.ignore)
    .sort((x, y) => y[1].n - x[1].n || x[0].localeCompare(y[0]))
    .map(([sprite, c]) => {
      const m = bal.monsters[sprite] ?? {};
      return { sprite, name: m.name ?? c.name, count: c.n, health: g?.health[sprite] ?? m.health ?? null, ...monsterAdvice(bal, wadBal, wname, sprite) };
    });
  const data = { rows: weapons, gameData: g?.source ?? null, ammo: bal.ammo, monsters, notes: [...(bal.notes ?? []),
    ...(noSprite ? [`${noSprite} placed monster${noSprite === 1 ? ' has' : 's have'} no sprite in things.json: rerun prepare-map for this map`] : [])] };
  const dash = v => (v == null ? '-' : String(v));
  const wtxt = weapons.map(w => ({ weapon: w.name, ammo: w.ammoType ? bal.ammo[w.ammoType]?.name ?? w.ammoType : '-',
    shots: dash(w.engine?.shots), pellets: dash(w.engine?.pellets), 'ammo used': w.engine ? (w.engine.ammo ? w.engine.ammoPerAttack : '-') : '-',
    'engine tics': dash(w.engine?.ticsPerAttack) }));
  const atxt = Object.entries(bal.ammo).map(([k, a]) => ({ ammo: a.name ?? k, worth: dash(a.worth), max: dash(a.max) }));
  const markDoom2 = g && g.source !== 'doom2';
  const mtxt = monsters.map(m => ({ monster: m.name, health: dash(m.health), count: m.count,
    use: m.use.map(u => `${u.name}: ${u.why}`).join(' | ') + (markDoom2 && m.advice === 'doom2' && m.use.length ? ' [Doom II advice]' : '') }));
  const NL = String.fromCharCode(10);
  if (o.json) { console.log(JSON.stringify(data, null, 2)); return; }
  if (o.csv) { process.stdout.write(toCsv(wtxt, ['weapon', 'ammo', 'shots', 'pellets', 'ammo used', 'engine tics'])); return; }
  console.log(`${mapPath}: weapons from ${g ? `the ${g.source} game data (one weapon cycle, every shot in it)` : 'the balance (no game data)'}; ammo worth: bullet-equivalents` + NL +
    table(wtxt, ['weapon', 'ammo', 'shots', 'pellets', 'ammo used', 'engine tics']) + NL + NL + table(atxt, ['ammo', 'worth', 'max']) + NL + NL +
    'monsters on the map' + NL + table(mtxt, ['monster', 'health', 'count', 'use']) +
    (data.notes.length ? NL + NL + data.notes.map(n => `note: ${n}`).join(NL) : ''));
}

// map regions (BL22 AC5): the region listing from map/region-map.json alone: no runs, no PB, no index.csv
function mapRegions(mapPath, o) {
  const dir = join(getConfig().runsDir, ...mapPath.split(/[\\/]+/).filter(Boolean));
  const rmPath = join(dir, 'map', 'region-map.json');
  if (!existsSync(rmPath)) fail('no regions for this map: run node scripts/regions.mjs <map path> first');
  const rm = JSON.parse(readFileSync(rmPath, 'utf8'));
  const groups = (rm.regionGroups ?? []).map(g => ({ name: g.name, regions: g.regions.map(id => (rm.regions.find(r => r.id === id)?.name ?? id)) }));
  const rows = rm.regions.map(r => ({ id: r.id, name: r.name,
    group: (rm.regionGroups ?? []).find(g => g.regions.includes(r.id))?.name ?? '',
    sectors: (r.sectors ?? []).length, monsters: r.monsters ?? 0 }));
  if (o.json) console.log(JSON.stringify({ rows, groups }, null, 2));
  else if (o.csv) process.stdout.write(toCsv(rows, ['id', 'name', 'group', 'sectors', 'monsters']));
  else console.log(table(rows.map(r => ({ region: r.name, group: r.group, sectors: r.sectors, monsters: r.monsters })), ['region', 'group', 'sectors', 'monsters']));
}

// the map's placed pickups (items, counts) from map/things.json, sectors.json and region-map.json; fails without them
// (map pickups, BL25 AC2, and stats pickups, AC4)
function loadPlaced(mapPath) {
  const dir = join(getConfig().runsDir, ...mapPath.split(/[\\/]+/).filter(Boolean));
  const tp = join(dir, 'map', 'things.json'), rmPath = join(dir, 'map', 'region-map.json'), sp = join(dir, 'map', 'sectors.json');
  if (!existsSync(tp)) fail(`no map data for ${mapPath} (no ${tp})`);
  if (!existsSync(rmPath)) fail('no regions for this map: run node scripts/regions.mjs <map path> first');
  const raw = JSON.parse(readFileSync(tp, 'utf8'));
  const rm = JSON.parse(readFileSync(rmPath, 'utf8'));
  const rname = new Map((rm.regions ?? []).map(r => [r.id, r.name]));
  const regionOfSector = s => (rm.sectorRegions?.[s] ?? []).map(id => rname.get(id) ?? id).join(' / ') || null;
  let secrets = new Set();
  if (existsSync(sp)) {
    const sj = JSON.parse(readFileSync(sp, 'utf8'));
    secrets = new Set((Array.isArray(sj) ? sj : sj.sectors ?? []).filter(s => s.secret).map(s => s.id));
  }
  const placed = placedPickups(Array.isArray(raw) ? raw : raw.things ?? [], regionOfSector, secrets);
  // BL24 AC15, AC22: region = the id when the sector is in exactly one region (null for none or two), regionName = the name
  // (joined with ' / ' for two), regions = the ids; the ids come from sectorRegions, never looked up by name
  const sectorOf = new Map((Array.isArray(raw) ? raw : raw.things ?? []).map(t => [t.id, t.sector]));
  const items = placed.items.map(({ region, secret, ...i }) => {
    const regs = rm.sectorRegions?.[sectorOf.get(i.id)] ?? [];
    return { ...i, region: regs.length === 1 ? regs[0] : null, regionName: region, regions: regs, secret };
  });
  // a count row groups by name; its region is the id its items share, else null
  const counts = placed.counts.map(({ region, kind, ...c }) => {
    const ids = new Set(items.filter(i => i.regionName === region && i.kind === kind).map(i => i.region));
    return { region: ids.size === 1 ? [...ids][0] : null, regionName: region, kind, ...c };
  });
  return { items, counts };
}

function mapPickups(mapPath, o) {
  const { items, counts } = loadPlaced(mapPath);
  const rows = counts.map(c => ({ region: c.regionName ?? '-', kind: c.kind, count: c.count, secret: c.secret }));
  if (o.json) console.log(JSON.stringify({ rows: counts, items }, null, 2));
  else if (o.csv) process.stdout.write(toCsv(counts, ['region', 'regionName', 'kind', 'count', 'secret']));
  else console.log(table(rows, ['region', 'kind', 'count', 'secret']));
}

// routes build (BL23 AC5): the catalogue routes of fights.json from every owner's runs and attempts, one category or all
function routesBuild(mapPath, o, catGiven) {
  const L0 = load(mapPath, '');
  const { dir, lines } = L0;
  const index = parseCsv(readFileSync(join(dir, 'index.csv'), 'utf8'));
  const owners = ['', ...L0.owners()];
  // the categories to build, in view-code order: the intended codes of every owner's index rows and attempts files (a UV Max
  // run that also counts for UV Speed does not make a UV Speed catalogue); each is then loaded with its view's runs
  const rows = index.map(r => ({ error: r.error ?? '', owner: '', intended: r.intended, finished: 'false' }));
  for (const who of owners) {
    const af = join(dir, ...attemptsFile(who).split('/'));
    if (existsSync(af)) for (const a of parseCsv(readFileSync(af, 'utf8'))) rows.push({ error: '', owner: '', intended: a.intended, finished: 'false' });
  }
  const unitsOf = r => {
    const us = milestoneUnits(routeMilestones(r.tl, lines), { within: 70 })
      .map(u => ({ key: [...u.ids].sort().join('+'), tic: u.start, end: u.end }));
    if (r.kind === 'attempt' && us.length && r.endTic - us.at(-1).end < 70) us.pop();
    return us;
  };
  const groups = [];
  for (const code of mapViews(rows, '')) {
    if (catGiven && code !== o.cat) continue;
    const L = load(mapPath, code);
    const runs = owners.flatMap(who => {
      const w = L.ownerRuns(who);
      return [...w.runs, ...w.attempts()].map(r => ({ name: r.name, end: r.end, units: unitsOf(r), owner: who }));
    });
    if (runs.length) groups.push({ cat: code, runs });
  }
  if (!groups.length) fail(catGiven ? `no processed runs for category '${o.cat}' in ${mapPath}` : `no processed runs for ${mapPath} to build routes from`);
  const file = join(dir, 'fights.json');
  let before = { map: mapPath, fights: [], routes: [] };
  if (existsSync(file)) {
    try { before = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { fail(`${file}: not valid JSON (${e.message})`); }
  }
  const { doc, categories, unnamed, numbered } = buildCatalogue(before, groups, { milestoneName: k => before.milestones?.[k] });
  const written = !existsSync(file) || JSON.stringify(doc) !== JSON.stringify(before);
  if (written) writeFileSync(file, JSON.stringify(doc, null, 2) + String.fromCharCode(10));
  const named = categories.map(c => ({ cat: c.cat, name: CATEGORIES[c.cat]?.name ?? c.cat, added: c.added, removed: c.removed, kept: c.kept, changed: c.changed, routes: c.routes }));
  if (o.json) { console.log(JSON.stringify({ map: mapPath, file, written, categories: named, ...(unnamed.length ? { unnamedUnits: unnamed } : {}), ...(numbered.length ? { numberedRoutes: numbered } : {}) }, null, 2)); return; }
  const text = named.map(c => (!c.added.length && !c.removed.length && !c.changed.length
    ? `routes ${c.name} [${c.cat}]: unchanged (${c.routes} route${c.routes === 1 ? '' : 's'})`
    : `routes ${c.name} [${c.cat}]: ${c.added.length} added, ${c.removed.length} removed, ${c.kept.length} kept, ${c.changed.length} changed`));
  if (written) text.push(`wrote ${file}`);
  if (unnamed.length) text.push(unnamedUnitsText(unnamed));
  if (numbered.length) text.push(numberedRoutesText(numbered));
  console.log(text.join(String.fromCharCode(10)));
}

function main() {
  let parsed;
  try {
    parsed = parseArgs({ allowPositionals: true, options: {
      cat: { type: 'string', default: '' }, json: { type: 'boolean' }, csv: { type: 'boolean' }, all: { type: 'boolean' },
      n: { type: 'string', default: '5' }, things: { type: 'string' }, from: { type: 'string', default: 'start' }, to: { type: 'string' },
      by: { type: 'string', default: 'milestones' }, propose: { type: 'boolean' }, build: { type: 'boolean' }, describe: { type: 'boolean' }, write: { type: 'boolean' }, route: { type: 'string' },
      owner: { type: 'string', default: '' }, match: { type: 'string' },
      weapons: { type: 'boolean' }, 'min-kills': { type: 'string', default: '0' }, finished: { type: 'boolean' }, detail: { type: 'boolean' },
    }, tokens: true });
  } catch (e) { usage(e.message); }
  const { values: o, positionals: [mapPath, first, ...rest] } = parsed;
  if (!mapPath || !first) usage('');
  if (MOVED[first] && !GROUPS[first]) usage(`${first} moved: query.mjs <map> ${MOVED[first]}`);
  if (!GROUPS[first]) usage(`unknown command: ${first} (groups: ${Object.keys(GROUPS).join(', ')})`);
  const group = first;
  const [name, ...args] = rest;
  const groupCommands = Object.keys(GROUPS[group]);
  if (!name) usage(`${group} needs a command: ${groupCommands.join(', ')}`);
  if (!GROUPS[group][name]) usage(`unknown command: ${group} ${name} (${group} commands: ${groupCommands.join(', ')})`);
  const command = GROUPS[group][name];
  if (command === 'herding' || command === 'groups' || command === 'weapons') {
    if (group === 'stats' && args.length) usage(`stats ${name} takes no run: for one run use run ${name} <run>`);
    if (group === 'run' && !args.length) usage(`run ${name} needs a run: for every run use stats ${name}`);
  }
  if (group === 'routes' && command === 'fights' && !o.propose) usage(`routes fights drafts the catalogue: add --propose [<run>] [--write] [--route R]; the fights with their PB spans are query.mjs ${mapPath} stats fights`);
  if (group === 'stats' && command === 'fights' && (o.propose || o.write)) usage(`stats fights shows the PB view; drafting is query.mjs ${mapPath} routes fights --propose [<run>] [--write] [--route R]`);
  // BL24: an option the command does not take is a usage error, before any data is read
  const key = `${group} ${name}`;
  const takes = OPTIONS[key];
  for (const t of parsed.tokens) {
    if (t.kind !== 'option' || t.name === 'json' || t.name === 'csv' || takes.includes(t.name)) continue;
    const why = t.name === 'owner' ? `: ${OWNER_REASON[key] ?? 'a run is named <player>/<run>'}`
      : OPTION_REASON[key]?.[t.name] ? `: ${OPTION_REASON[key][t.name]}` : '';
    usage(`${key} takes no --${t.name}${why}`);
  }
  if (o.json && o.csv) usage('--json and --csv cannot be combined: pick one');
  // --owner (BL19 AC10, AC13): a player's aggregates; per-run commands take <player>/<run> instead
  if (o.owner) {
    if (!/^[a-z0-9-]+$/.test(o.owner)) usage('--owner: a player name [a-z0-9-]+ (a folder under others/)');
    if (key === 'stats fights' && !o.build) usage('--owner: stats fights takes it only with --build (the player\'s fight data)');
    if (key === 'routes list' && o.match !== undefined) usage('routes --owner and --match cannot be combined: --match names its run (<player>/<run>)');
  }
  if (command === 'routes-build') {
    if (args.length) usage('routes build takes no run: it builds from every run');
    return routesBuild(mapPath, o, process.argv.some(a => a === '--cat' || a.startsWith('--cat=')));
  }
  if (command === 'map-brief') return brief(mapPath, o, 'map');
  if (command === 'stats-brief') return brief(mapPath, o, 'stats');
  if (command === 'map-regions') return mapRegions(mapPath, o);
  if (command === 'map-weapons') return mapWeapons(mapPath, o);
  if (command === 'map-pickups') return mapPickups(mapPath, o);
  const placedForStats = command === 'stats-pickups' ? loadPlaced(mapPath) : null;
  const L = load(mapPath, o.cat, { detail: o.detail, owner: o.owner, listOnly: command === 'runs' });
  const { runs, attempts: loadAttempts, eachAttempt, things, pbRun, regions, dir, lines, wad } = L;
  // attempts as runs (user, 2026-12-05): a run that ends in a death or reset; none with --finished
  const attempts = () => (o.finished ? [] : loadAttempts());
  const all = () => [...runs, ...attempts()];
  // a bare name is the user's run (pick); '<player>/<run>' is that player's (resolveOwned, BL19 AC14). A player's run
  // adds their things to the names (their sprites pair with their own kill rows)
  const namedOwners = new Set(), namedEvents = [];
  const pickAny = name => {
    if (name === undefined || !String(name).includes('/')) return pick(runs, pbRun, name, attempts);
    const r = resolveOwned(L, name, { finishedOnly: o.finished });
    if (!namedOwners.has(r.owner)) {
      namedOwners.add(r.owner);
      namedEvents.push(...L.ownerRuns(r.owner).runs.flatMap(x => x.events));   // every named owner's things, not just the newest's
      names = thingNamer({ things, events: [...runs.flatMap(x => x.events), ...namedEvents] });
    }
    return r;
  };
  // the user's runs and attempts with their unit keys: a player's route reference is the user's run when the user ran it
  const userRuns = () => [...runs, ...[...loadAttempts()].sort((a, b) => a.endTic - b.endTic)]
    .map(r => ({ name: r.stem, units: unitsOf(r).map(u => u.key) }));
  // a route's reference (fights --propose): the user's run when the user ran that route, else the player's run, qualified
  const referenceFor = r => (r.owner ? referenceOf({ name: r.name, owner: r.owner, units: unitsOf(r).map(u => u.key) }, userRuns()) : r.name);
  // a command with no run to show (no PB of the user's): the note, exit 0; JSON carries the note with the empty result
  const noPb = (command, empty) => {
    const note = command === 'regions' && !o.owner
      ? 'no PB of yours in this category: regions is map-level: it needs your PB here'
      : (o.owner ? `no finished run of ${o.owner} in this category: ${command} has nothing to show`
        : `no PB of yours in this category: ${command} has nothing to show; for a player's use --owner <player>`);
    if (o.json) console.log(JSON.stringify({ note, ...empty }, null, 2));
    else console.log(note);
  };
  const needRegions = () => { if (!regions) fail('no regions for this map: run node scripts/regions.mjs <map path> first'); };
  // the region name where run r is at tic (without regions the field is left out)
  const regionOf = (r, tic) => regions.name(r.regionAtTic.get(tic) ?? null);
  // a run's region visits by region name (fights: pause splits and piece boundaries); [] without regions
  const visitsOf = r => (regions ? regionRoute(r.regionByTic).map(v => ({ region: regions.name(v.region), enter: v.enter })) : []);
  const withRegion = (obj, r, tic) => { if (!regions) return obj; const id = r.regionAtTic.get(tic) ?? null; return { ...obj, region: id, regionName: regions.name(id) }; };
  // a run's order of milestone units (weapons count; under 2 s apart = one unit). An attempt's last unit, reached less
  // than 2 s before it ended, may be incomplete (the next milestone could have joined it): it is left out
  const WITHIN = 70;
  const unitsOf = (r, keepLast = false) => {
    const us = milestoneUnits(routeMilestones(r.tl, lines), { within: WITHIN })
      .map(u => ({ key: [...u.ids].sort().join('+'), tic: u.start, end: u.end }));
    if (!keepLast && r.kind === 'attempt' && us.length && r.endTic - us.at(-1).end < WITHIN) us.pop();
    return us;
  };
  // the routes fights.json declares for this category (a route's cat, default none = UV Speed), or with --route the one route (any category)
  // and the fights it uses (BL23 AC11)
  const routeScope = all_ => {
    if (o.route === undefined) {
      const d = { ...all_, routes: (all_.routes ?? []).filter(r => (r.cat ?? '') === o.cat) };
      if (!d.routes.length) fail(`fights.json has no routes for category ${o.cat}`);
      return d;
    }
    try { return limitToRoute(all_, pickRoute(catalogueRoutes(all_), o.route).id); } catch (e) { return fail(e.message); }
  };
  // stats sections --route (BL23 AC14): the stretches between the route's units against its reference run
  const sectionsOnRoute = () => {
    const doc = readFights(dir) ?? fail(`no fights.json for ${mapPath}: make one with node scripts/query.mjs ${mapPath} routes fights --propose --write`);
    let route;
    try { route = pickRoute(catalogueRoutes(doc), o.route); } catch (e) { return fail(e.message); }
    const runsIn = all().map(r => ({ name: r.name, kind: r.kind, end: r.end, endTic: r.endTic, timeTics: r.timeTics, pb: r.pb || r === pbRun, events: r.events, units: unitsOf(r) }));
    const res = route.noUnits ? null : routeSections(route, runsIn, { all: o.all });
    if (!res) {
      const note = `no run of ${o.owner || 'yours'} on route ${route.id}: sections has nothing to show`;
      if (o.json) console.log(JSON.stringify({ note, rows: [] }, null, 2)); else console.log(note);
      return;
    }
    const { reference, sections, total } = res;
    const named = route.name !== route.id ? ` "${route.name}"` : '';
    const how = reference.pb ? 'PB' : reference.kind === 'run' ? 'finished run, not a PB' : 'attempt, not a PB';
    const head = `route ${route.id}${named} (${route.finished ? 'finished' : 'unfinished'}): reference ${reference.name} (${how})`;
    const kills = s => `${s.pbKills ?? '-'}/${s.bestKills ?? '-'}`;
    const rows = sections.map(s => ({ ...s, pbS: sec(s.pbTics), refS: sec(s.pbTics), bestS: sec(s.bestTics), medianS: sec(s.medianTics), lossS: sec(s.pbLossTics),
      'kills pb/best': kills(s), 'kills ref/best': kills(s) }));
    const cols = reference.pb ? ['from', 'to', 'runs', 'pbS', 'bestS', 'bestRun', 'kills pb/best', 'medianS', 'lossS', 'deaths', 'resets']
      : ['from', 'to', 'runs', 'refS', 'bestS', 'bestRun', 'kills ref/best', 'medianS', 'deaths', 'resets'];
    const totalLine = reference.pb ? `PB ${sec(total.referenceTics)}  sum of best ${sec(total.sumOfBestTics)}  loss ${sec(total.lossTics)}`
      : `reference ${sec(total.referenceTics)}  sum of best ${sec(total.sumOfBestTics)}  (no loss: the reference is not a PB)`;
    const NL = String.fromCharCode(10);
    out({ rows: sections, route: { id: route.id, name: route.name, finished: route.finished, furthest: route.furthest }, reference, total }, rows, cols,
      head + NL + table(rows, cols) + NL + totalLine + NL + 'runs include attempts (--finished: finished runs only); a best may do less ' +
      'work than the PB (see the kills): judge comparability case by case');
  };
  const rc = regions ? ['region', 'regionName'] : [];
  // any owner's finished run in the category (a zero-user map still answers; BL19 AC13)
  if (command !== 'map-attempts' && command !== 'stats-pickups' && command !== 'stats-ammo' && command !== 'routes-deaths' && !L.hasRuns()) fail(`no finished runs for category '${o.cat}' in ${mapPath}`);
  // things by name (things.json, DEHACKED renames included; sprites paired with types by the runs' kill/pickup rows)
  let names = thingNamer({ things, events: runs.flatMap(r => r.events) });

  const out = (data, rows, cols, text) => {
    if (o.json) console.log(JSON.stringify(data, null, 2));
    else if (o.csv) process.stdout.write(toCsv(rows, cols));
    else if (text != null) console.log(text);
    else console.log(table(rows, cols));
  };
  // text shows the region's name where CSV and JSON have id and name (BL24 AC15): the table for callers that pass no text
  // a milestone's catalogue name (fights.json milestones; its id when unnamed): the wording routes list uses
  const fp = join(dir, 'fights.json'); let msDoc; const msNames = () => (msDoc ??= (existsSync(fp) ? JSON.parse(readFileSync(fp, 'utf8')).milestones ?? {} : {}));
  const mname = id => (id === 'start' || id === 'end' ? id : msNames()[id] ?? id);
  const nameTable = (rows, cols) => table(rows.map(r => ('regionName' in r ? { ...r, region: r.regionName } : r)), cols.filter(c => c !== 'regionName'));
  switch (command) {
    case 'runs': {
      const data = all().map(r => ({ name: r.name, time: r.time, timeTics: r.timeTics, end: r.end, milestones: r.count, pb: r.pb }));
      out({ rows: data }, data, ['name', 'time', 'timeTics', 'end', 'milestones', 'pb']);
      break;
    }
    case 'map-attempts': {
      // the category's attempts.csv rows (the owner's file), each with whether a kept trace exists (no fights.json, PB or regions)
      const af = join(dir, ...attemptsFile(o.owner).split('/'));
      const attDir = o.owner ? join(dir, 'attempts', o.owner) : join(dir, 'attempts');
      const rows = (existsSync(af) ? parseCsv(readFileSync(af, 'utf8')) : []).filter(x => x.intended === o.cat);
      const data = rows.map(x => ({ ...x, file: qualify(o.owner, x.file),
        trace: existsSync(join(attDir, `${stem(x.file).toLowerCase()}${o.detail ? '.detail' : ''}.csv.gz`)) }));
      if (!data.length) {
        const note = existsSync(af) ? `no attempts in category '${o.cat}'` : `no attempts file for ${o.owner || 'you'} on this map`;
        if (o.json) console.log(JSON.stringify({ note, rows: [] }, null, 2)); else console.log(note);
        break;
      }
      out({ rows: data }, data.map(a => ({ ...a, killer: a.killer ?? '', trace: a.trace ? 'yes' : 'no' })), ['file', 'endTime', 'cause', 'killer', 'trace']);
      break;
    }
    case 'routes-deaths': {
      needRegions();
      const doc = readFights(dir);
      let cat;
      if (o.route !== undefined) { try { cat = [pickRoute(catalogueRoutes(doc), o.route)]; } catch (e) { return fail(e.message); } }
      else cat = catalogueRoutes(doc, o.cat);
      if (!cat.length) {
        const note = `no routes catalogue for ${CATEGORIES[o.cat]?.name ?? o.cat} [${o.cat}] in ${mapPath}: build it with node scripts/query.mjs ${mapPath} routes build (node scripts/category.mjs update ${mapPath} builds it too)`;
        if (o.json) console.log(JSON.stringify({ note, rows: [] }, null, 2)); else console.log(note);
        break;
      }
      const lower = new Map(loadAttempts().map(r => [stem(r.file).toLowerCase(), r]));
      const attRows = existsSync(join(dir, ...attemptsFile(o.owner).split('/'))) ? parseCsv(readFileSync(join(dir, ...attemptsFile(o.owner).split('/')), 'utf8')) : [];
      const att = attRows
        .map(a => ({ a, r: lower.get(stem(a.file).toLowerCase()) })).filter(x => x.r)
        .map(({ a, r }) => ({ ...a, name: r.name, units: unitsOf(r).map(u => u.key) }));
      const fin = runs.map(r => ({ name: r.name, units: unitsOf(r).map(u => u.key) }));
      const res = routeDeaths(cat, fin, att, (sector, x, y) => regions.at({ sector, x, y }));
      const total = routeDeathsTotal(cat, fin, att);
      const rows = res.map(x => ({ route: x.name, id: x.id, finished: x.finished, attempts: x.attempts, finishRate: x.finishRate,
        deaths: x.deaths, resets: x.resets, topRegion: x.topRegion ?? null, topRegionName: x.topRegion == null ? null : regions.name(x.topRegion), topKiller: x.topKiller == null ? null : names.sprite(x.topKiller),
        _noRegion: x.topRegion == null && x.topRegionDeaths > 0 }));
      const cols = ['route', 'id', 'finished', 'attempts', 'finishRate', 'deaths', 'resets', 'topRegion', 'topRegionName', 'topKiller'];
      const data = rows.map(({ _noRegion, ...x }) => x);
      const txt = rows.map(x => ({ ...x, finishRate: x.finishRate == null ? '-' : `${Math.round(100 * x.finishRate)}%`,
        topRegion: x.topRegionName ?? (x._noRegion ? '(no region)' : '-'), topRegionName: x.topRegionName ?? '-', topKiller: x.topKiller ?? '-' }));
      const totalRow = { route: 'total', id: '', finished: total.finished, attempts: total.attempts,
        finishRate: total.finishRate == null ? '-' : `${Math.round(100 * total.finishRate)}%`, deaths: total.deaths, resets: total.resets, topRegion: '-', topRegionName: '-', topKiller: '-' };
      out({ rows: data, total }, data, cols, `${res.length} route${res.length === 1 ? '' : 's'} of ${o.owner || 'yours'}: finish rate = finished / (finished + attempts); ` +
        'an attempt counts on every route its units so far match' + String.fromCharCode(10) + table([...txt, totalRow], cols.filter(c => c !== 'topRegionName')) +
        String.fromCharCode(10) + 'note: route rows are not additive: an attempt on several routes is in each row and once in the total' +
        (attRows.length > att.length ? String.fromCharCode(10) + `note: ${attRows.length - att.length} of ${attRows.length} attempts have no kept trace and are not counted` : ''));
      break;
    }
    case 'milestones': {
      const r = pickAny(args[0]);
      const data = r.milestones.map(m => withRegion(m, r, m.tic));
      const named = Object.keys(msNames()).length > 0;   // a map with no milestone names has no name column
      const rows = data.map(m => ({ ...m, ...(named ? { name: msNames()[m.id] ?? null } : {}), time: formatTics(m.tic) }));
      { const cols = ['tic', 'time', 'id', ...(named ? ['name'] : []), ...rc, 'label']; out({ rows: named ? rows.map(({ time, ...m }) => m) : data }, rows, cols, nameTable(rows, cols)); }
      break;
    }
    case 'compare': {
      const a = pickAny(args[0]), b = pickAny(args[1]);
      if (o.by !== 'milestones' && o.by !== 'regions') fail(`--by must be regions or milestones (got ${o.by})`);
      if (o.by === 'regions') {
        needRegions();
        // both region routes (visits and items) lined up step by step
        const asRun = r => ({ name: r.name, milestones: routeIds(routeWithItems(r.regionByTic, r.events)) });
        const cmp = asFarAsBoth(compareRuns(asRun(a), asRun(b)), a, b);
        // kills, damage taken and ammo spent in each stretch, for both runs
        const rowsOf = new Map([a, b].map(r => [r.name, ammoRows(r)]));
        const totals = (r, side) => {
          const rows = rowsOf.get(r.name);
          return { ...side, ...stretchTotals(r.events, side.startTic, side.endTic),
            ammoSpent: rows ? ammoStretch(rows, side.startTic, side.endTic).spent : null };
        };
        const short = ammoLabels(a.wad).short, long = ammoLabels(a.wad).long;
        const c = { ...cmp, segments: cmp.segments.map(s => ({ ...s, a: totals(a, s.a), b: totals(b, s.b) })) };
        const nm = id => {
          if (id === 'start' || id === 'end') return id;
          if (String(id).startsWith('got:')) return 'got ' + String(id).slice(4);
          const [r, k] = String(id).split('#'); return (regions.name(r) ?? r) + (k ? ` (${k})` : '');
        };
        const rows = c.segments.map(s => ({ step: `${nm(s.from)} -> ${nm(s.to)}`, [a.name]: sec(s.a.tics), [b.name]: sec(s.b.tics),
          delta: sec(s.deltaTics), gap: sec(s.cumulativeTics), 'a ammo': spentCell(s.a.ammoSpent, short), 'b ammo': spentCell(s.b.ammoSpent, short),
          'a kills': s.a.kills, 'b kills': s.b.kills, 'a dmg': s.a.damage, 'b dmg': s.b.damage,
          via: s.kind === 'route' ? `${s.a.ids.map(nm).join(' > ') || '-'} | ${s.b.ids.map(nm).join(' > ') || '-'}` : '' }));
        const cols = ['step', a.name, b.name, 'delta', 'gap', 'a ammo', 'b ammo', 'a kills', 'b kills', 'a dmg', 'b dmg', 'via'];
        out({ rows: c.segments, ...Object.fromEntries(Object.entries(c).filter(([k]) => k !== 'segments')) }, rows, cols, `${a.name} vs ${b.name} by region (delta, gap = ${b.name} - ${a.name}; via: where the routes differ)` +
          String.fromCharCode(10) + `a = ${a.name}, b = ${b.name}; kills, dmg (damage taken) and ammo = spent (` +
          AMMO_TYPES.map(k => `${short[k]} ${long[k]}`).join(', ') + ') per stretch' +
          String.fromCharCode(10) + table(rows, cols) + String.fromCharCode(10) + `end: ${a.name} ${a.time}, ${b.name} ${b.time}`);
        break;
      }
      const c = asFarAsBoth(compareRuns(a, b), a, b);
      // CSV and JSON keep the milestone ids and add the names; the text shows the names (the BL24 id and name rule)
      const rows = c.segments.map(s => ({ kind: s.kind, from: s.from, to: s.to, fromName: mname(s.from), toName: mname(s.to), [a.name]: sec(s.a.tics), [b.name]: sec(s.b.tics),
        delta: sec(s.deltaTics), cumulative: sec(s.cumulativeTics), route: s.kind === 'route' ? `${s.a.ids.join(' ')} | ${s.b.ids.join(' ')}` : '',
        routeNames: s.kind === 'route' ? `${s.a.ids.map(mname).join(' > ')} | ${s.b.ids.map(mname).join(' > ')}` : '' }));
      const cols = ['kind', 'from', 'to', 'fromName', 'toName', a.name, b.name, 'delta', 'cumulative', 'route', 'routeNames'];
      const textRows = rows.map(r => ({ ...r, from: r.fromName, to: r.toName, route: r.routeNames }));
      const textCols = cols.filter(k => !['fromName', 'toName', 'routeNames'].includes(k));
      out({ rows: c.segments.map(s => ({ ...s, fromName: mname(s.from), toName: mname(s.to) })), a: { name: a.name }, b: { name: b.name }, ...Object.fromEntries(Object.entries(c).filter(([k]) => k !== 'segments')) }, rows, cols, `${a.name} vs ${b.name} (delta = ${b.name} - ${a.name})\n${table(textRows, textCols)}\n` +
        `total ${sec(c.total.aTics)} vs ${sec(c.total.bTics)}  delta ${sec(c.total.deltaTics)}`);
      break;
    }
    case 'sections': {
      if (o.route !== undefined) { sectionsOnRoute(); break; }
      if (!pbRun) { noPb('sections', { rows: [] }); break; }
      // every run, attempts included: an attempt has a time for each stretch it completed; the stretch it ended in (from its
      // last milestone, on the PB's route when one is) counts its death or reset
      const everyRun = all();
      const t0 = sectionTable(everyRun, pbRun.name);
      const endedIn = new Map();
      for (const r of everyRun) {
        if (r.kind !== 'attempt') continue;
        const last = r.milestones.at(-1)?.id ?? 'start';
        const cands = t0.sections.filter(s => s.from === last);
        const s = cands.find(x => x.onPbRoute) ?? cands[0];
        if (!s) continue;
        const k = `${s.from}>${s.to}`;
        const e = endedIn.get(k) ?? { deaths: 0, resets: 0 };
        if (r.end === 'death') e.deaths++; else e.resets++;
        endedIn.set(k, e);
      }
      // the kills behind a time (user, 2026-12-05: whether two stretches did the same work is judged case by case): kills
      // between the two milestones, for the PB and the best run
      const byName = new Map(everyRun.map(r => [r.name, r]));
      const stretchKills = (r, from, to) => {
        const m = [{ id: 'start', tic: 0 }, ...(r?.milestones ?? [])];
        const i = m.findIndex(x => x.id === from);
        if (i < 0 || m[i + 1]?.id !== to) return null;
        return r.events.filter(e => e.type === 'kill' && e.tic >= m[i].tic && e.tic < m[i + 1].tic).length;
      };
      const t = { ...t0, sections: t0.sections.map(s => ({ ...s, ...(endedIn.get(`${s.from}>${s.to}`) ?? { deaths: 0, resets: 0 }),
        pbKills: stretchKills(pbRun, s.from, s.to), bestKills: stretchKills(byName.get(s.bestRun), s.from, s.to) })) };
      const list = o.all ? t.sections : t.sections.filter(s => s.onPbRoute);
      const rows = list.map(s => ({ ...s, pbS: sec(s.pbTics), bestS: sec(s.bestTics), medianS: sec(s.medianTics), lossS: sec(s.pbLossTics),
        'kills pb/best': `${s.pbKills ?? '-'}/${s.bestKills ?? '-'}` }));
      const cols = ['from', 'to', 'runs', 'pbS', 'bestS', 'bestRun', 'kills pb/best', 'medianS', 'lossS', 'deaths', 'resets'];
      out({ rows: t.sections, pbRoute: t.pbRoute }, rows, cols, `${table(rows, cols)}\nPB ${sec(t.pbRoute.pbTics)}  sum of best ${sec(t.pbRoute.sumOfBestTics)}  ` +
        `loss ${sec(t.pbRoute.lossTics)}` + String.fromCharCode(10) + 'runs include attempts (--finished: finished runs only); a best may do less ' +
        'work than the PB (see the kills): judge comparability case by case');
      break;
    }
    case 'routes-regions': {
      if (!pbRun) { noPb('routes regions', { rows: [], blocks: [] }); break; }
      needRegions();
      // named regions only (unnamed ones are section:N) unless --all: small unnamed sections would split every route
      const only = o.all ? null : new Set(regions.list.map(r => r.id).filter(id => !String(id).startsWith('section:')));
      const g = regionRouteGroups(runs, pbRun.name, { only });
      // a repeat visit's id is region#k: the region's name, then #k
      const nm = id => {
        if (String(id).startsWith('got:')) return 'got ' + String(id).slice(4);
        const [r, k] = String(id).split('#'); return (regions.name(r) ?? r) + (k ? ` #${k}` : '');
      };
      const rows = g.routes.map((x, i) => ({ route: `route ${i + 1}`, runs: x.runs.length, best: sec(x.bestTics), sumOfBest: sec(x.sumOfBestTics),
        fastest: x.runs[0], members: x.runs.map(n => n.replace(/^.*-/, '')).join(' ') }));
      const brows = g.blocks.flatMap(b => b.variants.map(v => ({ block: `${nm(b.from) ?? b.from} -> ${nm(b.to) ?? b.to}`, pb: v.pb ? '*' : '',
        best: sec(v.bestTics), median: sec(v.medianTics), runs: v.runs.length, via: v.ids.map(nm).join(' > ') })));
      const NL = String.fromCharCode(10);
      out({ rows: g.routes, blocks: g.blocks }, rows, ['route', 'runs', 'best', 'sumOfBest', 'fastest', 'members'],
        `${g.routes.length} region routes over ${runs.length} runs (${o.all ? 'every region' : 'named regions only; --all for every region'}); full routes in --json` + NL +
        table(rows, ['route', 'runs', 'best', 'sumOfBest', 'fastest', 'members']) +
        (brows.length ? NL + NL + 'where routes differ (* = the PB)' + NL + table(brows, ['block', 'pb', 'best', 'median', 'runs', 'via']) : ''));
      break;
    }
    case 'routes': {
      const lbl = k => String(k).split('+').map(id => id.replace(/^got:/, 'got ').replace(/^key:/, 'key ').replace(/-card$/, '')).join(' + ');
      const NL = String.fromCharCode(10);
      // BL19 AC16: the catalogue's routes (fights.json, this category's) that a run follows, by its raw unit keys (no merge:
      // the catalogue stores raw keys). Needs no user PB: the run is any owner's (pickAny).
      if (o.match !== undefined) {
        const r = pickAny(o.match);
        const keys = unitsOf(r).map(u => u.key);
        const doc = readFights(dir) ?? fail(`no fights.json for ${mapPath}: make one with node scripts/query.mjs ${mapPath} routes fights --propose --write`);
        const all_ = catalogueRoutes(doc);
        let inCat;
        try { inCat = o.route !== undefined ? [pickRoute(all_, o.route)] : all_.filter(x => x.cat === o.cat); } catch (e) { fail(e.message); }
        const cands = inCat.filter(x => !x.noUnits);
        const skipped = inCat.length - cands.length;
        // an attempt matches a route its completed units are a prefix of; a finished run needs the same units
        const res = matchRoutes(cands, keys, { prefix: r.kind === 'attempt' });
        const entries = res.routes.map(e => ({ id: e.route.id, name: e.route.name, units: e.route.units, finished: e.route.finished,
          furthest: e.route.furthest, match: e.match,
          differs: e.match ? null : { at: e.at, routeUnit: e.routeUnit, runUnit: e.runUnit } }));
        const rcols = ['route', 'units', 'finished', 'furthest', 'match', 'differs'];
        const rows = entries.map(e => ({ route: e.name, units: e.units.map(lbl).join(' > '), finished: e.finished ? 'yes' : 'no',
          furthest: e.finished ? 'exit' : lbl(e.furthest ?? '-'), match: e.match ? 'yes' : '-',
          differs: e.differs ? `at ${e.differs.at}: ${e.differs.routeUnit ? lbl(e.differs.routeUnit) : '-'} vs ${e.differs.runUnit ? lbl(e.differs.runUnit) : '-'}` : '' }));
        const head = `${r.name}: ${keys.length} units` + (res.none ? NL + `no route matches ${r.name}` : '');
        const note = skipped ? NL + `${skipped} route${skipped === 1 ? '' : 's'} without units left out (re-propose them to keep their units)` : '';
        out({ rows: entries.map(({ id, name, units, finished, furthest, match, differs }) => ({ id, name, units, finished, furthest, match, differs })), run: r.name, units: keys },
          rows, rcols, head + NL + table(rows, rcols) + note);
        break;
      }
      // the user has runs on the map, only none in this category (a cat-less route is UV Speed): the catalogue is still listed
      const userHasRuns = !o.owner && existsSync(join(dir, 'index.csv')) && parseCsv(readFileSync(join(dir, 'index.csv'), 'utf8')).some(r => !r.owner && !r.error);
      if (!pbRun && !(userHasRuns && catalogueRoutes(readFights(dir), o.cat).length)) { noPb('routes', { rows: [], branches: [], none: [] }); break; }
      // BL23 AC8, AC9: one row per catalogue route of the category, counts live from this owner's rows; no catalogue: a hint
      const catRoutes = catalogueRoutes(readFights(dir), o.cat);
      if (!catRoutes.length) {
        const note = `no routes catalogue for ${CATEGORIES[o.cat]?.name ?? o.cat} [${o.cat}] in ${mapPath}: build it with node scripts/query.mjs ${mapPath} routes build (node scripts/category.mjs update ${mapPath} builds it too)`;
        if (o.json) console.log(JSON.stringify({ note, rows: [], branches: [], none: [], noUnits: [] }, null, 2));
        else console.log(note);
        break;
      }
      const list = all();
      const input = list.map(r => ({ name: r.name, end: r.end, units: unitsOf(r) }));
      const listed = listRoutes(catRoutes, input, { onlyFollowed: !!o.owner });
      const tree = { routes: listed.routes, branches: routeTree(input).branches, none: listed.none, noUnits: listed.noUnits };
      const nAtt = list.filter(r => r.kind === 'attempt').length, nFin = list.length - nAtt;
      const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
      // furthest: a finished route's best; an unfinished route's fastest time to its last unit (and its share of the units)
      const rcols = ['route', 'id', 'finished', 'attempts', 'best', 'furthest', 'fastest', 'owners', 'units'];
      const rrows = tree.routes.map(x => ({ route: x.name, id: x.id, finished: x.runs.length, attempts: x.attempts.length, best: sec(x.best),
        furthest: x.finished ? 'exit' : `${sec(x.furthest)} (${x.units.length} units)`, fastest: x.runs[0] ?? '-',
        owners: x.owners.length ? x.owners.map(w => w || 'you').join(', ') : '-', units: x.units.map(lbl).join(' > ') }));
      const bcols = ['after', 'next', 'route', 'reached', 'finished', 'ended there', 'best'];
      const brows = tree.branches.flatMap(b => b.sides.map((sd, i) => ({ after: i ? '' : (b.after.length ? lbl(b.after.at(-1)) : 'start'),
        next: lbl(sd.key), route: sd.route ? 'yes' : '-', reached: sd.reached, finished: sd.finished, 'ended there': sd.endedHere, best: sec(sd.best) })));
      // an attempt counts on every route its completed units match, so the per-route counts can add up to more than the total
      const onRoute = new Set(tree.routes.flatMap(x => x.attempts));
      const nDone = tree.routes.filter(x => x.finished).length;
      const nNo = tree.noUnits.length;
      const jsonRoutes = tree.routes.map(x => renameKeys(x, { best: 'bestTics', furthest: 'furthestTics' }));
      const jsonBranches = tree.branches.map(b => ({ ...b, sides: b.sides.map(sd => renameKeys(sd, { best: 'bestTics' })) }));
      const fdoc = readFights(dir);
      const unnamedList = unnamedUnits(tree.routes, { milestoneName: k => fdoc?.milestones?.[k], unitNames: fdoc?.unitNames });
      out({ rows: jsonRoutes, branches: jsonBranches, none: tree.none, noUnits: tree.noUnits, ...(unnamedList.length ? { unnamedUnits: unnamedList } : {}) }, rrows, rcols,
        `${plural(tree.routes.length, 'route')}: ${nDone} finished (${plural(nFin, 'finished run')}), ${tree.routes.length - nDone} from attempts only; ` +
        `${plural(nAtt, 'attempt')}: ${onRoute.size} on a route, ${tree.none.length} early resets` +
        NL + '(an attempt counts on every route its milestones so far match)' + NL + table(rrows, rcols) +
        (brows.length ? NL + NL + 'where runs split (route: a finished run went that way; ended there: attempts that died or reset after reaching it)' +
          NL + table(brows, bcols) : '') +
        (unnamedList.length ? NL + NL + unnamedUnitsText(unnamedList) : '') +
        (nNo ? NL + `${nNo} route${nNo === 1 ? '' : 's'} without units left out (re-propose them to keep their units)` : ''));
      break;
    }
    case 'stats-pickups': {
      if (!runs.length) { noPb('pickups', { runs: 0, rows: [] }); break; }
      const items = pickupStats(placedForStats.items, runs.map(r => ({ name: r.name, events: r.events })));
      const rows = items.map(i => ({ id: i.id, name: i.name, kind: i.kind, region: i.region, regionName: i.regionName, secret: i.secret,
        took: i.took, runs: i.runs, medianTic: i.medianTic, firstTic: i.firstTic, lastTic: i.lastTic }));
      const text = table(items.map(i => ({ id: i.id, name: i.name, kind: i.kind, region: i.regionName ?? '-', secret: i.secret ? 'yes' : '',
        took: `${i.took}/${i.runs}`, median: i.medianTic == null ? '-' : formatTics(i.medianTic) })),
      ['id', 'name', 'kind', 'region', 'secret', 'took', 'median']);
      out({ runs: runs.length, rows: items }, rows, ['id', 'name', 'kind', 'region', 'regionName', 'secret', 'took', 'runs', 'medianTic', 'firstTic', 'lastTic'], text);
      break;
    }
    case 'stats-ammo': {
      needRegions();
      if (!runs.length) { noPb('ammo', { runs: 0, skipped: 0, rows: [] }); break; }
      const labels = ammoLabels(wad).long;
      const perRun = [];
      let skipped = 0;
      for (const r of runs) {
        const rows = ammoRows(r);
        if (!rows) { skipped++; continue; }
        perRun.push({ run: r.name, visits: ammoByVisit(rows, regionRoute(r.regionByTic)).visits });
      }
      const skipNote = skipped ? `${skipped} run${skipped === 1 ? '' : 's'} without ammo columns left out (retrace: node scripts/category.mjs update ${mapPath} --retrace)` : '';
      if (!perRun.length) {
        const note = `no ammo columns in the traces of these runs (retrace: node scripts/category.mjs update ${mapPath} --retrace)`;
        if (o.json) console.log(JSON.stringify({ note, runs: 0, skipped, rows: [] }, null, 2)); else console.log(note);
        break;
      }
      const stats = ammoStats(perRun, pbRun?.name);
      const rows = stats.map(({ region, key, ...s }) => ({ region, regionName: regions.name(region), key, ammo: labels[key], ...s }));
      const csvRows = rows.map(r => ({ ...r, pbSpent: r.pbSpent ?? '', pbPickedUp: r.pbPickedUp ?? '', pbHeld: r.pbHeld ?? '' }));
      const txt = rows.map(r => ({ region: r.regionName, ammo: r.ammo, pb: r.pbSpent ?? '-', best: r.bestSpent, median: r.medianSpent, picked: r.medianPickedUp, runs: r.runs }));
      const tcols = ['region', 'ammo', 'pb', 'best', 'median', 'picked', 'runs'];
      const NL = String.fromCharCode(10);
      out({ runs: perRun.length, skipped, labels, rows }, csvRows,
        ['region', 'regionName', 'key', 'ammo', 'pbSpent', 'pbPickedUp', 'pbHeld', 'bestSpent', 'medianSpent', 'medianPickedUp', 'runs'],
        table(txt, tcols) + (skipNote ? NL + skipNote : ''));
      break;
    }
    case 'bursts': {
      if (!pbRun) { noPb('bursts', { rows: [] }); break; }
      const n = Number(o.n);
      if (!Number.isInteger(n) || n < 2) usage(`--n must be a whole number >= 2 (got ${o.n})`);
      const byName = new Map(runs.map(r => [r.name, r]));
      const nameOf = e => names.type(e.detail.type, e.detail.thing);
      const b = killBursts(runs, pbRun.name, n, { nameOf }).map(x => withRegion(x, byName.get(x.best.run), x.best.startTic));
      const rows = b.map(x => ({ section: `${x.from} -> ${x.to}`, run: x.best.run, start: formatTics(x.best.startTic),
        best: sec(x.best.tics), pb: sec(x.pb?.tics), gain: sec(x.gainTics), things: [...new Set(x.best.names)].join(', '),
        ...(regions ? { region: x.region, regionName: x.regionName } : {}) }));
      { const cols = ['section', ...rc, 'run', 'start', 'best', 'pb', 'gain', 'things']; out({ rows: b }, rows, cols, nameTable(rows, cols)); }
      break;
    }
    case 'pickups': {
      const a = pickAny(args[0]), b = pickAny(args[1]);
      const placed = new Set(things.map(t => `${t.x},${t.y}`));
      const d = pickupDiff(a, b);
      const mark = list => list.map(i => ({ ...i, name: names.sprite(i.thing), placed: placed.has(`${i.tx},${i.ty}`) }))
        .filter(i => o.all || i.placed);
      const data = { onlyRun: mark(d.onlyRun).map(i => withRegion(i, a, i.tic)), onlyPb: mark(d.onlyPb).map(i => withRegion(i, b, i.tic)) };
      const rows = [...data.onlyRun.map(i => ({ who: a.name, ...i })), ...data.onlyPb.map(i => ({ who: b.name, ...i }))]
        .map(i => ({ ...i, at: formatTics(i.tic), section: `${i.from} -> ${i.to}`, runS: sec(i.runTics), pbS: sec(i.pbTics) }));
      const pcols = ['who', 'name', 'thing', 'tx', 'ty', 'at', ...rc, 'section', 'runS', 'pbS'];
      out({ rows: [...data.onlyRun.map(i => ({ who: a.name, ...i })), ...data.onlyPb.map(i => ({ who: b.name, ...i }))] }, rows, pcols, nameTable(rows, pcols));
      break;
    }
    case 'sectors': {
      const a = pickAny(args[0]), b = pickAny(args[1]);
      let rows;
      try { rows = sectorDeltas(a, b, o.from, o.to); } catch (e) { fail(e.message); }
      rows = rows.map(r => withRegion(r, a, a.tl.firstEntry[r.sector]));
      const txt = rows.map(r => ({ sector: r.sector, region: r.regionName, [a.name]: sec(r.aTic), [b.name]: sec(r.bTic), delta: sec(r.deltaTics) }));
      out({ rows }, rows, ['sector', ...rc, 'aTic', 'bTic', 'deltaTics'], `delta = ${b.name} - ${a.name}, seconds after ${o.from}\n` +
        table(txt, ['sector', ...(regions ? ['region'] : []), a.name, b.name, 'delta']));
      break;
    }
    case 'route': {
      needRegions();
      const r = pickAny(args[0]);
      // visits, plus weapons obtained and keys as their own steps
      const steps = routeWithItems(r.regionByTic, r.events);
      const data = steps.map(s => (s.kind === 'visit' ? { region: s.region, regionName: regions.name(s.region), enterTic: s.enter, tics: s.tics }
        : { got: s.item, kind: s.kind, tic: s.tic }));
      const txt = steps.map(s => (s.kind === 'visit' ? { at: formatTics(s.enter), step: regions.name(s.region), time: sec(s.tics) }
        : { at: formatTics(s.tic), step: `  got ${s.item}`, time: '' }));
      const csv = steps.map(s => (s.kind === 'visit' ? { at: formatTics(s.enter), region: s.region, regionName: regions.name(s.region), step: regions.name(s.region), time: sec(s.tics) }
        : { at: formatTics(s.tic), region: '', regionName: '', step: `  got ${s.item}`, time: '' }));
      out({ rows: data }, csv, ['at', 'region', 'regionName', 'step', 'time'], table(txt, ['at', 'step', 'time']) + String.fromCharCode(10) + `end ${r.time}`);
      break;
    }
    case 'groups': {
      // BL20: region groups (regions.json regionGroups): when a run is in each group; without a run, every finished run's
      // first entry and total time per group
      needRegions();
      if (!regions.groups.length) fail('no region groups: add "regionGroups" to regions.json ({ "group name": [region names] }) and run scripts/regions.mjs');
      const spansOf = r => groupSpans(regionRoute(r.regionByTic), regions.groups);
      if (group === 'run') {
        const r = pickAny(args[0]);
        const spans = spansOf(r);
        const data = spans.map(s => ({ group: s.group, enterTic: s.enter, leaveTic: s.leave, tics: s.tics }));
        const txt = spans.map(s => ({ group: s.group, enter: formatTics(s.enter), leave: formatTics(s.leave), time: sec(s.tics) }));
        out({ rows: data }, txt, ['group', 'enter', 'leave', 'time'], table(txt, ['group', 'enter', 'leave', 'time']) + String.fromCharCode(10) + `end ${r.time}`);
        break;
      }
      const data = runs.map(r => ({ r, totals: groupTotals(spansOf(r), regions.groups) }));
      const cols = ['run', 'time', ...regions.groups.flatMap(g => [`${g.name} in`, `${g.name} time`])];
      const txt = data.map(d => ({ run: d.r.name, time: d.r.time, ...Object.fromEntries(d.totals.flatMap(x => {
        const seen = x.firstTic != null;
        return [[`${x.group} in`, seen ? formatTics(x.firstTic) : '-'], [`${x.group} time`, seen ? sec(x.tics) : '-']];
      })) }));
      const long = data.flatMap(d => d.totals.map(t => ({ run: d.r.name, time: d.r.time, timeTics: d.r.timeTics, ...t })));
      out({ rows: long }, long, ['run', 'time', 'timeTics', 'group', 'firstTic', 'tics'], table(txt, cols));
      break;
    }
    case 'ammo': {
      needRegions();
      const r = pickAny(args[0]);
      const labels = ammoLabels(r.wad).long;
      const a = ammoByVisit(traceRows(r), regionRoute(r.regionByTic));
      const data = { run: r.name, labels, visits: a.visits.map(v => ({ ...v, region: v.region, regionName: regions.name(v.region) })),
        total: a.total };
      const txt = data.visits.map(v => ({ at: formatTics(v.enter), region: v.regionName, time: sec(v.tics),
        ...Object.fromEntries(AMMO_TYPES.map(k => [labels[k], ammoCell(v, k)])), weapons: weaponList(v, 3) }));
      const cols = ['at', 'region', 'time', ...AMMO_TYPES.map(k => labels[k]), 'weapons'];
      const NL = String.fromCharCode(10);
      const csv = data.visits.map((v, i) => ({ at: txt[i].at, region: v.region, regionName: v.regionName, time: txt[i].time, ...Object.fromEntries(AMMO_TYPES.map(k => [labels[k], txt[i][labels[k]]])), weapons: txt[i].weapons }));
      const jsonAmmo = v => renameKeys(v, { enter: 'enterTic', end: 'endTic', ...HELD });
      out({ rows: data.visits.map(jsonAmmo), run: data.run, labels: data.labels, total: jsonAmmo(data.total) }, csv, ['at', 'region', 'regionName', ...cols.slice(2)], `${r.name}: ammo per region visit (held at entry->exit, -spent, +picked up; a visit runs to the next ` +
        'entry; weapons: time held and attacks)' + NL + table(txt, cols) + NL +
        'total: ' + AMMO_TYPES.map(k => `${labels[k]} ${ammoCell(a.total, k)}`).join('; ') + NL +
        'weapons: ' + weaponList(a.total) + NL + `end ${r.time}`);
      break;
    }
    case 'deaths': {
      needRegions();
      const ap = join(dir, ...attemptsFile(o.owner).split('/'));
      // no attempts file: none yet (an error only when no player has demos here either; BL19 AC13)
      if (!existsSync(ap) && !L.owners().length) fail(`no attempts.csv for this map (${ap})`);
      const attempts = existsSync(ap) ? parseCsv(readFileSync(ap, 'utf8')).filter(a => a.intended === o.cat) : [];
      const rows = deathsByRegion(attempts, (sector, x, y) => regions.at({ sector, x, y }))
        .map(r => ({ region: r.region, regionName: regions.name(r.region), ...Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'region')) }));
      const txt = rows.map(r => ({ ...r, name: r.regionName ?? '(no region)', killers: r.killers.slice(0, 3).map(k => `${names.sprite(k.killer)} ${k.n}`).join(', '),
        medianEndT: formatTics(r.medianEndTic) }));
      out({ rows }, rows, ['region', 'regionName', 'attempts', 'deaths', 'resets', 'medianEndTic'],
        `${attempts.length} attempts, where they ended` + String.fromCharCode(10) +
        table(txt, ['name', 'attempts', 'deaths', 'resets', 'killers', 'medianEndT']));
      break;
    }
    case 'weapons': {
      const chosen = args[0] === undefined ? all() : [pickAny(args[0])];   // every run, attempts included
      if (!chosen.length) { out({ rows: [], runs: [], gameData: null, ammo: {}, monsters: [], notes: [] }, [], [], 'no runs in this category'); break; }
      // names, ammo worth and advice from the balance (the WAD's over Doom II's); ammo caps, spawn health and each weapon's
      // engine numbers from the game data (the WAD's own from its DEHACKED, else Doom II's; none: measured numbers alone)
      const { runsDir } = getConfig();
      const { bal, wadBal, g, wname, engineOf } = weaponReference(runsDir, chosen[0].wad,
        chosen[0].complevel === '' || chosen[0].complevel == null ? null : Number(chosen[0].complevel));
      const rowsList = chosen.map(r => parseTrace(traceText(r)));
      const stats = weaponStats(rowsList);
      const health = monsterHealth(rowsList);
      const weapons = Object.entries(stats).map(([w, s]) => {
        const worth = s.ammoType ? bal.ammo[s.ammoType]?.worth : null;
        const damagePerWorth = worth && s.damagePerAmmo != null ? Math.round(s.damagePerAmmo / worth * 10) / 10 : null;
        return { weapon: Number(w), name: wname(w), ...s, damagePerWorth, engine: engineOf(w) };
      });
      const kills = {};
      for (const r of chosen) {
        for (const e of r.events) if (e.type === 'kill' && e.detail?.thing) kills[e.detail.thing] = (kills[e.detail.thing] ?? 0) + 1;
      }
      const monsters = Object.entries(kills)
        .filter(([sp]) => !bal.monsters[sp]?.ignore)
        .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))
        .map(([sprite, n]) => {
          const m = bal.monsters[sprite] ?? {};
          return {
            sprite, name: m.name ?? names.sprite(sprite), kills: n, health: health[sprite] ?? g?.health[sprite] ?? m.health ?? null,
            measuredHealth: health[sprite] ?? null, ...monsterAdvice(bal, wadBal, wname, sprite),
          };
        });
      const data = { rows: weapons, runs: chosen.map(r => r.name), gameData: g?.source ?? null, ammo: bal.ammo, monsters, notes: bal.notes ?? [] };
      const dash = v => (v == null ? '-' : String(v));
      const wtxt = weapons.map(w => ({
        weapon: w.name, ammo: w.ammoType ? bal.ammo[w.ammoType]?.name ?? w.ammoType : '-', attacks: w.attacks,
        'ammo/att': w.ammoType ? w.ammoPerAttack : '-', 'engine ammo': w.engine ? (w.engine.ammo ? w.engine.ammoPerAttack : '-') : '',
        'tics/att': dash(w.ticsPerAttack), 'engine tics': w.engine ? dash(w.engine.ticsPerAttack) : '', 'dmg/att': w.damagePerAttack,
        dps: dash(w.dps), 'dmg/ammo': dash(w.damagePerAmmo), 'dmg/worth': dash(w.damagePerWorth),
      }));
      const wcols = ['weapon', 'ammo', 'attacks', 'ammo/att', ...(g ? ['engine ammo'] : []), 'tics/att', ...(g ? ['engine tics'] : []),
        'dmg/att', 'dps', 'dmg/ammo', 'dmg/worth'];
      // a WAD with its own game data (DEHACKED) whose balance says nothing about a monster gets the Doom II advice, marked
      const markDoom2 = g && g.source !== 'doom2';
      const mtxt = monsters.map(m => ({ monster: m.name, health: dash(m.health), kills: m.kills,
        use: m.use.map(u => `${u.name}: ${u.why}`).join(' | ') + (markDoom2 && m.advice === 'doom2' && m.use.length ? ' [Doom II advice]' : '') }));
      const mcols = ['monster', 'health', 'kills', 'use'];
      const NL = String.fromCharCode(10);
      const who = chosen.length === 1 ? chosen[0].name : `${chosen.length} runs`;
      const worths = AMMO_TYPES.map(k => `${bal.ammo[k].name} ${bal.ammo[k].worth}`).join(', ');
      const engineNote = g ? `; engine: the ${g.source} game data's numbers per attack (one weapon cycle, every shot in it)` : '';
      out(data, wtxt, wcols, `${who}: weapons as measured (damage capped at the target's health; tics/att and dps while ` +
        `the trigger is held; dmg/worth: damage per bullet-worth of ammo, worth ${worths}${engineNote})` + NL + table(wtxt, wcols) + NL + NL +
        'monsters killed (health measured from the first hit when known, else the game data\'s; lost souls left out)' + NL + table(mtxt, mcols) +
        (data.notes.length ? NL + NL + data.notes.map(n => `note: ${n}`).join(NL) : ''));
      break;
    }
    case 'herding': {
      needRegions();
      const allRuns = group === 'stats';
      const ctx = { things, regionAt: p => regions.at(p) };
      const NL = String.fromCharCode(10);
      const pct = x => Math.round(100 * x);
      const blowText = b => {
        if (!b) return '-';
        if (b.kind === 'direct') return 'shot';
        if (b.kind === 'other') return names.sprite('none');
        return b.kind === 'infight' ? `infight: ${names.sprite(b.source)}` : `splash: ${names.sprite(b.inflictor)}`;
      };
      // a kill for output: names instead of sprites and region ids
      const killOut = k => ({ tic: k.tic, id: k.id, name: names.type(k.type, k.thing), thing: k.thing,
        fromRegion: k.spawn.region ?? null, fromRegionName: regions.name(k.spawn.region), toRegion: k.death.region ?? null, toRegionName: regions.name(k.death.region), moved: k.moved, spawn: k.spawn, death: k.death,
        blow: k.blow, damage: k.damage, share: k.share });
      // BL24 AC17: the fight row both commands share (fightRows + the region names)
      const FIGHT_COLS = ['run', 'fight', 'region', 'regionName', 'startTic', 'endTic', 'regions', 'regionNames', 'kills', 'strays'];
      const csvFights = rows => rows.map(f => ({ ...f, regions: f.regions.join(';'), regionNames: f.regionNames.join(';') }));
      const fightRowsOf = (name, h) => fightRows(name, h).map(f => ({ ...f, regionName: regions.name(f.region), regionNames: f.regions.map(regions.name) }));
      if (!allRuns) {
        const r = pickAny(args[0]);
        const h = herding(r.events, ctx);
        const fr = fightRowsOf(r.name, h);
        const strayKills = h.fights.flatMap((f, i) => f.strays.map(k => ({ fight: i + 1, ...killOut(k) })));
        const data = { run: r.name, time: r.time, params: h.params, summary: h.summary };
        const frows = fr.map(f => ({ fight: f.fight, region: f.regionName ?? '-', start: formatTics(f.startTic),
          end: formatTics(f.endTic), kills: f.kills, strays: f.strays, also: f.regionNames.filter(n => n !== f.regionName).join(', ') }));
        const scols = ['fight', 'at', 'monster', 'id', 'from', 'moved', 'to', 'blow', 'direct%', 'splash%', 'infight%'];
        const srows = strayKills.map(s => ({ fight: s.fight, at: formatTics(s.tic), monster: s.name,
          id: s.id, from: s.fromRegionName, moved: s.moved, to: s.toRegionName, blow: blowText(s.blow),
          'direct%': pct(s.share.direct), 'splash%': pct(s.share.projectile), 'infight%': pct(s.share.infight) }));
        const sm = h.summary, p = h.params;
        out({ rows: fr, run: data.run, time: data.time, params: data.params, summary: data.summary, strayKills }, csvFights(fr), FIGHT_COLS,
          `${r.name} ${r.time}: ${sm.bigFights} big fights (${p.minFightKills}+ kills, gaps <= ${sec(p.fightGap)} s) with ` +
          `${sm.inBigFights} of ${sm.kills} kills (lost souls ignored); ${sm.strays} strays herded ` +
          `(${sm.byBlow.projectile} by splash, ${sm.byBlow.infight} by infighting, ${sm.byBlow.other} other)` + NL +
          table(frows, ['fight', 'region', 'start', 'end', 'kills', 'strays', 'also']) +
          (srows.length ? NL + NL + `strays: killed away from their spawn region (moved ${p.minMove}+), not aimed at ` +
            `(killing blow not a shot, direct fire under ${pct(p.maxDirectShare)}% of its damage)` + NL + table(srows, scols) : ''));
        break;
      }
      const results = all().map(r => ({ name: r.name, time: r.time, timeTics: r.timeTics, end: r.end, herding: herding(r.events, ctx) }));
      const x = herdingAcross(results);
      const fightsOf = new Map(results.map(r => [r.name, fightRowsOf(r.name, r.herding)]));
      const endOf = new Map(results.map(r => [r.name, r.end]));
      const data = { rows: x.runs.flatMap(r => fightsOf.get(r.name)),
        runs: x.runs.map(r => ({ run: r.name, time: r.time, timeTics: r.timeTics, end: endOf.get(r.name), strays: r.strays, fights: fightsOf.get(r.name).length, byRegion: r.byRegion })),
        regions: x.regions.map(id => ({ region: id, regionName: regions.name(id) })) };
      // text: the 6 regions with the most strays, the rest summed as 'other' (--json has every region)
      const shown = x.regions.slice(0, 6), rest = x.regions.slice(6);
      const rows = x.runs.map(r => ({ run: r.name, time: r.time, strays: r.strays,
        ...Object.fromEntries(shown.map(g => [regions.name(g), r.byRegion[g]])),
        ...(rest.length ? { other: rest.reduce((n, g) => n + r.byRegion[g], 0) } : {}) }));
      const cols = ['run', 'time', 'strays', ...shown.map(g => regions.name(g)), ...(rest.length ? ['other'] : [])];
      let text = 'herded strays per run and fight region (fastest run first; columns: the region a big fight mostly ' +
        `happened in${rest.length ? `, the ${shown.length} with the most strays, the rest under other` : ''})` + NL + table(rows, cols);
      if (o.things) {
        const ids = o.things.split(',').map(Number);
        if (ids.some(i => !Number.isInteger(i))) usage(`--things takes things.json ids, e.g. 710,711 (got ${o.things})`);
        data.things = [];
        const trows = [];
        for (const r of results) {
          for (const id of ids) {
            const k = r.herding.kills.filter(q => q.id === id).at(-1);
            const f = k ? r.herding.fights.find(g => g.kills.includes(k)) : null;
            const fx = { fight: f ? r.herding.fights.indexOf(f) + 1 : null, fightRegion: f ? f.region : null, fightRegionName: f ? regions.name(f.region) : null };
            const row = k ? { run: r.name, time: r.time, ...killOut(k), stray: !!f?.strays.includes(k), ...fx }
              : { run: r.name, time: r.time, id, tic: null, stray: false, ...fx };
            data.things.push(row);
            trows.push({ run: r.name, time: r.time, thing: `thing ${id}`, died: k ? formatTics(k.tic) : 'alive', from: row.fromRegionName ?? '-',
              to: row.toRegionName ?? '-', moved: row.moved ?? '', blow: k ? blowText(k.blow) : '', fight: row.fightRegionName ?? '-', stray: row.stray ? 'yes' : '' });
          }
        }
        text += NL + NL + `the things' last death in each run (fight: the big fight it died in)` + NL +
          table(trows, ['run', 'time', 'thing', 'died', 'from', 'to', 'moved', 'blow', 'fight', 'stray']);
      }
      out(data, csvFights(data.rows), FIGHT_COLS, text);
      break;
    }
    case 'fights': {
      const fightsPath = join(dir, 'fights.json');
      if (o.propose) {
        if (args[0] === undefined && !pbRun) fail('no PB of yours in this category: name a run (e.g. someplayer/pb)');
        const r = pickAny(args[0]);
        const reference = referenceFor(r);
        const ms = routeMilestones(r.tl, lines);
        const fights = proposeFights(ms, r.events, { minKills: Number(o['min-kills']) || 0,
          regionAt: regions ? tic => regionOf(r, tic) : null, visits: regions ? visitsOf(r) : null });
        // BL23 AC12: --route naming a catalogue route (id, else exact name) that has units and no fights fills that route
        const old = readFights(dir);
        const existing = o.route ? catalogueRoutes(old).find(x => x.id === o.route) ?? (() => { const n = catalogueRoutes(old).filter(x => x.name === o.route); return n.length === 1 ? n[0] : null; })() : null;
        const fill = existing && !existing.noUnits && !existing.fights.length ? existing : null;
        if (fill) {
          const mine = unitsOf(r);
          if (!mine.length) fail(`${r.name} has no complete milestone unit`);
          const f = followsRoute(mine, fill.units, { attempt: r.kind === 'attempt' });
          if (!f.match) fail(`${r.name} does not follow route ${fill.id} (first differs at unit ${f.at}: route ${f.routeUnit ?? '-'}, run ${f.runUnit ?? '-'})`);
          const ids = new Set(mine.flatMap(u => u.key.split('+')));
          const part = proposeFights(ms.filter(m => ids.has(m.id)), r.events, { minKills: Number(o['min-kills']) || 0,
            regionAt: regions ? tic => regionOf(r, tic) : null, visits: regions ? visitsOf(r) : null });
          if (o.write) {
            let next;
            try { next = setRouteFights(old, fill.id, { reference, fights: part }); } catch (e) { fail(e.message); }
            writeFileSync(fightsPath, JSON.stringify(next, null, 2) + '\n');
            console.log(`wrote ${fightsPath}: route ${fill.id} (${part.length} fights from ${r.name}, ${next.fights.length - (old.fights?.length ?? 0)} new in the catalogue; rename, merge or drop them by hand)`);
            break;
          }
          const prows = part.map(x => ({ id: x.id, name: x.name, from: x.from + (x.startAt ? ` > ${x.startAt}` : ''), to: (x.endAt ? `${x.endAt} < ` : '') + x.to }));
          out({ rows: part, map: mapPath, reference }, prows, ['id', 'name', 'from', 'to']);
          break;
        }
        const doc = { map: mapPath, reference, fights };
        if (o.write) {
          if (old && !o.route) fail(`${fightsPath}: fights.json already exists (add this run's route with --route <name>, or edit it)`);
          let next;
          try { next = addRoute(old ?? { map: mapPath }, { id: o.route || 'route', reference, category: o.cat, units: unitsOf(r).map(u => u.key), fights }); } catch (e) { fail(e.message); }
          writeFileSync(fightsPath, JSON.stringify(next, null, 2) + '\n');
          const added = next.fights.length - (old?.fights?.length ?? 0);
          console.log(`wrote ${fightsPath}: route ${o.route || 'route'} (${fights.length} fights from ${r.name}, ${added} new in the catalogue; rename, merge or drop them by hand)`);
          break;
        }
        const rows = fights.map(f => ({ id: f.id, name: f.name, from: f.from + (f.startAt ? ` > ${f.startAt}` : ''), to: (f.endAt ? `${f.endAt} < ` : '') + f.to }));
        out({ rows: fights, map: mapPath, reference }, rows, ['id', 'name', 'from', 'to']);
        break;
      }
      if (o.build || o.describe) {
        // the view's fight data (user, 2026-12-06): generated for analysis from every run and attempt of the category
        const all_ = readFights(dir) ?? fail(`no fights.json for ${mapPath}: make one with node scripts/query.mjs ${mapPath} routes fights --propose --write`);
        // the routes declared for this category (a route's cat, default none = UV Speed)
        // a route with no units array (legacy, hand-made) has nothing to follow: left out, like followedRoutes does
        const scoped = routeScope(all_);
        const doc = { ...scoped, routes: scoped.routes.filter(r => Array.isArray(r.units)) };
        const reduce = r => {
          const ms = routeMilestones(r.tl, lines);
          // bare stems: fight-data.json lives in the owner's folder, so its run names stay bare (BL19 AC19)
          return { name: r.stem, kind: r.kind, end: r.end, endTic: r.endTic, ms, units: unitsOf(r), unitsKept: unitsOf(r, true), visits: visitsOf(r),
            kills: r.events.filter(e => e.type === 'kill').map(e => ({ tic: e.tic, id: e.detail?.id === '-' ? null : Number(e.detail?.id), thing: e.detail?.thing ?? null })),
            stateAt: o.describe ? () => null : stateFromTrace(traceText(r), ms) };
        };
        // an attempt is reduced as it is read and then dropped: thousands of whole timelines held together do not fit in memory (BR10)
        const input = runs.map(reduce);
        if (!o.finished) { eachAttempt(r => input.push(reduce(r))); }
        if (o.describe) {
          // naming (user, 2026-12-06): every milestone of the routes with what the map says about it, then every fight's
          // profile over every run through it
          const fd = fightData({ doc, runs: input });
          const byName = new Map(input.map(r => [r.name, r]));
          const rm = existsSync(join(dir, 'map', 'region-map.json')) ? JSON.parse(readFileSync(join(dir, 'map', 'region-map.json'), 'utf8')) : null;
          const rname = new Map((rm?.regions ?? []).map(g => [g.id, g.name]));
          const regionOfSector = s => (rm?.sectorRegions?.[s] ?? []).map(id => rname.get(id) ?? id).join(' / ') || null;
          const mname = id => doc.milestones?.[id] ?? null;
          // where runs were when each milestone happened (the region at its tic), most runs first
          const whereOf = id => {
            const c = new Map();
            for (const r of input) {
              const m = r.ms.find(x => x.id === id);
              if (!m) continue;
              const g = r.visits.filter(v => v.enter <= m.tic).at(-1)?.region ?? '-';
              c.set(g, (c.get(g) ?? 0) + 1);
            }
            return [...c].sort((a, b) => b[1] - a[1]).map(([region, runs]) => ({ region, runs }));
          };
          const milestonesOut = fd.milestones.map(m => ({ ...describeMilestone(m.id, { lines, things, regionOfSector }), name: mname(m.id), reached: m.reached, where: whereOf(m.id) }));
          const spansOf = id => [...fd.runs, ...fd.attempts].flatMap(rec => rec.through.filter(c => c.fight === id)
            .map(c => ({ run: byName.get(rec.name), start: c.start, end: c.end })));
          const fightsOut = fd.fights.map(f => ({ id: f.id, name: f.name, from: f.from, to: f.to, startAt: f.startAt ?? null, endAt: f.endAt ?? null,
            routes: f.routes, ...fightProfile(spansOf(f.id)) }));
          const NL = String.fromCharCode(10);
          const mtext = m => {
            const head = `${m.id}${m.name ? ` "${m.name}"` : ''} (${m.kind}, reached by ${m.reached}; runs were in ${m.where.slice(0, 3).map(w => `${w.region} ${w.runs}`).join(', ')})`;
            if (m.kind === 'switch') return head + m.switches.map(w => `${NL}    ${w.trigger} line ${w.line} pressed in ${w.pressedIn}: ${w.action}` +
              w.moves.map(v => ` / sector ${v.sector} in ${v.region ?? '-'}${v.things.length ? ` (on it: ${v.things.join(', ')})` : ''}`).join('')).join('');
            if (m.kind === 'secret') return head + `: sector ${m.sector} in ${m.region}${m.things.length ? ` (in it: ${m.things.join(', ')})` : ''}`;
            if (m.kind === 'key' || m.kind === 'weapon') return head + ': ' + m.at.map(a => `${a.thing} in ${a.region}`).join('; ');
            if (m.kind === 'exit') return head + ': ' + m.at.join(', ');
            return head;
          };
          const label = id => (id === 'start' ? 'start' : mname(id) ?? id);
          const ftext = f => `${f.id} "${f.name}": ${label(f.from)}${f.startAt ? ` (from entering ${f.startAt})` : ''} > ${label(f.to)}${f.endAt ? ` (until entering ${f.endAt})` : ''}` +
            ` | routes ${f.routes.join(', ')} | ${f.runs} through, ${sec(f.tics)} s and ${f.kills} kills per run` +
            NL + '    regions: ' + f.regions.map(g => `${g.region} ${sec(g.tics)} s ${g.kills} kills${g.runs < f.runs ? ` (${g.runs} runs)` : ''}`).join(' > ') +
            NL + '    most kills: ' + (f.mostKills.join(', ') || '-') + ' | killed: ' + f.things.map(t => `${t.thing} ${t.perRun}`).join(', ');
          out({ milestones: milestonesOut, fights: fightsOut }, fightsOut.map(f => ({ id: f.id, name: f.name })), ['id', 'name'],
            'milestones' + NL + milestonesOut.map(m => '  ' + mtext(m)).join(NL) + NL + NL + 'fights' + NL + fightsOut.map(f => '  ' + ftext(f)).join(NL));
          break;
        }
        // BL23 AC6b: only the routes this owner's runs or attempts follow (the catalogue meets the owner's rows). Followed counts the
        // units an attempt reached, its last one too, so a one-milestone attempt follows the routes that start with it, not all
        const reach = input.map(({ unitsKept, ...r }) => ({ ...r, units: unitsKept })).filter(r => r.units.length);
        // a unit sequence is compared with the route's units joined where the run joined them (and the run's where a route does),
        // so tag:3 then exit under 2 s apart in one run is the route with the two as separate units
        const followed = new Set();
        const routeKeys = doc.routes.flatMap(r => r.units).filter(k => k.includes('+'));
        for (const r of reach) {
          const rk = new Set(r.units.map(u => u.key).filter(k => k.includes('+')));
          const mine = mergeUnits(r.units, new Set(routeKeys)).map(u => u.key);
          const fits = g => {
            const gk = mergeUnits(g.units.map(key => ({ key })), rk).map(u => u.key);
            return (r.kind === 'run' ? mine.length === gk.length : mine.length <= gk.length) && mine.every((k, n) => gk[n] === k);
          };
          const finished = g => g.units.at(-1)?.split('+').includes('exit');
          const fin = doc.routes.filter(g => finished(g) && fits(g));
          for (const g of fin.length ? fin : doc.routes.filter(g => !finished(g) && fits(g))) followed.add(g.id);
        }
        const owns = o.route !== undefined ? doc.routes : doc.routes.filter(r => followed.has(r.id));
        const usedFights = new Set(routesOf({ ...doc, routes: owns }).flatMap(r => r.fights.map(f => f.id)));
        // an auto name says what sets the route apart from the catalogue's others, so it moves when another owner adds a route: the
        // owner's file keeps the id for those, and stays byte-identical when only another owner's data changes
        const owned = { ...doc, routes: owns.map(r => (r.autoName ? { ...r, name: undefined } : r)), fights: (doc.fights ?? []).filter(f => usedFights.has(f.id)) };
        const data = { map: mapPath, category: o.cat, ...fightData({ doc: owned, runs: input }) };   // no timestamp: unchanged data, unchanged file
        const outDir = join(dir, (o.owner || mapPath.split(/[\\/]+/).filter(Boolean).at(-1)) + o.cat, 'analysis');
        mkdirSync(outDir, { recursive: true });
        const outPath = join(outDir, 'fight-data.json');
        const text = JSON.stringify(data, null, 1) + '\n';
        const same = existsSync(outPath) && readFileSync(outPath, 'utf8') === text;
        if (!same) writeFileSync(outPath, text);
        const sm = data.summary;
        console.log(`${same ? 'unchanged' : 'wrote'} ${outPath}: ${sm.runs} runs, ${sm.attempts} attempts (${sm.onRoutes} on a route, ${sm.noRoute} on none, ${sm.undecided} undecided, ${sm.pastRoute} past their route)`);
        break;
      }
      const doc = readFights(dir) ?? fail(`no fights.json for ${mapPath}: make one with node scripts/query.mjs ${mapPath} routes fights --propose --write`);
      if (args[0] === undefined && !pbRun) { noPb('fights', { rows: [] }); break; }
      // the category's routes (BL23 AC16); --route limits it to one route of any category; a file without routes is one implicit route
      const scoped = doc.routes?.length || o.route !== undefined ? routeScope(doc) : doc;
      const r = pickAny(args[0]);
      const ms = routeMilestones(r.tl, lines);
      if (o.route !== undefined && !routesOf(scoped).some(x => x.fights.length)) {
        const note = `no fights on ${scoped.routes[0].id}: routes fights --propose ${r.name} --route ${scoped.routes[0].id} --write`;
        if (o.json) console.log(JSON.stringify({ note, rows: [] }, null, 2)); else console.log(note);
        break;
      }
      const spans = routesOf(scoped).flatMap(route => fightSpans(ms, route.fights, visitsOf(r)).map(f => ({ route: route.id, ...f })));
      out({ rows: spans.map(s => renameKeys(s, TIC_SPAN)) }, spans.map(s => ({ route: s.route, id: s.id, name: s.name, from: s.from, to: s.to, start: s.start == null ? '-' : formatTics(s.start),
        time: s.start == null ? '-' : sec(s.end - s.start) })), ['route', 'id', 'name', 'from', 'to', 'start', 'time']);
      break;
    }
    case 'attempts': {
      // the fight data's view of attempts (user, 2026-12-06): per route, its fights' instances (an attempt counts on every
      // route its completed milestones match), then the catalogue (each attempt once per fight)
      const all_ = readFights(dir) ?? fail(`no fights.json for ${mapPath}: make one with node scripts/query.mjs ${mapPath} routes fights --propose --write`);
      const doc = routeScope(all_);
      // each attempt is reduced as it is read and dropped (BR10); the files of the attempts with a kept trace are noted on the way
      const reduce = r => ({ name: r.name, kind: r.kind, end: r.end, endTic: r.endTic, ms: routeMilestones(r.tl, lines), units: unitsOf(r),
        visits: visitsOf(r), kills: r.events.filter(e => e.type === 'kill').map(e => ({ tic: e.tic, id: e.detail?.id === '-' ? null : Number(e.detail?.id), thing: e.detail?.thing ?? null })),
        stateAt: () => null });
      const input = runs.map(reduce), have = new Set();
      if (!o.finished) eachAttempt(r => { input.push(reduce(r)); have.add(r.file.toLowerCase()); });
      const fd = fightData({ doc, runs: input });
      // attempts of the category without a kept trace are listed
      const af = join(dir, ...attemptsFile(o.owner).split('/'));
      const rows = existsSync(af) ? parseCsv(readFileSync(af, 'utf8')) : [];
      const missing = o.finished ? [] : rows.filter(x => x.intended === o.cat && !have.has(x.file.toLowerCase())).map(x => qualify(o.owner, x.file));
      const perRoute = fd.routes.map(r => ({ id: r.id, reference: r.reference, finished: r.finished, attempts: r.attempts.length, runs: r.runs.length,
        fights: r.items.filter(i => i.kind === 'fight').map(({ kind, kills, stateIn, ...f }) => f) }));
      const data = { rows: fd.fights.map(({ cast, kills, ...f }) => renameKeys(f, TIC_STATS)),
        routes: perRoute.map(pr => ({ ...pr, fights: pr.fights.map(f => renameKeys(f, TIC_STATS)) })),
        attempts: fd.attempts.map(a => ({ ...a, through: a.through?.map(c => renameKeys(c, TIC_SPAN)), endedIn: a.endedIn ? renameKeys(a.endedIn, { start: 'startTic' }) : a.endedIn })),
        summary: fd.summary, noTrace: missing };
      const cols = ['fight', 'entered', 'through', 'died', 'reset', 'best', 'median'];
      const tableOf = fs => fs.map(f => ({ fight: f.name ?? f.id, entered: f.entered, through: f.through, died: f.died,
        reset: f.reset, best: sec(f.best), median: sec(f.median) }));
      const NL = String.fromCharCode(10);
      const parts = perRoute.map(pr => `route ${pr.id}${pr.reference ? ` (${pr.reference})` : ''}: ${pr.attempts} attempts, ${pr.runs} finished runs` + NL + table(tableOf(pr.fights), cols));
      parts.push('every fight, each attempt once (undecided: died right after routes part, where the regions could not tell)' + NL +
        table(fd.fights.map(f => ({ ...tableOf([f])[0], undecided: f.undecided })), [...cols, 'undecided']));
      const sm = fd.summary;
      parts.push(`${sm.attempts} attempts and ${sm.runs} finished runs; ${sm.onRoutes} on a route, ${sm.noRoute} fit no route, ${sm.undecided} undecided, ${sm.pastRoute} past their route` +
        (missing.length ? `; ${missing.length} attempts without a kept trace (short ones keep none; any processed before traces were kept need node scripts/category.mjs update ${mapPath} --retrace)` : ''));
      out(data, perRoute.flatMap(pr => tableOf(pr.fights).map(x => ({ route: pr.id, ...x }))), ['route', ...cols], parts.join(NL + NL));
      break;
    }
    case 'outline': {
      const doc = readFights(dir) ?? fail(`no fights.json for ${mapPath}: make one with node scripts/query.mjs ${mapPath} routes fights --propose --write`);
      const r = pickAny(args[0]);
      // the trace's rows (ammo columns when it has them: a trace from before BL16 has none, and the outline still works)
      const rows = ammoRows(r) ?? parseTrace(traceText(r));
      const ms = routeMilestones(r.tl, lines);
      // the route the run fits among its category's routes (a route's cat, default none = UV Speed; 2026-12-07: fitting every category's
      // routes gave a UV Speed attempt UV Max's fights), or --route (any category)
      const routes = routesOf(doc);
      const catRoutes = routes.filter((x, i) => (doc.routes?.[i]?.cat ?? '') === o.cat);
      const kills = r.events.filter(e => e.type === 'kill').map(e => e.tic);
      if (!o.route && !catRoutes.length) fail(`fights.json has no routes for category ${o.cat}`);
      // the catalogue route (BL23 AC15): --route takes an id, a name or an id prefix (any category); without it the run fits among
      // the category's routes it follows by its units (finished routes first), else among all of them by fight progress
      const cat = catalogueRoutes(doc);
      let picked = null;
      if (o.route !== undefined) {
        if (cat.length) { try { picked = pickRoute(cat, o.route); } catch (e) { fail(e.message); } }
        else if (!routes.some(x => x.id === o.route)) fail(`no route ${o.route} in fights.json (routes: ${routes.map(x => x.id).join(', ')})`);
      }
      const progressOf = x => attemptProgress(ms, x.fights, { visits: visitsOf(r), kills, end: r.endTic, cause: r.end });
      const byId = id => routes.find(x => x.id === id);
      const catIds = new Set(catRoutes.map(x => x.id));
      const followed = picked ? [] : followedRoutes(cat.filter(x => catIds.has(x.id)), unitsOf(r), { attempt: r.kind === 'attempt' }).map(x => byId(x.id));
      const route = picked ? byId(picked.id) : o.route !== undefined ? byId(o.route)
        : bestRoute(followed.length ? followed : catRoutes, progressOf).route;
      const crt = cat.find(x => x.id === route.id);
      const steps = crt ? cutAfterLastUnit(outline(ms, route.fights, visitsOf(r)), crt) : outline(ms, route.fights, visitsOf(r));
      // an attempt ends with the fight it ended in (from its start there to the end of the attempt)
      if (r.kind === 'attempt') {
        const p = attemptProgress(ms, route.fights, { visits: visitsOf(r), kills, end: r.endTic, cause: r.end });
        const f = p.endedIn && route.fights.find(x => x.id === p.endedIn.id);
        if (f) steps.push({ kind: 'fight', ...f, tic: p.endedIn.start, start: p.endedIn.start, end: r.endTic, ended: r.end });
      }
      const g = o.weapons ? loadGame(r.wad || wad, r.complevel) : null;
      for (const s of steps) {
        if (s.kind !== 'fight') continue;
        s.stats = fightStats(rows, s);
        if (g) {
          const before = rows.filter(x => x.type === 'tic' && x.tic <= s.start).at(-1);
          s.weapons = compareFightWeapons({ kills: s.stats.kills, attacks: s.stats.attacks, ammo: s.stats.ammo,
            owned: ownedWeapons(r.events, s.start), weaponAtStart: before?.weapon ?? null,
            monsters: s.stats.stateIn.monsters, landed: s.stats.landed, blasts: s.stats.blasts }, g.game);
        }
      }
      const noFights = route.fights.length ? null : `no fights on ${route.id}: routes fights --propose ${r.name} --route ${route.id} --write`;
      if (noFights && o.json) console.error(noFights);
      const jsonSteps = steps.map(s => (s.kind !== 'fight' ? s : { ...renameKeys(s, TIC_SPAN),
        ...(s.stats ? { stats: { ...s.stats, ...(s.stats.ammo ? { ammo: renameKeys(s.stats.ammo, HELD) } : {}) } } : {}) }));
      if (o.json) { console.log(JSON.stringify(g ? { rows: jsonSteps, gameData: g.source, model: g.model, complevel: g.complevel } : { rows: jsonSteps }, null, 2)); break; }
      // weapons and ammo named the WAD's way (its balance.json over the Doom II names)
      const ob = readBalance(getConfig().runsDir, r.wad || wad);
      const slotName = w => ob.weapons[w]?.name ?? WEAPON_NAMES[w] ?? 'weapon ' + w;
      const ID_SLOT = Object.fromEntries(Object.entries(SLOT_TO_ID).map(([slot, id]) => [id, slot]));
      const idName = id => (id in ID_SLOT ? slotName(ID_SLOT[id]) : id);
      const ammoName = k => ob.ammo[k]?.name ?? k;
      const atk = a => Object.entries(a ?? {}).map(([w, n]) => `${slotName(w)} ${n}`).join(', ');
      const lineOut = [];
      for (const s of steps) {
        if (s.kind === 'milestone') { lineOut.push(`${formatTics(s.tic).padStart(8)}  ${s.id === 'start' ? 'start' : s.id}`); continue; }
        const st = s.stats;
        const span = s.ended ? `${s.ended === 'death' ? 'died' : 'reset'} after ${sec(s.end - s.start)} s` : `${sec(s.end - s.start)} s`;
        lineOut.push(`${formatTics(s.start).padStart(8)}  [${s.name}]  ${span}, ${st.kills.length} kills, ${st.damage} damage taken${atk(st.attacks) ? `, ${atk(st.attacks)}` : ''}`);
        if (s.weapons && s.weapons.actual.tics > 0) {
          const w = s.weapons;
          const eff = w.efficiency == null ? '' : `; with every attack hitting ${sec(w.model.tics)} s (efficiency ${Math.round(w.efficiency * 100)}%)`;
          lineOut.push(`            you: ${sec(w.actual.tics)} s of trigger time${eff}`);
          if (w.model.blasts) lineOut.push(`            ${slotName(4)}: ${w.model.blasts.used} blast${w.model.blasts.used === 1 ? '' : 's'} for ${w.model.blasts.kills} kill${w.model.blasts.kills === 1 ? '' : 's'} (counted per blast)`);
          for (const f of w.flags) lineOut.push(`            faster: ${idName(f.weapon)} alone ${sec(f.tics)} s (${sec(f.saving)} s faster${f.ammo ? `, ${Math.ceil(f.ammoNeeded)} of ${f.ammoAvailable} ${ammoName(f.ammo)}` : ''})${f.singleTarget ? ' [per target; better in a group]' : ''}`);
          if (w.unknown.length) lineOut.push(`            not counted: ${w.unknown.join(', ')}`);
        }
      }
      if (noFights) lineOut.push(noFights);
      console.log(lineOut.join('\n') + `\nend ${r.time}` + (g ? ` (${g.source} game data, ${g.model} numbers)` : ''));
      break;
    }
    case 'regions': {
      if (!regions) fail('no regions for this map: run node scripts/regions.mjs <map path> first');
      if (!pbRun) { noPb('regions', { rows: [] }); break; }
      // every run, attempts included. A region's time is all the run's time there, revisits too, so an attempt counts for
      // a region only once it was done with it: it reached the PB's next milestone after the PB's last tic there.
      // Where each attempt ended counts as a death or reset in that region
      const everyRun = all();
      const lastIn = new Map();
      pbRun.regionByTic.forEach((id, tic) => { if (id != null) lastIn.set(id, tic); });
      const doneBy = new Map([...lastIn].map(([id, tic]) => [id, pbRun.milestones.find(m => m.tic > tic)?.id ?? null]));
      const include = (r, id) => r.kind !== 'attempt' || (doneBy.get(id) != null && r.milestones.some(m => m.id === doneBy.get(id)));
      const ended = new Map();
      for (const r of everyRun) {
        if (r.kind !== 'attempt') continue;
        const id = r.regionByTic.slice(0, r.endTic + 1).findLast(x => x != null);
        if (id == null) continue;
        const e = ended.get(id) ?? { deaths: 0, resets: 0 };
        if (r.end === 'death') e.deaths++; else e.resets++;
        ended.set(id, e);
      }
      // the kills behind a time (judged case by case): kills made in the region, by the PB and by the best run
      const byName = new Map(everyRun.map(r => [r.name, r]));
      const killsIn = (r, id) => (r ? r.events.filter(e => e.type === 'kill' && r.regionAtTic.get(e.tic) === id).length : null);
      const rows = regionTimes(everyRun, pbRun.name, regions.list, { include })
        .map(({ name, ...r }) => ({ region: r.region, regionName: name, ...r, pbKills: r.pbTics == null ? null : killsIn(pbRun, r.region), bestKills: killsIn(byName.get(r.bestRun), r.region),
          ...(ended.get(r.region) ?? { deaths: 0, resets: 0 }), context: regions.context(r.region) }));
      const txt = rows.map(r => ({ ...r, name: r.regionName, pbFirstT: r.pbFirstTic == null ? '-' : formatTics(r.pbFirstTic), pbS: sec(r.pbTics), bestS: sec(r.bestTics),
        medianS: sec(r.medianTics), lossS: sec(r.lossTics), 'kills pb/best': `${r.pbKills ?? '-'}/${r.bestKills ?? '-'}` }));
      out({ rows }, rows, ['region', 'regionName', 'pbFirstTic', 'pbTics', 'bestTics', 'bestRun', 'pbKills', 'bestKills', 'medianTics', 'runs', 'lossTics', 'deaths', 'resets', 'context'],
        'time spent in each region (seconds), in the order the PB enters them; runs: finished runs and attempts that were done with the region; ' +
        'kills pb/best: kills made there (a best may do less work: judge case by case); deaths, resets: attempts that ended there; ' +
        'context: from its textures' + String.fromCharCode(10) +
        table(txt, ['name', 'pbFirstT', 'pbS', 'bestS', 'bestRun', 'kills pb/best', 'medianS', 'runs', 'lossS', 'deaths', 'resets', 'context']));
      break;
    }
  }
}

main();
