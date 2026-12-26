/**
 * Pure flow-aware layout & flow-retargeting utilities for splitting an organ into cards inside a frame
 * on a blank board, and collapsing a split frame back to its original organ. No DOM in here.
 */

import type { FlowConnector, FlowPort } from "./flowModel";
import type { Pt, Rect } from "./model";

export interface SplitLayoutLink {
  from: number;
  to: number;
  label: string;
}

export interface SplitLayoutResult {
  /** Centre of each part (indexed by original part index 0..count-1), relative to [0, 0]. */
  centers: Pt[];
  /** Frame rectangle hugging all cards, card titles, and outer flow arcs, relative to [0, 0]. */
  frame: Rect;
  /** Optional pinned ports per link (only pinned when skipping an intermediate card in a row/column). */
  ports: { fromPort?: FlowPort; toPort?: FlowPort }[];
  cols: number;
  rows: number;
}

function chooseCols(n: number): number {
  if (n <= 3) return Math.max(1, n);
  if (n === 4) return 2;
  if (n <= 6) return 3;
  if (n === 8) return 4;
  if (n <= 9) return 3;
  if (n <= 12) return 4;
  return Math.ceil(Math.sqrt(n * 1.25));
}

/** 2D orientation test for segment intersection. */
function cross2(o: Pt, a: Pt, b: Pt): number {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}

function segmentsCross(a1: Pt, a2: Pt, b1: Pt, b2: Pt): boolean {
  const c1 = cross2(a1, a2, b1);
  const c2 = cross2(a1, a2, b2);
  const c3 = cross2(b1, b2, a1);
  const c4 = cross2(b1, b2, a2);
  return ((c1 > 0 && c2 < 0) || (c1 < 0 && c2 > 0)) && ((c3 > 0 && c4 < 0) || (c3 < 0 && c4 > 0));
}

/** Build a flow-friendly initial ordering by grouping connected components and ordering sources before sinks. */
function componentOrder(n: number, links: readonly SplitLayoutLink[]): number[] {
  const adj: number[][] = Array.from({ length: n }, () => []);
  const outDeg = new Int32Array(n);
  const inDeg = new Int32Array(n);
  const outEdges: number[][] = Array.from({ length: n }, () => []);
  for (const l of links) {
    if (l.from < 0 || l.from >= n || l.to < 0 || l.to >= n || l.from === l.to) continue;
    adj[l.from].push(l.to);
    adj[l.to].push(l.from);
    outEdges[l.from].push(l.to);
    outDeg[l.from]++;
    inDeg[l.to]++;
  }

  // Extract undirected connected components.
  const seen = new Uint8Array(n);
  const comps: number[][] = [];
  for (let i = 0; i < n; i++) {
    if (seen[i]) continue;
    const comp: number[] = [];
    const q = [i];
    seen[i] = 1;
    while (q.length) {
      const u = q.shift()!;
      comp.push(u);
      for (const v of adj[u]) {
        if (!seen[v]) {
          seen[v] = 1;
          q.push(v);
        }
      }
    }
    comp.sort((a, b) => a - b);
    comps.push(comp);
  }

  // Put connected flow components first (largest first, then earliest original index), isolated nodes last.
  comps.sort((a, b) => {
    const aLinked = a.length > 1 ? 1 : 0;
    const bLinked = b.length > 1 ? 1 : 0;
    if (aLinked !== bLinked) return bLinked - aLinked;
    return a[0] - b[0];
  });

  const order: number[] = [];
  for (const comp of comps) {
    if (comp.length <= 2) {
      if (comp.length === 2 && outEdges[comp[1]].includes(comp[0]) && !outEdges[comp[0]].includes(comp[1])) {
        order.push(comp[1], comp[0]);
      } else {
        order.push(...comp);
      }
      continue;
    }
    // Kahn-like topological ordering inside each component; break cycles by lowest in-degree then original index.
    const remaining = new Set(comp);
    const localIn = new Map<number, number>();
    for (const u of comp) localIn.set(u, 0);
    for (const u of comp) for (const v of outEdges[u]) if (remaining.has(v)) localIn.set(v, (localIn.get(v) ?? 0) + 1);

    while (remaining.size) {
      const ready = [...remaining].filter((u) => (localIn.get(u) ?? 0) === 0);
      const pick = (ready.length ? ready : [...remaining]).sort(
        (a, b) => (localIn.get(a) ?? 0) - (localIn.get(b) ?? 0) || outDeg[b] - outDeg[a] || a - b,
      )[0];
      remaining.delete(pick);
      order.push(pick);
      for (const v of outEdges[pick]) {
        if (remaining.has(v)) localIn.set(v, Math.max(0, (localIn.get(v) ?? 0) - 1));
      }
    }
  }
  return order;
}

/** Optimize grid slot assignment with fast 2-opt swaps to minimize edge distance, skips, and crossings. */
function optimizeGridOrder(n: number, cols: number, links: readonly SplitLayoutLink[]): number[] {
  const natural = Array.from({ length: n }, (_, i) => i);
  if (!links.length || n <= 2 || n > 14) return natural;

  const validLinks = links.filter((l) => l.from >= 0 && l.from < n && l.to >= 0 && l.to < n && l.from !== l.to);
  if (!validLinks.length) return natural;

  const slotCoord = (slot: number): [number, number] => [slot % cols, Math.floor(slot / cols)];

  const costOf = (perm: readonly number[]): number => {
    const pos = new Array<[number, number]>(n);
    for (let s = 0; s < n; s++) pos[perm[s]] = slotCoord(s);
    let cost = 0;

    for (const l of validLinks) {
      const [c1, r1] = pos[l.from];
      const [c2, r2] = pos[l.to];
      const dc = Math.abs(c2 - c1);
      const dr = Math.abs(r2 - r1);
      const dist = dc + dr;
      cost += dist * 12;
      if (r1 === r2 && dc > 1) cost += 48; // skips over an intermediate card in same row
      if (c1 === c2 && dr > 1) cost += 48; // skips over an intermediate card in same col
      if (dc > 0 && dr > 0) cost += 6; // mild preference for clean cardinal edges
      if (c2 < c1 && r2 <= r1) cost += 3; // mild preference for left-to-right flow reading
      if (r2 < r1) cost += 2; // mild preference for top-to-bottom flow reading
    }

    // Count pairwise edge crossings between non-adjacent links.
    for (let i = 0; i < validLinks.length; i++) {
      const a = validLinks[i];
      for (let j = i + 1; j < validLinks.length; j++) {
        const b = validLinks[j];
        if (a.from === b.from || a.from === b.to || a.to === b.from || a.to === b.to) continue;
        if (segmentsCross(pos[a.from], pos[a.to], pos[b.from], pos[b.to])) cost += 140;
      }
    }

    // Slight tie-breaker towards original anatomical order.
    for (let s = 0; s < n; s++) cost += Math.abs(s - perm[s]) * 0.12;
    return cost;
  };

  const refine = (seed: number[]): { perm: number[]; cost: number } => {
    const perm = seed.slice();
    let best = costOf(perm);
    for (let pass = 0; pass < 24; pass++) {
      let improved = false;
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          [perm[i], perm[j]] = [perm[j], perm[i]];
          const c = costOf(perm);
          if (c < best - 1e-6) {
            best = c;
            improved = true;
          } else {
            [perm[i], perm[j]] = [perm[j], perm[i]];
          }
        }
      }
      if (!improved) break;
    }
    return { perm, cost: best };
  };

  const candA = refine(componentOrder(n, validLinks));
  const candB = refine(natural);
  return candA.cost <= candB.cost ? candA.perm : candB.perm;
}

/**
 * Lay out `count` uniform split-part cards into a clean flow-aware grid inside a frame,
 * returning per-part centres, outer frame bounds, and any pinned skip-arc ports.
 */
export function layoutSplitDiagram(
  count: number,
  links: readonly SplitLayoutLink[],
  cardW: number,
  cardH: number,
): SplitLayoutResult {
  if (count <= 0) {
    return { centers: [], frame: { l: 0, t: 0, r: 0, b: 0 }, ports: [], cols: 0, rows: 0 };
  }

  const cols = chooseCols(count);
  const rows = Math.ceil(count / cols);
  const perm = optimizeGridOrder(count, cols, links);

  const hasLinks = links.length > 0;
  const maxLabelW = hasLinks
    ? Math.max(0, ...links.map((l) => Math.min(220, l.label.trim().length * 7.2 + 28)))
    : 0;

  // Generous horizontal and vertical corridors when flows exist so pills never obscure cards.
  const gapX = hasLinks ? Math.max(132, Math.min(252, Math.round(maxLabelW + 42))) : 48;
  const gapY = hasLinks ? 114 : 64;

  const stepX = cardW + gapX;
  const stepY = cardH + gapY;

  const totalW = cols * cardW + (cols - 1) * gapX;
  const totalH = rows * cardH + (rows - 1) * gapY;

  const centers: Pt[] = new Array<Pt>(count);
  const cellOf = new Array<{ r: number; c: number; inRow: number }>(count);

  for (let slot = 0; slot < count; slot++) {
    const partIdx = perm[slot];
    const r = Math.floor(slot / cols);
    const c = slot % cols;
    const inRow = Math.min(cols, count - r * cols);
    const rowW = inRow * cardW + (inRow - 1) * gapX;
    const left = -rowW / 2;
    const top = -totalH / 2;
    centers[partIdx] = [left + c * stepX + cardW / 2, top + r * stepY + cardH / 2];
    cellOf[partIdx] = { r, c, inRow };
  }

  // Pin outer arc ports ONLY when a flow skips across an intermediate card in the same row or column.
  let extraTop = 0;
  let extraBottom = 0;
  let extraLeft = 0;
  let extraRight = 0;

  const ports = links.map((l): { fromPort?: FlowPort; toPort?: FlowPort } => {
    const a = cellOf[l.from];
    const b = cellOf[l.to];
    if (!a || !b) return {};
    if (a.r === b.r && Math.abs(a.c - b.c) > 1) {
      const useTop = a.r === 0 || (a.r < rows - 1 && a.r <= (rows - 1) / 2);
      if (useTop && a.r === 0) extraTop = Math.max(extraTop, 56);
      if (!useTop && a.r === rows - 1) extraBottom = Math.max(extraBottom, 56);
      return useTop ? { fromPort: "top", toPort: "top" } : { fromPort: "bottom", toPort: "bottom" };
    }
    if (a.c === b.c && Math.abs(a.r - b.r) > 1) {
      const useLeft = a.c === 0;
      if (useLeft) extraLeft = Math.max(extraLeft, 56);
      else if (a.c === cols - 1) extraRight = Math.max(extraRight, 56);
      return useLeft ? { fromPort: "left", toPort: "left" } : { fromPort: "right", toPort: "right" };
    }
    return {};
  });

  const padX = 42;
  const padTop = 64; // room for top-row card names + clean header breathing space
  const padBottom = 42;

  const frame: Rect = {
    l: -totalW / 2 - padX - extraLeft,
    t: -totalH / 2 - padTop - extraTop,
    r: totalW / 2 + padX + extraRight,
    b: totalH / 2 + padBottom + extraBottom,
  };

  // Re-center so the frame rectangle itself is symmetric around [0, 0].
  const shiftX = -(frame.l + frame.r) / 2;
  const shiftY = -(frame.t + frame.b) / 2;
  if (Math.abs(shiftX) > 1e-6 || Math.abs(shiftY) > 1e-6) {
    for (let i = 0; i < centers.length; i++) {
      centers[i] = [centers[i][0] + shiftX, centers[i][1] + shiftY];
    }
    frame.l += shiftX;
    frame.r += shiftX;
    frame.t += shiftY;
    frame.b += shiftY;
  }

  return { centers, frame, ports, cols, rows };
}

/**
 * Retarget external flows attached to an organ onto the newly created split frame so connections
 * from other items on the board stay intact across split & collapse.
 */
export function retargetFlowsForSplit(
  flows: readonly FlowConnector[],
  organId: string,
  frameId: string,
): FlowConnector[] {
  const out: FlowConnector[] = [];
  for (const f of flows) {
    const from = f.from === organId ? frameId : f.from;
    const to = f.to === organId ? frameId : f.to;
    if (from === to) continue;
    out.push(from === f.from && to === f.to ? f : { ...f, from, to });
  }
  return out;
}

/**
 * Remove internal flows inside a collapsed split frame and reconnect any external flows attached
 * to the frame or its parts back onto the restored organ item.
 */
export function retargetFlowsForCollapse(
  flows: readonly FlowConnector[],
  removedIds: ReadonlySet<string>,
  restoredId: string,
): FlowConnector[] {
  const out: FlowConnector[] = [];
  for (const f of flows) {
    const fromIn = removedIds.has(f.from);
    const toIn = removedIds.has(f.to);
    if (fromIn && toIn) continue; // internal flow of the collapsed split frame
    const from = fromIn ? restoredId : f.from;
    const to = toIn ? restoredId : f.to;
    if (from === to) continue;
    out.push(from === f.from && to === f.to ? f : { ...f, from, to });
  }
  return out;
}
