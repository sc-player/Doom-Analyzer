import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { MinHeap } from '../../scripts/lib/minheap.mjs';

describe('MinHeap', () => {
  test('pops items in order of cost, whatever order they went in', () => {
    const h = new MinHeap();
    const costs = [5, 3, 8, 1, 9, 2, 7, 3, 6, 4, 0, 10];
    for (const cost of costs) h.push({ cost });
    assert.equal(h.length, costs.length);
    const out = [];
    while (h.length) out.push(h.pop().cost);
    assert.deepEqual(out, [...costs].sort((a, b) => a - b));
  });

  test('an empty heap pops undefined; a single item comes back and leaves it empty', () => {
    const h = new MinHeap();
    assert.equal(h.pop(), undefined);
    h.push({ cost: 2, tag: 'x' });
    assert.equal(h.pop().tag, 'x');
    assert.equal(h.length, 0);
  });

  test('pushes between pops keep the order (a late cheap item goes first)', () => {
    const h = new MinHeap();
    [4, 6, 5].forEach(cost => h.push({ cost }));
    assert.equal(h.pop().cost, 4);
    h.push({ cost: 1 });
    assert.deepEqual([h.pop().cost, h.pop().cost, h.pop().cost], [1, 5, 6]);
  });
});
