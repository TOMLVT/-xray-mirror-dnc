// Places the layers on screen: a grid read like text, left to right and top to bottom.

export interface Box {
  /** Width and height in metres. */
  w: number;
  h: number;
  /** Narrowest column that still fits its name, in CSS pixels. */
  min: number;
}

export interface Area {
  /** Stage size and the space kept free at its edges, in CSS pixels. */
  w: number;
  h: number;
  top: number;
  bottom: number;
  side: number;
  /** Height kept under each layer for its name, and space between layers. */
  label: number;
  gap: number;
}

export interface Layout {
  /** Metres per CSS pixel at which everything fits. */
  scale: number;
  cols: number;
  /** Centre of each layer from the centre of the stage, in pixels, y upwards. */
  cells: { x: number; y: number; row: number }[];
}

export function layoutLayers(boxes: Box[], area: Area): Layout {
  const n = boxes.length;
  const availW = Math.max(40, area.w - 2 * area.side);
  const availH = Math.max(40, area.h - area.top - area.bottom);
  let best: { scale: number; cols: number; colW: number[]; rowH: number[]; min: number[] } | null = null;
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const colW = new Array<number>(cols).fill(0);
    const rowH = new Array<number>(rows).fill(0);
    const min = new Array<number>(cols).fill(0);
    boxes.forEach((b, i) => {
      min[i % cols] = Math.max(min[i % cols], b.min);
      colW[i % cols] = Math.max(colW[i % cols], b.w);
      rowH[Math.floor(i / cols)] = Math.max(rowH[Math.floor(i / cols)], b.h);
    });
    const freeH = availH - rows * area.label - (rows - 1) * area.gap;
    if (freeH < rows * 24) continue;
    // Smallest scale (metres per pixel) at which the columns fit, narrow ones widened to hold a name.
    const width = (s: number): number => colW.reduce((t, w, i) => t + Math.max(min[i], w / s), 0) + (cols - 1) * area.gap;
    if (cols > 1 && width(Infinity) > availW) continue;
    let lo = rowH.reduce((t, h) => t + h, 0) / freeH;
    if (width(lo) > availW) {
      let hi = lo * 2;
      while (width(hi) > availW && hi < lo * 1e6) hi *= 2;
      for (let k = 0; k < 40; k++) {
        const mid = (lo + hi) / 2;
        if (width(mid) > availW) lo = mid;
        else hi = mid;
      }
      lo = hi;
    }
    if (!best || lo < best.scale * 0.999) best = { scale: lo, cols, colW, rowH, min };
  }
  if (!best) {
    // No room even for the names: one row, as small as it takes.
    const colW = boxes.map((b) => b.w);
    const rowH = [Math.max(...boxes.map((b) => b.h))];
    best = { scale: Math.max(colW.reduce((t, w) => t + w, 0) / availW, rowH[0] / availH), cols: n, colW, rowH, min: boxes.map(() => 0) };
  }
  const { scale, cols } = best;
  const px = best.colW.map((w, i) => Math.max(best.min[i], w / scale));
  const py = best.rowH.map((h) => h / scale + area.label);
  const totalH = py.reduce((t, h) => t + h, 0) + (py.length - 1) * area.gap;
  const totalW = px.reduce((t, w) => t + w, 0) + (cols - 1) * area.gap;
  const midY = (area.bottom - area.top) / 2; // centre of the free space, from the stage centre, y up
  const at = (sizes: number[], i: number): number => sizes.slice(0, i).reduce((t, v) => t + v + area.gap, 0) + sizes[i] / 2;
  const cells = boxes.map((_, i) => {
    const row = Math.floor(i / cols);
    // A last row that is not full is centred.
    const inRow = Math.min(cols, n - row * cols);
    const rowW = px.slice(0, inRow).reduce((t, w) => t + w, 0) + (inRow - 1) * area.gap;
    return {
      x: at(px, i % cols) - (inRow < cols ? rowW : totalW) / 2,
      y: midY + totalH / 2 - at(py, row) + area.label / 2,
      row,
    };
  });
  return { scale, cols, cells };
}

/** Spread label heights so none overlap: each stays as near as it can to where it wants to be. */
export function spreadLabels(want: number[], heights: number[], lo: number, hi: number, gap: number): number[] {
  const out = want.slice();
  const order = want.map((_, i) => i).sort((a, b) => want[a] - want[b]);
  let y = lo;
  for (const i of order) {
    out[i] = Math.max(y + heights[i] / 2, want[i]);
    y = out[i] + heights[i] / 2 + gap;
  }
  y = hi;
  for (const i of order.reverse()) {
    out[i] = Math.min(y - heights[i] / 2, out[i]);
    y = out[i] - heights[i] / 2 - gap;
  }
  return out;
}
