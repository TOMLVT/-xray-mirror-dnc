// Static k-d tree over a flat xyz array, for nearest-point queries in the atlas build tools.
export class KDTree {
  /** pts: flat xyz. */
  constructor(pts) {
    this.p = pts;
    const n = pts.length / 3;
    this.idx = new Uint32Array(n);
    for (let i = 0; i < n; i++) this.idx[i] = i;
    this.nodes = []; // [start, end, axis, split, left, right]
    this.root = this.build(0, n, 0);
  }
  build(lo, hi, depth) {
    const id = this.nodes.length;
    this.nodes.push(null);
    if (hi - lo <= 8) {
      this.nodes[id] = [lo, hi, -1, 0, -1, -1];
      return id;
    }
    // Split on the widest axis at the median.
    let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = lo; i < hi; i++) for (let a = 0; a < 3; a++) {
      const v = this.p[this.idx[i] * 3 + a];
      if (v < mn[a]) mn[a] = v;
      if (v > mx[a]) mx[a] = v;
    }
    const axis = [0, 1, 2].reduce((b, a) => (mx[a] - mn[a] > mx[b] - mn[b] ? a : b), 0);
    const mid = (lo + hi) >> 1;
    this.select(lo, hi - 1, mid, axis);
    const split = this.p[this.idx[mid] * 3 + axis];
    const left = this.build(lo, mid, depth + 1);
    const right = this.build(mid, hi, depth + 1);
    this.nodes[id] = [lo, hi, axis, split, left, right];
    return id;
  }
  select(lo, hi, k, axis) {
    const idx = this.idx, p = this.p;
    while (hi > lo) {
      const pivot = p[idx[(lo + hi) >> 1] * 3 + axis];
      let i = lo, j = hi;
      while (i <= j) {
        while (p[idx[i] * 3 + axis] < pivot) i++;
        while (p[idx[j] * 3 + axis] > pivot) j--;
        if (i <= j) {
          const t = idx[i];
          idx[i] = idx[j];
          idx[j] = t;
          i++;
          j--;
        }
      }
      if (k <= j) hi = j;
      else if (k >= i) lo = i;
      else return;
    }
  }
  /** Index of the nearest point and its squared distance: [i, d2]. */
  nearest(x, y, z, maxD2 = Infinity) {
    let best = -1, bd = maxD2;
    const p = this.p, idx = this.idx, nodes = this.nodes;
    const stack = [this.root];
    while (stack.length) {
      const nd = nodes[stack.pop()];
      if (nd[2] < 0) {
        for (let i = nd[0]; i < nd[1]; i++) {
          const j = idx[i] * 3;
          const d = (p[j] - x) ** 2 + (p[j + 1] - y) ** 2 + (p[j + 2] - z) ** 2;
          if (d < bd) (bd = d), (best = idx[i]);
        }
        continue;
      }
      const v = nd[2] === 0 ? x : nd[2] === 1 ? y : z;
      const diff = v - nd[3];
      const near = diff < 0 ? nd[4] : nd[5];
      const far = diff < 0 ? nd[5] : nd[4];
      if (diff * diff < bd) stack.push(far);
      stack.push(near);
    }
    return [best, bd];
  }
}

