// BL24 AC11/AC12: the shape of a table command's JSON: an object `{ rows, ...extras }`.
import assert from 'node:assert/strict';

// `out` must be a plain object with a `rows` array (at least `min` long), exactly the keys
// `rows` + `extras`, and every name in `gone` undefined (the old top-level names).
export function assertShape(out, { extras = [], gone = [], min = 1 } = {}, label = '') {
  const tag = label ? `${label}: ` : '';
  assert.ok(out !== null && typeof out === 'object' && !Array.isArray(out),
    `${tag}expected object with rows, got ${Array.isArray(out) ? 'array' : typeof out}`);
  assert.ok(Array.isArray(out.rows), `${tag}rows is not an array (keys: ${Object.keys(out).join(',')})`);
  assert.ok(out.rows.length >= min, `${tag}rows has ${out.rows.length} entries, expected at least ${min}`);
  assert.deepEqual(Object.keys(out).sort(), ['rows', ...extras].sort(), `${tag}top-level keys`);
  for (const name of gone) assert.equal(out[name], undefined, `${tag}old key "${name}" is still there`);
}
