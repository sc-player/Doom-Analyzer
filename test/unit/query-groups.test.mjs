// BL22 AC15: the flat commands are gone for good; the grouped dispatcher is checked as a whole.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { withSandbox } from '../helpers/sandbox.mjs';
import { mapWithOthers } from '../helpers/others-fixture.mjs';

const CLI = fileURLToPath(new URL('../../scripts/query.mjs', import.meta.url));
const MAP = 'strg/strg04';

const TABLES = {
  map: ['runs', 'deaths', 'attempts', 'regions', 'brief', 'weapons', 'pickups'],
  routes: ['list', 'regions', 'fights', 'build', 'deaths'],
  stats: ['regions', 'brief', 'sections', 'bursts', 'herding', 'groups', 'fights', 'attempts', 'weapons', 'pickups', 'ammo'],
  run: ['milestones', 'compare', 'pickups', 'sectors', 'route', 'ammo', 'outline', 'herding', 'groups', 'weapons'],
};

function setup(t) {
  const sb = withSandbox(t, {});
  mapWithOthers(sb);
  return sb;
}
function cli(sb, args) {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd: sb.root, env: { ...process.env, ...sb.env }, encoding: 'utf8', timeout: 30000 });
  return { code: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

// old flat name -> the places its error names
const OLD_FLAT = {
  brief: ['map brief', 'stats brief'], runs: ['map runs'], attempts: ['map attempts', 'stats attempts'], deaths: ['map deaths'],
  sections: ['stats sections'], bursts: ['stats bursts'], weapons: ['map weapons', 'stats weapons', 'run weapons'],
  herding: ['stats herding', 'run herding'], groups: ['stats groups', 'run groups'], fights: ['routes fights', 'stats fights'],
  regions: ['map regions', 'stats regions'], milestones: ['run milestones'], compare: ['run compare'], pickups: ['run pickups'],
  sectors: ['run sectors'], route: ['run route'], ammo: ['run ammo'], outline: ['run outline'],
};

describe('query CLI: the grouped command surface (BL22 AC15)', () => {
  test('every old flat command name is a usage error that says it moved and where to', (t) => {
    const sb = setup(t);
    for (const [name, places] of Object.entries(OLD_FLAT)) {
      const r = cli(sb, [MAP, name]);
      assert.equal(r.code, 1, `${name}: exit code`);
      assert.equal(r.stdout, '', `${name}: stdout`);
      assert.match(r.stderr, /moved/, name);
      for (const p of places) assert.ok(r.stderr.includes(p), `${name}: stderr names '${p}'`);
    }
  });

  test('flat `routes --cat m` is the needs-a-command usage error (routes is a group)', (t) => {
    const sb = setup(t);
    const r = cli(sb, [MAP, 'routes', '--cat', 'm']);
    assert.equal(r.code, 1);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /needs a command/);
  });

  test('every (group, command) of the final tables is known: never unknown command, never moved', (t) => {
    const sb = setup(t);
    for (const [group, names] of Object.entries(TABLES)) {
      for (const name of names) {
        const r = cli(sb, [MAP, group, name]);
        assert.doesNotMatch(r.stderr, /unknown command/, `${group} ${name}`);
        assert.doesNotMatch(r.stderr, /moved/, `${group} ${name}`);
      }
    }
  });

  test('--owner is taken by the aggregate commands and refused everywhere else', (t) => {
    const sb = setup(t);
    const accepted = [
      ['map', 'runs'], ['map', 'deaths'], ['map', 'attempts'], ['map', 'brief'], ['routes', 'list'], ['routes', 'regions'], ['routes', 'deaths'],
      ['stats', 'regions'], ['stats', 'brief'], ['stats', 'sections'], ['stats', 'bursts'], ['stats', 'herding'],
      ['stats', 'groups'], ['stats', 'attempts'], ['stats', 'weapons'], ['stats', 'pickups'], ['stats', 'ammo'], ['stats', 'fights', '--build'],
    ];
    for (const a of accepted) {
      const r = cli(sb, [MAP, ...a, '--owner', 'someplayer']);
      assert.ok(!(r.code === 1 && /--owner/.test(r.stderr)), `${a.join(' ')} takes --owner: ${r.stderr}`);
      assert.doesNotMatch(r.stderr, /unknown command/, a.join(' '));
    }
    const refused = [
      ['map', 'regions'], ['map', 'weapons'], ['map', 'pickups'], ['routes', 'fights'], ['stats', 'fights'], ['routes', 'list', '--match', 'st04m601'],
      ...TABLES.run.map(c => ['run', c, 'st04m601']),
    ];
    for (const a of refused) {
      const r = cli(sb, [MAP, ...a, '--owner', 'someplayer']);
      assert.equal(r.code, 1, `${a.join(' ')} refuses --owner`);
      assert.match(r.stderr, /--owner/, a.join(' '));
      assert.doesNotMatch(r.stderr, /unknown command/, a.join(' '));
    }
  });

  test('a group with no command lists exactly its commands, and the usage text lists every pair', (t) => {
    const sb = setup(t);
    for (const [group, names] of Object.entries(TABLES)) {
      const r = cli(sb, [MAP, group]);
      assert.equal(r.code, 1, group);
      const line = r.stderr.split(/\r?\n/).find(l => l.includes('needs a command'));
      assert.ok(line, `${group}: a 'needs a command' line`);
      const listed = line.slice(line.indexOf(':') + 1).split(',').map(s => s.trim()).filter(Boolean);
      assert.deepEqual([...listed].sort(), [...names].sort(), group);
    }
    const none = cli(sb, []);
    const text = none.stdout + none.stderr;
    for (const [group, names] of Object.entries(TABLES)) {
      for (const name of names) assert.ok(text.includes(`${group} ${name}`), `usage lists '${group} ${name}'`);
    }
  });

  test('the temporary flat-command lists are deleted from scripts/query.mjs', () => {
    const src = readFileSync(fileURLToPath(new URL('../../scripts/query.mjs', import.meta.url)), 'utf8');
    assert.ok(!src.includes('LEGACY_FLAT'), 'LEGACY_FLAT is gone');
    assert.ok(!src.includes('OWNER_COMMANDS'), 'OWNER_COMMANDS is gone');
  });
});

// code review of BL22: --owner is a player name for every command that takes it
describe('query CLI: the --owner name format (BL22 review)', () => {
  test('a bad --owner name is a usage error on every command that takes --owner, routes list included', (t) => {
    const sb = setup(t);
    for (const args of [['map', 'runs'], ['routes', 'list'], ['stats', 'sections'], ['stats', 'brief'], ['map', 'brief']]) {
      for (const bad of ['../x', 'Bad_Name']) {
        const r = cli(sb, [MAP, ...args, '--owner', bad, ...(args[0] === 'map' && args[1] === 'brief' ? [] : ['--cat', 'm'])]);   // BL24: map brief takes no --cat
        assert.equal(r.code, 1, args.join(' ') + ' ' + bad);
        assert.match(r.stderr, /--owner: a player name/, args.join(' ') + ' ' + bad);
        assert.equal(r.stdout, '');
      }
    }
  });
});
