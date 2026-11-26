import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { formatTics, parseTime, demoNumber, TICRATE } from '../../scripts/lib/demo.mjs';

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
