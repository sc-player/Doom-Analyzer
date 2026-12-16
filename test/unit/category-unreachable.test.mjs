// A map that makes some kills or secrets impossible (user, 2026-12-16: Holy Hell MAP01 has 24 barons in closets the
// mapper sealed, and its one secret is only reachable from MAP02 and MAP05): a max run there misses exactly that many.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { INDEX_COLUMNS, satisfiedCategories, parseUnreachable, withReplay, recomputeSatisfied, indexRow } from '../../scripts/lib/category.mjs';
import { buildDemo } from '../helpers/build-demo.mjs';

// dsda-doom's analysis flags for a UV run that finished with 24 monsters and the only secret missed
const flags = over => ({ skill: 4, nomonsters: 0, respawn: 0, fast: 0, pacifist: 0, stroller: 0, '100k': 0, '100s': 0,
  missed_monsters: 24, tyson_weapons: 0, turbo: 0, reborn: 0, solo_net: 0, coop_spawns: 0, category: 'UV Speed',
  any_secrets: 1, any_counted_monsters: 1, any_monsters: 1, ...over });
const TOTALS = { kills: '6727/6751', secrets: '0/1' };
const ALLOW = { kills: 24, secrets: 1, monsters: [] };

describe('satisfiedCategories with an allowance for impossible kills and secrets', () => {
  test('a run that missed exactly the impossible kills and secrets satisfies UV Max', () => {
    assert.deepEqual(satisfiedCategories(flags(), TOTALS, ALLOW), ['m']);
  });

  test('without an allowance the same run satisfies nothing (the engine counts the missed ones)', () => {
    assert.deepEqual(satisfiedCategories(flags(), TOTALS), []);
    assert.deepEqual(satisfiedCategories(flags(), TOTALS, { kills: 0, secrets: 0, monsters: [] }), []);
  });

  test('one more missed monster than the allowance is not UV Max', () => {
    assert.deepEqual(satisfiedCategories(flags({ missed_monsters: 25 }), { kills: '6726/6751', secrets: '0/1' }, ALLOW), []);
  });

  test('a missed secret beyond the allowance is not UV Max', () => {
    assert.deepEqual(satisfiedCategories(flags(), { kills: '6727/6751', secrets: '1/3' }, { kills: 24, secrets: 1, monsters: [] }), []);
    assert.deepEqual(satisfiedCategories(flags(), { kills: '6727/6751', secrets: '2/3' }, { kills: 24, secrets: 1, monsters: [] }), ['m']);
  });

  test('the allowance counts for the other max-style codes: UV Fast, UV Tyson and NoMo 100S', () => {
    assert.deepEqual(satisfiedCategories(flags({ fast: 1 }), TOTALS, ALLOW), ['f']);
    assert.deepEqual(satisfiedCategories(flags({ tyson_weapons: 1 }), TOTALS, ALLOW), ['m', 't']);
    assert.deepEqual(satisfiedCategories(flags({ nomonsters: 1, missed_monsters: 0 }), TOTALS, ALLOW), ['o', 'os']);
  });

  test('a run that found everything still satisfies UV Max with an allowance', () => {
    assert.deepEqual(satisfiedCategories(flags({ missed_monsters: 0, '100s': 1, '100k': 1 }), { kills: '6751/6751', secrets: '1/1' }, ALLOW), ['m']);
  });
});

describe('parseUnreachable (unreachable.json)', () => {
  test('counts and the thing ids of the impossible monsters', () => {
    const { allowance, problems } = parseUnreachable({ kills: 3, secrets: 1, monsters: [10, 11, 12], note: 'sealed closets' });
    assert.deepEqual(problems, []);
    assert.deepEqual(allowance, { kills: 3, secrets: 1, monsters: [10, 11, 12] });
  });

  test('missing keys are zero, and no file or null is no allowance', () => {
    assert.deepEqual(parseUnreachable({ secrets: 1 }).allowance, { kills: 0, secrets: 1, monsters: [] });
    assert.deepEqual(parseUnreachable(null), { allowance: { kills: 0, secrets: 0, monsters: [] }, problems: [] });
  });

  test('a count that disagrees with the listed ids, a negative or fractional count, an unknown key or a non-object is reported', () => {
    assert.match(parseUnreachable({ kills: 2, monsters: [1, 2, 3] }).problems.join(';'), /kills 2 but 3 monsters listed/);
    assert.match(parseUnreachable({ kills: -1 }).problems.join(';'), /kills must be a whole number >= 0/);
    assert.match(parseUnreachable({ secrets: 1.5 }).problems.join(';'), /secrets must be a whole number >= 0/);
    assert.match(parseUnreachable({ monsters: ['a'] }).problems.join(';'), /monsters must be whole thing ids/);
    assert.match(parseUnreachable({ bogus: 1 }).problems.join(';'), /unknown key "bogus"/);
    assert.match(parseUnreachable([1]).problems.join(';'), /must be a JSON object/);
  });

  test('a problem file gives no allowance, so a run is never passed on a broken file', () => {
    assert.deepEqual(parseUnreachable({ kills: -1, secrets: 1 }).allowance, { kills: 0, secrets: 0, monsters: [] });
  });
});

describe('withReplay and recomputeSatisfied with an allowance', () => {
  const buf = buildDemo({ tics: 400 });
  const mtime = new Date('2026-12-14T05:14:33.976Z');
  const base = () => indexRow({ path: 'C:\\demos\\holyhell\\HolyHell01\\HolyHell01m-02176.lmp', buf, mtime });
  const PLAY = { file: 'HolyHell01m-02176.lmp', finished: true, map: 'MAP01', time: '44:53.57', timeTics: 94275,
    kills: '6727/6751', items: '35/47', secrets: '0/1', category: 'UV Speed', message: '', analysis: flags() };

  test('withReplay gives the max code and no category note when the allowance covers what was missed', () => {
    const out = withReplay(base(), PLAY, ALLOW);
    assert.equal(out.satisfied, 'm');
    assert.equal(out.check, '');
    assert.deepEqual(Object.keys(out), INDEX_COLUMNS);
  });

  test('withReplay without an allowance keeps the old answer and its note', () => {
    const out = withReplay(base(), PLAY);
    assert.equal(out.satisfied, '');
    assert.match(out.check, /does not satisfy m \(satisfied: none\)/);
  });

  test('recomputeSatisfied fixes the satisfied codes and drops the category note of a finished row', () => {
    const old = withReplay(base(), PLAY);
    const [out] = recomputeSatisfied([old], ALLOW, () => flags());
    assert.equal(out.satisfied, 'm');
    assert.equal(out.check, '');
  });

  test('recomputeSatisfied with no allowance returns the rows as they are', () => {
    const old = withReplay(base(), PLAY);
    const rows = [old];
    assert.equal(recomputeSatisfied(rows, { kills: 0, secrets: 0, monsters: [] }, () => flags()), rows);
  });

  test('recomputeSatisfied leaves unfinished rows and rows with no stored analysis alone, and keeps other checks', () => {
    const unfinished = { ...base(), finished: 'false' };
    const noAnalysis = { ...withReplay(base(), PLAY), check: 'complevel 2 (most holyhell demos: 9)' };
    const out = recomputeSatisfied([unfinished, noAnalysis], ALLOW, r => (r === noAnalysis ? null : flags()));
    assert.deepEqual(out, [unfinished, noAnalysis]);
    const withNote = { ...withReplay(base(), PLAY), check: 'complevel 2 (most holyhell demos: 9); category: the finished run does not satisfy m (satisfied: none)' };
    const [fixed] = recomputeSatisfied([withNote], ALLOW, () => flags());
    assert.equal(fixed.check, 'complevel 2 (most holyhell demos: 9)');
    assert.equal(fixed.satisfied, 'm');
  });

  test('recomputeSatisfied does not mutate its input', () => {
    const old = withReplay(base(), PLAY);
    const copy = structuredClone(old);
    recomputeSatisfied([old], ALLOW, () => flags());
    assert.deepEqual(old, copy);
  });
});

