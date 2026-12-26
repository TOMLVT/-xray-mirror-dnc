/**
 * Pure data model, validation, port snapping, slot spreading, and SVG path routing for Figma/FigJam-style flow
 * connectors between structure cards, frames, and items. No DOM in here.
 */

import type { Pt, Rect } from "./model";

export type FlowPort = "top" | "right" | "bottom" | "left";
export type FlowRoute = "curved" | "elbow" | "straight";
export type FlowStyle = "solid" | "dashed" | "animated";
export type FlowArrow = "end" | "both" | "none";

export interface FlowConnector {
  id: string;
  /** Source item ID (organ card/structure, frame, or text on board; clone or frame on stage). */
  from: string;
  /** Target item ID. */
  to: string;
  /** Anchor port on source; omit to choose automatically from layout. */
  fromPort?: FlowPort;
  /** Anchor port on target; omit to choose automatically from layout. */
  toPort?: FlowPort;
  /** Optional short label shown in a frosted pill at the connector midpoint. */
  label: string;
  /** CSS #rrggbb hex color, or "" to follow the active accent color (--film). */
  color: string;
  /** Connector geometry: smooth Figma curve, rounded FigJam elbow, or straight segment. */
  route: FlowRoute;
  /** Line treatment: solid, dashed, or animated flow dashes. */
  style: FlowStyle;
  /** Arrowheads: target end, both ends, or none. */
  arrow: FlowArrow;
  /** Stroke width in CSS pixels (1 to 8). */
  width: number;
}

export interface FlowGeometry {
  line: string;
  headEnd: string;
  headStart: string;
  mid: Pt;
  a: Pt;
  b: Pt;
  fromPort: FlowPort;
  toPort: FlowPort;
}

export const MAX_FLOWS = 400;
export const FLOW_LABEL_MAX = 200;
export const FLOW_PORTS: readonly FlowPort[] = ["top", "right", "bottom", "left"];
export const FLOW_ROUTES: readonly FlowRoute[] = ["curved", "elbow", "straight"];
export const FLOW_STYLES: readonly FlowStyle[] = ["solid", "dashed", "animated"];
export const FLOW_ARROWS: readonly FlowArrow[] = ["end", "both", "none"];

/** Curated Figma + anatomical flow palette. Empty string uses the current UI accent (--film). */
export const FLOW_PALETTE: readonly { hex: string; key: string }[] = [
  { hex: "", key: "accent" },
  { hex: "#d8402f", key: "artery" },
  { hex: "#4a72d6", key: "vein" },
  { hex: "#1f9db8", key: "air" },
  { hex: "#5c9c36", key: "bile" },
  { hex: "#8a62c8", key: "nerve" },
  { hex: "#c97a28", key: "digest" },
  { hex: "#64748b", key: "neutral" },
];

export interface FlowDefaults {
  color: string;
  route: FlowRoute;
  style: FlowStyle;
  arrow: FlowArrow;
  width: number;
}

export const DEFAULT_FLOW: FlowDefaults = {
  color: "",
  route: "curved",
  style: "solid",
  arrow: "none",
  width: 1,
};

export function makeFlow(
  id: string,
  from: string,
  to: string,
  opts: Partial<Omit<FlowConnector, "id" | "from" | "to">> = {},
): FlowConnector {
  return {
    id,
    from,
    to,
    ...(opts.fromPort ? { fromPort: opts.fromPort } : {}),
    ...(opts.toPort ? { toPort: opts.toPort } : {}),
    label: opts.label ?? "",
    color: opts.color ?? DEFAULT_FLOW.color,
    route: opts.route ?? DEFAULT_FLOW.route,
    style: opts.style ?? DEFAULT_FLOW.style,
    arrow: opts.arrow ?? DEFAULT_FLOW.arrow,
    width: opts.width ?? DEFAULT_FLOW.width,
  };
}

// ---- validation ----

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
const str = (x: unknown, max: number): x is string => typeof x === "string" && x.length <= max;
const HEX = /^$|^#[0-9a-fA-F]{6}$/;

export const isFlowPort = (x: unknown): x is FlowPort => x === "top" || x === "right" || x === "bottom" || x === "left";
const isFlowRoute = (x: unknown): x is FlowRoute => x === "curved" || x === "elbow" || x === "straight";
const isFlowStyle = (x: unknown): x is FlowStyle => x === "solid" || x === "dashed" || x === "animated";
const isFlowArrow = (x: unknown): x is FlowArrow => x === "end" || x === "both" || x === "none";

export const flowOk = (x: unknown): x is FlowConnector =>
  isObj(x) &&
  str(x.id, 64) &&
  x.id.length > 0 &&
  str(x.from, 64) &&
  x.from.length > 0 &&
  str(x.to, 64) &&
  x.to.length > 0 &&
  x.from !== x.to &&
  (x.fromPort === undefined || isFlowPort(x.fromPort)) &&
  (x.toPort === undefined || isFlowPort(x.toPort)) &&
  str(x.label, FLOW_LABEL_MAX) &&
  typeof x.color === "string" &&
  HEX.test(x.color) &&
  isFlowRoute(x.route) &&
  isFlowStyle(x.style) &&
  isFlowArrow(x.arrow) &&
  typeof x.width === "number" &&
  Number.isFinite(x.width) &&
  x.width >= 1 &&
  x.width <= 8;

// ---- cloning & pruning ----

/** Clone flows whose endpoints are both inside `idMap`, remapping IDs to the new copies. */
export function cloneFlowsForIds(
  flows: readonly FlowConnector[],
  idMap: ReadonlyMap<string, string>,
  newId: () => string,
): FlowConnector[] {
  const out: FlowConnector[] = [];
  for (const f of flows) {
    const from = idMap.get(f.from);
    const to = idMap.get(f.to);
    if (!from || !to || from === to) continue;
    out.push({ ...structuredClone(f), id: newId(), from, to });
  }
  return out;
}

/** Keep only flows whose both endpoints still exist and differ. */
export const pruneFlows = (flows: readonly FlowConnector[], validIds: ReadonlySet<string>): FlowConnector[] =>
  flows.filter((f) => f.from !== f.to && validIds.has(f.from) && validIds.has(f.to));

// ---- ports & geometry ----

const PORT_NORMALS: Record<FlowPort, Pt> = {
  top: [0, -1],
  right: [1, 0],
  bottom: [0, 1],
  left: [-1, 0],
};

const isHorizontal = (p: FlowPort): boolean => p === "left" || p === "right";
const midOf = (r: Rect): Pt => [(r.l + r.r) / 2, (r.t + r.b) / 2];

/** Exact anchor point on a rectangle's edge; `slotOffset` spreads multiple connectors on the same side. */
export function portAnchor(r: Rect, port: FlowPort, slotOffset = 0): Pt {
  const w = Math.max(1, r.r - r.l);
  const h = Math.max(1, r.b - r.t);
  const cx = (r.l + r.r) / 2;
  const cy = (r.t + r.b) / 2;
  const ox = Math.max(-w * 0.3, Math.min(w * 0.3, slotOffset));
  const oy = Math.max(-h * 0.3, Math.min(h * 0.3, slotOffset));
  switch (port) {
    case "top": return [cx + ox, r.t];
    case "bottom": return [cx + ox, r.b];
    case "left": return [r.l, cy + oy];
    case "right": return [r.r, cy + oy];
  }
}

/** Pick the cleanest pair of ports between two rectangles, respecting any user-pinned ports. */
export function autoFlowPorts(
  from: Rect,
  to: Rect,
  fixedFrom?: FlowPort,
  fixedTo?: FlowPort,
): { fromPort: FlowPort; toPort: FlowPort } {
  const [fcx, fcy] = midOf(from);
  const [tcx, tcy] = midOf(to);
  const dx = tcx - fcx;
  const dy = tcy - fcy;
  const fw = Math.max(1, from.r - from.l);
  const fh = Math.max(1, from.b - from.t);
  const tw = Math.max(1, to.r - to.l);
  const th = Math.max(1, to.b - to.t);

  // Normalized gap tells us whether the cards sit predominantly side-by-side or stacked.
  const gapX = Math.max(to.l - from.r, from.l - to.r);
  const gapY = Math.max(to.t - from.b, from.t - to.b);

  let autoFrom: FlowPort;
  let autoTo: FlowPort;

  if (gapX > gapY && gapX > -Math.min(fw, tw) * 0.15) {
    autoFrom = dx >= 0 ? "right" : "left";
    autoTo = dx >= 0 ? "left" : "right";
  } else if (gapY > gapX && gapY > -Math.min(fh, th) * 0.15) {
    autoFrom = dy >= 0 ? "bottom" : "top";
    autoTo = dy >= 0 ? "top" : "bottom";
  } else if (Math.abs(dx) >= Math.abs(dy)) {
    autoFrom = dx >= 0 ? "right" : "left";
    autoTo = dx >= 0 ? "left" : "right";
  } else {
    autoFrom = dy >= 0 ? "bottom" : "top";
    autoTo = dy >= 0 ? "top" : "bottom";
  }

  return {
    fromPort: fixedFrom ?? autoFrom,
    toPort: fixedTo ?? autoTo,
  };
}

/** Nearest anchor port on a rectangle to an arbitrary point. */
export function nearestFlowPort(r: Rect, pt: Pt): { port: FlowPort; point: Pt; dist: number } {
  let bestPort: FlowPort = "right";
  let bestPoint: Pt = portAnchor(r, "right");
  let bestDist = Infinity;
  for (const port of FLOW_PORTS) {
    const p = portAnchor(r, port);
    const d = Math.hypot(p[0] - pt[0], p[1] - pt[1]);
    if (d < bestDist) {
      bestDist = d;
      bestPort = port;
      bestPoint = p;
    }
  }
  return { port: bestPort, point: bestPoint, dist: bestDist };
}

/**
 * Compute non-overlapping slot offsets along edges when several flows share the same `(nodeId, port)`.
 * Entries are ordered by the other endpoint's perpendicular coordinate so connectors don't cross needlessly.
 */
export function computeEdgeSlots(
  items: readonly { id: string; from: string; to: string; fromPort: FlowPort; toPort: FlowPort; fromRect: Rect; toRect: Rect }[],
  step = 18,
): Map<string, { from: number; to: number }> {
  interface SlotEntry {
    flowId: string;
    end: "from" | "to";
    order: number;
  }
  const buckets = new Map<string, SlotEntry[]>();
  const push = (nodeId: string, port: FlowPort, entry: SlotEntry): void => {
    const key = `${nodeId}:${port}`;
    const arr = buckets.get(key);
    if (arr) arr.push(entry);
    else buckets.set(key, [entry]);
  };
  for (const it of items) {
    const [fcx, fcy] = midOf(it.fromRect);
    const [tcx, tcy] = midOf(it.toRect);
    push(it.from, it.fromPort, { flowId: it.id, end: "from", order: isHorizontal(it.fromPort) ? tcy : tcx });
    push(it.to, it.toPort, { flowId: it.id, end: "to", order: isHorizontal(it.toPort) ? fcy : fcx });
  }
  const out = new Map<string, { from: number; to: number }>();
  for (const it of items) out.set(it.id, { from: 0, to: 0 });
  for (const list of buckets.values()) {
    if (list.length <= 1) continue;
    list.sort((a, b) => a.order - b.order);
    list.forEach((entry, i) => {
      const offset = (i - (list.length - 1) / 2) * step;
      out.get(entry.flowId)![entry.end] = offset;
    });
  }
  return out;
}

// ---- path construction ----

const fmt = (v: number): string => (Math.round(v * 10) / 10).toString();

function arrowHead(tip: Pt, dir: Pt, strokeWidth: number): { path: string; pull: Pt } {
  const len = Math.hypot(dir[0], dir[1]) || 1;
  const ux = dir[0] / len;
  const uy = dir[1] / len;
  const headLen = 8 + strokeWidth * 1.4;
  const headHalf = 3.8 + strokeWidth * 0.7;
  const bx = tip[0] - ux * headLen;
  const by = tip[1] - uy * headLen;
  const wing1: Pt = [bx - uy * headHalf, by + ux * headHalf];
  const wing2: Pt = [bx + uy * headHalf, by - ux * headHalf];
  const indent: Pt = [tip[0] - ux * (headLen * 0.78), tip[1] - uy * (headLen * 0.78)];
  const path = `M${fmt(tip[0])} ${fmt(tip[1])}L${fmt(wing1[0])} ${fmt(wing1[1])}L${fmt(indent[0])} ${fmt(indent[1])}L${fmt(wing2[0])} ${fmt(wing2[1])}Z`;
  const pull: Pt = [tip[0] - ux * (headLen * 0.72), tip[1] - uy * (headLen * 0.72)];
  return { path, pull };
}

function cubicAt(p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  return [
    mt2 * mt * p0[0] + 3 * mt2 * t * p1[0] + 3 * mt * t2 * p2[0] + t2 * t * p3[0],
    mt2 * mt * p0[1] + 3 * mt2 * t * p1[1] + 3 * mt * t2 * p2[1] + t2 * t * p3[1],
  ];
}

function unit(dx: number, dy: number, fallback: Pt): Pt {
  const d = Math.hypot(dx, dy);
  return d > 1e-4 ? [dx / d, dy / d] : fallback;
}

function buildCurved(a: Pt, fromPort: FlowPort, b: Pt, toPort: FlowPort, arrow: FlowArrow, width: number): FlowGeometry {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dist = Math.hypot(dx, dy);
  const [nx1, ny1] = PORT_NORMALS[fromPort];
  const [nx2, ny2] = PORT_NORMALS[toPort];

  // Check if ports face towards each other along the vector between them.
  const dot1 = dx * nx1 + dy * ny1;
  const dot2 = -dx * nx2 - dy * ny2;
  const facing = dot1 > 0 && dot2 > 0;
  const sameSide = fromPort === toPort;
  const handle = sameSide
    ? Math.max(48, Math.min(140, dist * 0.28 + 26))
    : facing
      ? Math.max(28, Math.min(150, dist * 0.42))
      : Math.max(52, Math.min(170, dist * 0.38 + 28));

  const c1: Pt = [a[0] + nx1 * handle, a[1] + ny1 * handle];
  const c2: Pt = [b[0] + nx2 * handle, b[1] + ny2 * handle];

  const dirEnd = unit(b[0] - c2[0], b[1] - c2[1], [dx, dy]);
  const dirStart = unit(a[0] - c1[0], a[1] - c1[1], [-dx, -dy]);

  let start = a;
  let end = b;
  let headEnd = "";
  let headStart = "";
  if (arrow === "end" || arrow === "both") {
    const h = arrowHead(b, dirEnd, width);
    headEnd = h.path;
    end = h.pull;
  }
  if (arrow === "both") {
    const h = arrowHead(a, dirStart, width);
    headStart = h.path;
    start = h.pull;
  }

  const line = `M${fmt(start[0])} ${fmt(start[1])}C${fmt(c1[0])} ${fmt(c1[1])} ${fmt(c2[0])} ${fmt(c2[1])} ${fmt(end[0])} ${fmt(end[1])}`;
  const mid = cubicAt(a, c1, c2, b, 0.5);
  return { line, headEnd, headStart, mid, a, b, fromPort, toPort };
}

function simplifyPolyline(pts: Pt[]): Pt[] {
  const clean: Pt[] = [];
  for (const p of pts) {
    const prev = clean.at(-1);
    if (prev && Math.hypot(p[0] - prev[0], p[1] - prev[1]) < 0.5) continue;
    clean.push(p);
  }
  const out: Pt[] = [];
  for (let i = 0; i < clean.length; i++) {
    const prev = out.at(-1);
    const cur = clean[i];
    const next = clean[i + 1];
    if (prev && next) {
      // Drop redundant collinear interior vertices.
      const cross = (cur[0] - prev[0]) * (next[1] - cur[1]) - (cur[1] - prev[1]) * (next[0] - cur[0]);
      const dot = (cur[0] - prev[0]) * (next[0] - cur[0]) + (cur[1] - prev[1]) * (next[1] - cur[1]);
      if (Math.abs(cross) < 0.5 && dot >= 0) continue;
    }
    out.push(cur);
  }
  return out.length >= 2 ? out : [pts[0], pts[pts.length - 1]];
}

function polylineMidpoint(pts: readonly Pt[]): Pt {
  let total = 0;
  const lens: number[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const d = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    lens.push(d);
    total += d;
  }
  if (total < 1e-4) return pts[0];
  let remain = total / 2;
  for (let i = 0; i < lens.length; i++) {
    if (remain <= lens[i] || i === lens.length - 1) {
      const t = lens[i] > 1e-4 ? remain / lens[i] : 0;
      return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t];
    }
    remain -= lens[i];
  }
  return pts[0];
}

function roundedSvgPolyline(pts: readonly Pt[], radius = 12): string {
  if (pts.length <= 2) return `M${fmt(pts[0][0])} ${fmt(pts[0][1])}L${fmt(pts[1][0])} ${fmt(pts[1][1])}`;
  const parts: string[] = [`M${fmt(pts[0][0])} ${fmt(pts[0][1])}`];
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const cur = pts[i];
    const next = pts[i + 1];
    const d1 = Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
    const d2 = Math.hypot(next[0] - cur[0], next[1] - cur[1]);
    const r = Math.min(radius, d1 * 0.45, d2 * 0.45);
    if (r < 1) {
      parts.push(`L${fmt(cur[0])} ${fmt(cur[1])}`);
      continue;
    }
    const pIn: Pt = [cur[0] - ((cur[0] - prev[0]) / d1) * r, cur[1] - ((cur[1] - prev[1]) / d1) * r];
    const pOut: Pt = [cur[0] + ((next[0] - cur[0]) / d2) * r, cur[1] + ((next[1] - cur[1]) / d2) * r];
    parts.push(`L${fmt(pIn[0])} ${fmt(pIn[1])}Q${fmt(cur[0])} ${fmt(cur[1])} ${fmt(pOut[0])} ${fmt(pOut[1])}`);
  }
  const last = pts[pts.length - 1];
  parts.push(`L${fmt(last[0])} ${fmt(last[1])}`);
  return parts.join("");
}

function buildElbow(a: Pt, fromPort: FlowPort, b: Pt, toPort: FlowPort, arrow: FlowArrow, width: number): FlowGeometry {
  const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const stub = Math.min(32, Math.max(16, dist * 0.18));
  const [nx1, ny1] = PORT_NORMALS[fromPort];
  const [nx2, ny2] = PORT_NORMALS[toPort];
  const p1: Pt = [a[0] + nx1 * stub, a[1] + ny1 * stub];
  const p2: Pt = [b[0] + nx2 * stub, b[1] + ny2 * stub];

  const fromH = isHorizontal(fromPort);
  const toH = isHorizontal(toPort);
  let raw: Pt[];

  if (fromH && toH) {
    if (nx1 === nx2) {
      const outerX = nx1 > 0 ? Math.max(p1[0], p2[0]) : Math.min(p1[0], p2[0]);
      raw = [a, [outerX, a[1]], [outerX, b[1]], b];
    } else if ((nx1 > 0 && p2[0] >= p1[0]) || (nx1 < 0 && p2[0] <= p1[0])) {
      const midX = (p1[0] + p2[0]) / 2;
      raw = [a, [midX, a[1]], [midX, b[1]], b];
    } else {
      const midY = Math.abs(b[1] - a[1]) >= 40 ? (a[1] + b[1]) / 2 : a[1] - 48;
      raw = [a, p1, [p1[0], midY], [p2[0], midY], p2, b];
    }
  } else if (!fromH && !toH) {
    if (ny1 === ny2) {
      const outerY = ny1 > 0 ? Math.max(p1[1], p2[1]) : Math.min(p1[1], p2[1]);
      raw = [a, [a[0], outerY], [b[0], outerY], b];
    } else if ((ny1 > 0 && p2[1] >= p1[1]) || (ny1 < 0 && p2[1] <= p1[1])) {
      const midY = (p1[1] + p2[1]) / 2;
      raw = [a, [a[0], midY], [b[0], midY], b];
    } else {
      const midX = Math.abs(b[0] - a[0]) >= 40 ? (a[0] + b[0]) / 2 : a[0] + 48;
      raw = [a, p1, [midX, p1[1]], [midX, p2[1]], p2, b];
    }
  } else if (fromH) {
    // Horizontal start, vertical end
    const xAhead = (b[0] - a[0]) * nx1 >= stub;
    const yAhead = (a[1] - b[1]) * ny2 >= stub;
    raw = xAhead && yAhead ? [a, [b[0], a[1]], b] : [a, p1, [p1[0], p2[1]], p2, b];
  } else {
    // Vertical start, horizontal end
    const yAhead = (b[1] - a[1]) * ny1 >= stub;
    const xAhead = (a[0] - b[0]) * nx2 >= stub;
    raw = xAhead && yAhead ? [a, [a[0], b[1]], b] : [a, p1, [p2[0], p1[1]], p2, b];
  }

  const pts = simplifyPolyline(raw);
  const mid = polylineMidpoint(pts);

  const drawPts = pts.map((p): Pt => [p[0], p[1]]);
  let headEnd = "";
  let headStart = "";
  if (arrow === "end" || arrow === "both") {
    const prev = drawPts[drawPts.length - 2];
    const dir = unit(b[0] - prev[0], b[1] - prev[1], [-nx2, -ny2]);
    const h = arrowHead(b, dir, width);
    headEnd = h.path;
    drawPts[drawPts.length - 1] = h.pull;
  }
  if (arrow === "both") {
    const next = drawPts[1];
    const dir = unit(a[0] - next[0], a[1] - next[1], [-nx1, -ny1]);
    const h = arrowHead(a, dir, width);
    headStart = h.path;
    drawPts[0] = h.pull;
  }

  return { line: roundedSvgPolyline(drawPts, 12), headEnd, headStart, mid, a, b, fromPort, toPort };
}

function buildStraight(a: Pt, fromPort: FlowPort, b: Pt, toPort: FlowPort, arrow: FlowArrow, width: number): FlowGeometry {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dir = unit(dx, dy, PORT_NORMALS[fromPort]);
  let start = a;
  let end = b;
  let headEnd = "";
  let headStart = "";
  if (arrow === "end" || arrow === "both") {
    const h = arrowHead(b, dir, width);
    headEnd = h.path;
    end = h.pull;
  }
  if (arrow === "both") {
    const h = arrowHead(a, [-dir[0], -dir[1]], width);
    headStart = h.path;
    start = h.pull;
  }
  return {
    line: `M${fmt(start[0])} ${fmt(start[1])}L${fmt(end[0])} ${fmt(end[1])}`,
    headEnd,
    headStart,
    mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
    a,
    b,
    fromPort,
    toPort,
  };
}

/** Build the SVG line, arrowheads, and midpoint for any flow connector. */
export function buildFlowPath(
  a: Pt,
  fromPort: FlowPort,
  b: Pt,
  toPort: FlowPort,
  route: FlowRoute = "curved",
  arrow: FlowArrow = "end",
  strokeWidth = 2,
): FlowGeometry {
  if (route === "elbow") return buildElbow(a, fromPort, b, toPort, arrow, strokeWidth);
  if (route === "straight") return buildStraight(a, fromPort, b, toPort, arrow, strokeWidth);
  return buildCurved(a, fromPort, b, toPort, arrow, strokeWidth);
}

/** Live preview path while dragging a connector to the pointer (or snapped to a target port). */
export function previewFlow(
  a: Pt,
  fromPort: FlowPort,
  cursor: Pt,
  snapPort?: FlowPort,
  route: FlowRoute = "curved",
  arrow: FlowArrow = DEFAULT_FLOW.arrow,
  width: number = DEFAULT_FLOW.width,
): { line: string; head: string } {
  const targetPort: FlowPort =
    snapPort ??
    (Math.abs(cursor[0] - a[0]) >= Math.abs(cursor[1] - a[1])
      ? cursor[0] >= a[0]
        ? "left"
        : "right"
      : cursor[1] >= a[1]
        ? "top"
        : "bottom");
  const geo = buildFlowPath(a, fromPort, cursor, targetPort, route, arrow, width);
  return { line: geo.line, head: geo.headEnd };
}
