// BL24 AC12: every table command of the routes group prints --json as { rows, ...extras }, and the old top-level names
// (`routes`, `fights`) are gone. (routes regions is checked in query-cli.test.mjs, next to its region fixture.)
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { setup, json } from '../helpers/route-sandbox.mjs';
import { withRegions } from '../helpers/others-fixture.mjs';
import { assertShape } from '../helpers/json-shape.mjs';

describe('routes group --json: { rows, ...extras } (BL24 AC12)', () => {
  test('routes group --json: every table command is { rows, ...extras } and the old names are gone', async (t) => {
    const s = setup(t);
    withRegions(s.sb);

    await t.test('routes list', () => {
      const out = json(s.q('routes', 'list', '--cat', 'm', '--json'));
      assertShape(out, { extras: ['branches', 'none', 'noUnits', 'unnamedUnits'], gone: ['routes'] }, 'routes list');
      assert.deepEqual(out.rows.map(r => r.id), ['record', 'attempts-only']);
    });

    await t.test('routes list --match', () => {
      const out = json(s.q('routes', 'list', '--cat', 'm', '--match', 'someplayer/st04m604', '--json'));
      assertShape(out, { extras: ['run', 'units'], gone: ['routes'] }, 'routes list --match');
      assert.match(String(out.run), /st04m604/);
    });

    await t.test('routes fights --propose', () => {
      const out = json(s.q('routes', 'fights', '--propose', 'st04m602', '--cat', 'm', '--json'));
      assertShape(out, { extras: ['map', 'reference'], gone: ['fights'] }, 'routes fights --propose');
    });

    await t.test('routes deaths', () => {
      const out = json(s.q('routes', 'deaths', '--cat', 'm', '--json'));
      assertShape(out, { extras: ['total'], gone: ['routes'] }, 'routes deaths');
    });
  });
});
