// BL24 AC1-AC3: every query command declares the options it takes; an option outside the list is a usage error.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { withSandbox } from '../helpers/sandbox.mjs';
import { mapWithOthers } from '../helpers/others-fixture.mjs';

const CLI = fileURLToPath(new URL('../../scripts/query.mjs', import.meta.url));
const SRC = readFileSync(CLI, 'utf8');
const MAP = 'strg/strg04';
const RUN = 'st04m601';
const USAGE_TEXT = 'usage: node scripts/query.mjs';

// Decision (user, 2026-12-14): --detail and --finished are taken by every command that loads runs; only the map-level
// commands that read no runs (map regions, map weapons, map pickups, map brief) refuse them. json and csv: all commands.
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
const TABLES = {
  map: ['runs', 'deaths', 'attempts', 'regions', 'brief', 'weapons', 'pickups'],
  routes: ['list', 'regions', 'fights', 'build', 'deaths'],
  stats: ['regions', 'brief', 'sections', 'bursts', 'herding', 'groups', 'fights', 'attempts', 'weapons', 'pickups', 'ammo'],
  run: ['milestones', 'compare', 'pickups', 'sectors', 'route', 'ammo', 'outline', 'herding', 'groups', 'weapons'],
};
const PAIRS = Object.entries(TABLES).flatMap(([g, names]) => names.map(n => [g, n]));

const BOOLEANS = new Set(['all', 'weapons', 'finished', 'detail', 'propose', 'write', 'build', 'describe']);
const ARG = { cat: 'm', by: 'regions', n: '3', things: '710', from: 'start', to: 'x', route: 'r', match: 'x', owner: 'p', 'min-kills': '1' };
const optArgs = names => names.flatMap(o => (BOOLEANS.has(o) ? [`--${o}`] : [`--${o}`, ARG[o]]));

function setup(t) {
  const sb = withSandbox(t, {});
  mapWithOthers(sb);
  return sb;
}
function cli(sb, args) {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd: sb.root, env: { ...process.env, ...sb.env }, encoding: 'utf8', timeout: 30000 });
  return { code: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}
// the command's own required arguments / flags (existing checks that run before the option table)
function base(group, name) {
  const a = [MAP, group, name];
  if (group === 'run') a.push(RUN);
  if (group === 'routes' && name === 'fights') a.push('--propose');
  return a;
}
function refuse(r, group, name, opt, label) {
  assert.equal(r.code, 1, `${label}: exit code (stderr: ${r.stderr.split('\n')[0]})`);
  assert.equal(r.stdout, '', `${label}: stdout`);
  assert.ok(r.stderr.startsWith(`${group} ${name} takes no --${opt}`), `${label}: stderr starts with '${group} ${name} takes no --${opt}', got: ${r.stderr.split('\n')[0]}`);
  assert.ok(r.stderr.includes(USAGE_TEXT), `${label}: usage text`);
}
function accept(r, label) {
  assert.doesNotMatch(r.stderr, /takes no --/, label);
}
// an option the command does not take (n, or by regions where n is taken)
const stranger = (group, name) => (OPTIONS[`${group} ${name}`].includes('n') ? ['by', 'regions'] : ['n', '3']);

// variants of "all the declared options" where existing checks exclude some together
const VARIANTS = {
  'routes list': [['cat', 'finished', 'detail', 'owner'], ['cat', 'match', 'route', 'finished', 'detail']],
  'routes fights': [['propose', 'write', 'route', 'min-kills', 'cat', 'finished', 'detail']],
};

describe('query CLI: declared options (BL24 AC1, AC2)', () => {
  test('map and run commands take their declared options', (t) => {
    const sb = setup(t);
    for (const [group, name] of PAIRS.filter(([g]) => g === 'map' || g === 'run')) {
      const takes = OPTIONS[`${group} ${name}`];
      const r = cli(sb, [...base(group, name), ...optArgs(takes.filter(o => !(group === 'run' && o === 'owner')))]);
      accept(r, `${group} ${name} ${takes.join(',')}`);
    }
  });

  test('map and run commands refuse an undeclared option', (t) => {
    const sb = setup(t);
    for (const [group, name] of PAIRS.filter(([g]) => g === 'map' || g === 'run')) {
      const [opt, val] = stranger(group, name);
      refuse(cli(sb, [...base(group, name), `--${opt}`, val]), group, name, opt, `${group} ${name} --${opt}`);
    }
  });

  test('each AC1 example is refused', (t) => {
    const sb = setup(t);
    const cases = [
      [['map', 'regions', '--cat', 'm'], 'map', 'regions', 'cat'],
      [['map', 'brief', '--finished'], 'map', 'brief', 'finished'],
      [['map', 'pickups', '--by', 'regions'], 'map', 'pickups', 'by'],
      [['run', 'milestones', RUN, '--by', 'regions'], 'run', 'milestones', 'by'],
      [['map', 'weapons', '--detail'], 'map', 'weapons', 'detail'],
      [['run', 'sectors', RUN, '--weapons'], 'run', 'sectors', 'weapons'],
    ];
    for (const [args, g, n, opt] of cases) refuse(cli(sb, [MAP, ...args]), g, n, opt, args.join(' '));
  });

  test('every run command refuses an option of another run command', (t) => {
    const sb = setup(t);
    const cases = [
      [['run', 'route', RUN, '--all'], 'route', 'all'],
      [['run', 'ammo', RUN, '--from', 'start'], 'ammo', 'from'],
      [['run', 'compare', RUN, '--route', 'r'], 'compare', 'route'],
      [['run', 'pickups', RUN, '--to', 'x'], 'pickups', 'to'],
    ];
    for (const [args, n, opt] of cases) refuse(cli(sb, [MAP, ...args]), 'run', n, opt, args.join(' '));
  });

  test("an explicit --cat '' counts as given", (t) => {
    const sb = setup(t);
    for (const extra of [['--cat', ''], ['--cat='], ['--cat=m']]) {
      refuse(cli(sb, [MAP, 'map', 'regions', ...extra]), 'map', 'regions', 'cat', `map regions ${extra.join(' ')}`);
    }
  });

  test('no --cat is not "given"', (t) => {
    const sb = setup(t);
    accept(cli(sb, [MAP, 'map', 'regions']), 'map regions');
    accept(cli(sb, [MAP, 'map', 'weapons', '--json']), 'map weapons --json');
  });

  test('json and csv are taken by every command', (t) => {
    const sb = setup(t);
    for (const [group, name] of PAIRS) {
      for (const f of ['--json', '--csv']) accept(cli(sb, [...base(group, name), f]), `${group} ${name} ${f}`);
    }
  });

  test('the usage error is raised before any data is read', (t) => {
    const sb = withSandbox(t, {});
    const r = cli(sb, ['nowad/nomap99', 'map', 'regions', '--cat', 'm']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /takes no --cat/);
    assert.doesNotMatch(r.stderr, /no map data/);
  });

  test('routes and stats commands take their declared options', (t) => {
    const sb = setup(t);
    for (const [group, name] of PAIRS.filter(([g]) => g === 'routes' || g === 'stats')) {
      const key = `${group} ${name}`;
      const variants = VARIANTS[key] ?? [OPTIONS[key]];
      for (const v of variants) accept(cli(sb, [...base(group, name), ...optArgs(v)]), `${key} ${v.join(',')}`);
    }
    accept(cli(sb, [MAP, 'stats', 'fights', '--build', '--describe', '--route', 'r', '--owner', 'p', '--cat', 'm', '--finished', '--detail']), 'stats fights build variant');
  });

  test('routes and stats commands refuse an undeclared option', (t) => {
    const sb = setup(t);
    for (const [group, name] of PAIRS.filter(([g]) => g === 'routes' || g === 'stats')) {
      const [opt, val] = stranger(group, name);
      refuse(cli(sb, [...base(group, name), `--${opt}`, val]), group, name, opt, `${group} ${name} --${opt}`);
    }
  });

  test('each AC2 example is refused', (t) => {
    const sb = setup(t);
    const cases = [
      [['stats', 'pickups', '--by', 'regions'], 'stats', 'pickups', 'by'],
      [['stats', 'sections', '--n', '3'], 'stats', 'sections', 'n'],
      [['stats', 'regions', '--things', '1'], 'stats', 'regions', 'things'],
      [['stats', 'ammo', '--route', 'r'], 'stats', 'ammo', 'route'],
      [['routes', 'deaths', '--all'], 'routes', 'deaths', 'all'],
      [['stats', 'attempts', '--all'], 'stats', 'attempts', 'all'],
      [['stats', 'bursts', '--by', 'regions'], 'stats', 'bursts', 'by'],
      [['routes', 'list', '--by', 'regions'], 'routes', 'list', 'by'],
    ];
    for (const [args, g, n, opt] of cases) refuse(cli(sb, [MAP, ...args]), g, n, opt, args.join(' '));
    const r = cli(sb, [MAP, 'routes', 'build', '--owner', 'x']);
    assert.equal(r.code, 1);
    assert.ok(r.stderr.startsWith('routes build takes no --owner'), r.stderr.split('\n')[0]);
  });

  test('routes build rejects options it does not take', (t) => {
    const sb = setup(t);
    for (const [opt, val] of [['route', 'r'], ['all'], ['n', '3'], ['owner', 'p']]) {
      refuse(cli(sb, [MAP, 'routes', 'build', `--${opt}`, ...(val ? [val] : [])]), 'routes', 'build', opt, `routes build --${opt}`);
    }
  });

  test('stats fights keeps build, describe, owner, cat', (t) => {
    const sb = setup(t);
    accept(cli(sb, [MAP, 'stats', 'fights', '--build', '--owner', 'p', '--cat', 'm']), 'build owner cat');
    accept(cli(sb, [MAP, 'stats', 'fights', '--describe']), 'describe');
    accept(cli(sb, [MAP, 'stats', 'fights', '--route', 'r']), 'route');
  });

  test('stats fights accepts an explicit empty cat (category.mjs argv)', (t) => {
    const sb = setup(t);
    for (const extra of [[], ['--owner', 'p']]) {
      const r = cli(sb, [MAP, 'stats', 'fights', '--build', '--cat', '', ...extra]);
      accept(r, `stats fights --build --cat '' ${extra.join(' ')}`);
    }
  });

  test("category.mjs's two calls stay accepted", (t) => {
    const sb = setup(t);
    accept(cli(sb, [MAP, 'routes', 'build']), 'routes build');
    accept(cli(sb, [MAP, 'stats', 'fights', '--build', '--cat', '']), 'stats fights --build --cat ""');
    accept(cli(sb, [MAP, 'stats', 'fights', '--build', '--cat', '', '--owner', 'p']), 'with owner');
  });

  test('stats fights refuses an option of another command', (t) => {
    const sb = setup(t);
    for (const [opt, val] of [['all'], ['by', 'regions'], ['match', 'x']]) {
      refuse(cli(sb, [MAP, 'stats', 'fights', `--${opt}`, ...(val ? [val] : [])]), 'stats', 'fights', opt, `stats fights --${opt}`);
    }
  });

  test('existing cross-option messages keep their text', (t) => {
    const sb = setup(t);
    const msg = (args, re, notRe) => {
      const r = cli(sb, [MAP, ...args]);
      assert.equal(r.code, 1, args.join(' '));
      assert.match(r.stderr, re, args.join(' '));
      if (notRe) assert.doesNotMatch(r.stderr, notRe, args.join(' '));
    };
    msg(['stats', 'fights', '--propose'], /drafting is/, /takes no --propose/);
    msg(['stats', 'fights', '--write'], /drafting is/, /takes no --write/);
    msg(['stats', 'fights', '--propose'], /routes fights --propose/);
    msg(['routes', 'fights'], /drafts the catalogue/);
    msg(['routes', 'list', '--match', 'x', '--owner', 'p'], /cannot be combined/);
    msg(['stats', 'fights', '--owner', 'p'], /takes it only with --build/);
    msg(['routes', 'list', '--match', 'x', '--by', 'regions'], /routes list takes no --by: use routes regions/, /drop --by regions/);
    msg(['stats', 'herding', RUN], /takes no run/);
    msg(['run', 'herding'], /needs a run/);
  });

  test('a bad value is still its own error', (t) => {
    const sb = setup(t);
    let r = cli(sb, [MAP, 'stats', 'bursts', '--cat', 'm', '--n', '1']);
    assert.match(r.stderr, /--n must be a whole number/);
    r = cli(sb, [MAP, 'run', 'compare', RUN, '--by', 'x', '--cat', 'm']);
    assert.match(r.stderr, /--by must be/);
  });

  test('the table covers every GROUPS command', () => {
    const at = SRC.indexOf('const OPTIONS');
    assert.ok(at >= 0, 'const OPTIONS found in scripts/query.mjs');
    const block = SRC.slice(at);
    for (const [group, name] of PAIRS) {
      assert.ok(block.includes(`'${group} ${name}'`), `OPTIONS has a key '${group} ${name}'`);
    }
    assert.deepEqual(Object.keys(OPTIONS).sort(), PAIRS.map(p => p.join(' ')).sort(), 'this test table covers every command');
  });
});

describe('query CLI: --owner and --json/--csv in the table (BL24 AC3)', () => {
  const ownerTakers = Object.keys(OPTIONS).filter(k => OPTIONS[k].includes('owner'));

  test('--owner is refused with its existing reason on each refusing command', (t) => {
    const sb = setup(t);
    const cases = [
      [['map', 'regions'], 'map regions', 'the listing is map-level'],
      [['map', 'weapons'], 'map weapons', 'the reference is map-level'],
      [['map', 'pickups'], 'map pickups', 'the listing is map-level'],
      [['routes', 'fights', '--propose'], 'routes fights', 'a run is named <player>/<run>'],
      [['routes', 'build'], 'routes build', 'the catalogue is built from every owner'],
    ];
    for (const [args, key, reason] of cases) {
      const r = cli(sb, [MAP, ...args, '--owner', 'someplayer']);
      assert.equal(r.code, 1, key);
      assert.equal(r.stdout, '', key);
      assert.ok(r.stderr.includes(`${key} takes no --owner: ${reason}`), `${key}: ${r.stderr.split('\n')[0]}`);
    }
  });

  test('every run command refuses --owner with the run reason', (t) => {
    const sb = setup(t);
    for (const c of TABLES.run) {
      const r = cli(sb, [MAP, 'run', c, RUN, '--owner', 'p']);
      assert.equal(r.code, 1, c);
      assert.ok(r.stderr.includes(`run ${c} takes no --owner: a run is named <player>/<run>`), `run ${c}: ${r.stderr.split('\n')[0]}`);
    }
  });

  test('--owner is accepted exactly where declared', (t) => {
    const sb = setup(t);
    for (const key of ownerTakers) {
      const [group, name] = key.split(' ');
      const extra = key === 'stats fights' ? ['--build'] : [];
      const r = cli(sb, [...base(group, name), ...extra, '--owner', 'someplayer']);
      assert.doesNotMatch(r.stderr, /takes no --owner/, key);
      assert.doesNotMatch(r.stderr, /--owner:/, key);
    }
  });

  test('--owner is refused on every command without it in the table', (t) => {
    const sb = setup(t);
    const refusers = new Set();
    for (const [group, name] of PAIRS) {
      const key = `${group} ${name}`;
      const extra = key === 'stats fights' ? ['--build'] : [];
      const r = cli(sb, [...base(group, name), ...extra, '--owner', 'p']);
      if (/takes no --owner/.test(r.stderr)) refusers.add(key);
    }
    assert.deepEqual([...refusers].sort(), PAIRS.map(p => p.join(' ')).filter(k => !ownerTakers.includes(k)).sort());
  });

  test('owner conditions keep their messages', (t) => {
    const sb = setup(t);
    let r = cli(sb, [MAP, 'stats', 'fights', '--owner', 'p']);
    assert.match(r.stderr, /takes it only with --build/);
    r = cli(sb, [MAP, 'routes', 'list', '--match', 'x', '--owner', 'p']);
    assert.match(r.stderr, /cannot be combined/);
    for (const key of ownerTakers) {
      const [group, name] = key.split(' ');
      const extra = key === 'stats fights' ? ['--build'] : [];
      for (const bad of ['../x', 'Bad_Name']) {
        r = cli(sb, [...base(group, name), ...extra, '--owner', bad]);
        assert.equal(r.code, 1, `${key} ${bad}`);
        assert.match(r.stderr, /--owner: a player name/, `${key} ${bad}`);
      }
    }
  });

  test('OWNER_RULES and OWNER_REFUSED are gone', () => {
    assert.ok(!SRC.includes('OWNER_RULES'), 'OWNER_RULES is gone');
    assert.ok(!SRC.includes('OWNER_REFUSED'), 'OWNER_REFUSED is gone');
    assert.ok(SRC.includes('const OPTIONS'), 'const OPTIONS exists');
  });

  test('--json with --csv is a usage error', (t) => {
    const sb = setup(t);
    for (const args of [['map', 'runs'], ['map', 'regions'], ['routes', 'list'], ['stats', 'sections'], ['run', 'route', RUN]]) {
      const r = cli(sb, [MAP, ...args, '--json', '--csv']);
      assert.equal(r.code, 1, args.join(' '));
      assert.equal(r.stdout, '', args.join(' '));
      assert.match(r.stderr, /--json and --csv/, args.join(' '));
      assert.ok(r.stderr.includes(USAGE_TEXT), `${args.join(' ')}: usage text`);
    }
  });

  test('--json alone and --csv alone are not errors', (t) => {
    const sb = setup(t);
    for (const args of [['map', 'regions', '--json'], ['map', 'regions', '--csv'], ['map', 'weapons', '--csv']]) {
      const r = cli(sb, [MAP, ...args]);
      assert.doesNotMatch(r.stderr, /--json and --csv/, args.join(' '));
    }
  });

  test('--json with --csv is refused before the data is read', (t) => {
    const sb = withSandbox(t, {});
    const r = cli(sb, ['nowad/nomap99', 'map', 'runs', '--json', '--csv']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /--json and --csv/);
    assert.doesNotMatch(r.stderr, /no map data/);
  });
});
