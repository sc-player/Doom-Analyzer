// A binary min-heap on the `cost` of its items (the shortest-walk search in regions.mjs). Pure.
export class MinHeap {
  #items = [];

  get length() { return this.#items.length; }

  push(item) {
    const h = this.#items;
    h.push(item);
    for (let i = h.length - 1; i > 0;) {
      const up = (i - 1) >> 1;
      if (h[up].cost <= h[i].cost) break;
      [h[up], h[i]] = [h[i], h[up]]; i = up;
    }
  }

  // the item with the least cost (the earliest pushed of equals is not guaranteed), undefined when empty
  pop() {
    const h = this.#items;
    const top = h[0], last = h.pop();
    if (h.length) {
      h[0] = last;
      for (let i = 0;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < h.length && h[l].cost < h[m].cost) m = l;
        if (r < h.length && h[r].cost < h[m].cost) m = r;
        if (m === i) break;
        [h[m], h[i]] = [h[i], h[m]]; i = m;
      }
    }
    return top;
  }
}
