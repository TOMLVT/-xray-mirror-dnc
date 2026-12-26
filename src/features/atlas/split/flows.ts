// Figma-style card-to-card flow routing, port anchoring, and persistence for split layer cards.
import type { LinkKind } from "./links";
import type { PlanLink } from "./plan";
import type { Bi } from "./recipes";

export type PortSide = "top" | "right" | "bottom" | "left";

export interface FlowLink extends PlanLink {
  id: string;
  fromPort?: PortSide;
  toPort?: PortSide;
  dashed?: boolean;
  custom?: boolean;
}

export interface CardRect {
  l: number;
  t: number;
  r: number;
  b: number;
  cx: number;
  cy: number;
  w: number;
  h: number;
}

export interface CubicFlow {
  line: string;
  head: string;
  mid: [number, number];
  a: [number, number];
  b: [number, number];
  fromPort: PortSide;
  toPort: PortSide;
}

const PORT_NORMALS: Record<PortSide, [number, number]> = {
  top: [0, -1],
  right: [1, 0],
  bottom: [0, 1],
  left: [-1, 0],
};

export const PORT_SIDES: readonly PortSide[] = ["top", "right", "bottom", "left"];

export function cardRect(l: number, t: number, r: number, b: number): CardRect {
  const w = Math.max(1, r - l);
  const h = Math.max(1, b - t);
  return { l, t, r, b, w, h, cx: (l + r) / 2, cy: (t + b) / 2 };
}

/** Exact anchor point on a card edge; `slotOffset` spreads multiple links on the same side. */
export function portPoint(rect: CardRect, side: PortSide, slotOffset = 0): [number, number] {
  const clampX = Math.max(-rect.w * 0.28, Math.min(rect.w * 0.28, slotOffset));
  const clampY = Math.max(-rect.h * 0.28, Math.min(rect.h * 0.28, slotOffset));
  switch (side) {
    case "top":
      return [rect.cx + clampX, rect.t];
    case "bottom":
      return [rect.cx + clampX, rect.b];
    case "left":
      return [rect.l, rect.cy + clampY];
    case "right":
      return [rect.r, rect.cy + clampY];
  }
}

/** Pick the cleanest pair of ports for connecting two card rectangles. */
export function bestPorts(
  from: CardRect,
  to: CardRect,
  fixedFrom?: PortSide,
  fixedTo?: PortSide,
): { fromPort: PortSide; toPort: PortSide } {
  const dx = to.cx - from.cx;
  const dy = to.cy - from.cy;
  const sameRow = Math.abs(dy) < Math.min(from.h, to.h) * 0.55;
  const sameCol = Math.abs(dx) < Math.min(from.w, to.w) * 0.55;
  const horizontalGap = Math.max(to.l - from.r, from.l - to.r);

  let autoFrom: PortSide;
  let autoTo: PortSide;

  if (sameRow && horizontalGap > 24 && Math.abs(dx) > (from.w + to.w) * 1.15) {
    // Non-adjacent cards on the same row (e.g. Card 1 -> Card 3): route cleanly along bottom/top arc
    // so the curve never slices through the middle card.
    autoFrom = "bottom";
    autoTo = "bottom";
  } else if (sameRow) {
    autoFrom = dx >= 0 ? "right" : "left";
    autoTo = dx >= 0 ? "left" : "right";
  } else if (sameCol) {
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

/**
 * Like `bestPorts`, but when routing a non-adjacent same-row arc (`bottom -> bottom`) without pinned ports,
 * checks other cards so a top-row skip arcs cleanly over the top instead of cutting across the row below.
 */
export function chooseFlowPorts(
  from: CardRect,
  to: CardRect,
  allRects: readonly (CardRect | null)[],
  fixedFrom?: PortSide,
  fixedTo?: PortSide,
): { fromPort: PortSide; toPort: PortSide } {
  const ports = bestPorts(from, to, fixedFrom, fixedTo);
  if (!fixedFrom && !fixedTo && ports.fromPort === "bottom" && ports.toPort === "bottom") {
    const minX = Math.min(from.cx, to.cx);
    const maxX = Math.max(from.cx, to.cx);
    const midY = (from.cy + to.cy) / 2;
    let below = 0;
    let above = 0;
    for (const r of allRects) {
      if (!r || r === from || r === to) continue;
      if (r.r < minX || r.l > maxX) continue;
      if (r.cy > midY + Math.min(from.h, to.h) * 0.4) below++;
      else if (r.cy < midY - Math.min(from.h, to.h) * 0.4) above++;
    }
    if (below > above) return { fromPort: "top", toPort: "top" };
  }
  return ports;
}

/** Nearest port on a card to an arbitrary point (used for live drag-to-connect snapping). */
export function nearestPort(rect: CardRect, x: number, y: number): { side: PortSide; point: [number, number]; dist: number } {
  let bestSide: PortSide = "right";
  let bestPoint: [number, number] = portPoint(rect, "right");
  let bestDist = Infinity;
  for (const side of PORT_SIDES) {
    const pt = portPoint(rect, side);
    const d = Math.hypot(pt[0] - x, pt[1] - y);
    if (d < bestDist) {
      bestDist = d;
      bestSide = side;
      bestPoint = pt;
    }
  }
  return { side: bestSide, point: bestPoint, dist: bestDist };
}

function cubicAt(p0: [number, number], p1: [number, number], p2: [number, number], p3: [number, number], t: number): [number, number] {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  return [
    mt2 * mt * p0[0] + 3 * mt2 * t * p1[0] + 3 * mt * t2 * p2[0] + t2 * t * p3[0],
    mt2 * mt * p0[1] + 3 * mt2 * t * p1[1] + 3 * mt * t2 * p2[1] + t2 * t * p3[1],
  ];
}

function cubicTangentAt1(p2: [number, number], p3: [number, number]): [number, number] {
  const dx = p3[0] - p2[0];
  const dy = p3[1] - p2[1];
  const len = Math.hypot(dx, dy) || 1;
  return [dx / len, dy / len];
}

/** Build a smooth Figma-style cubic Bezier connector with perpendicular port tangents and crisp arrowhead. */
export function cubicFlowPath(
  a: [number, number],
  fromPort: PortSide,
  b: [number, number],
  toPort: PortSide,
): CubicFlow {
  const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const sameEdgeArc = fromPort === toPort && (fromPort === "bottom" || fromPort === "top");
  const handle = sameEdgeArc ? Math.max(46, Math.min(115, dist * 0.24)) : Math.max(32, Math.min(120, dist * 0.42));
  const [nx1, ny1] = PORT_NORMALS[fromPort];
  const [nx2, ny2] = PORT_NORMALS[toPort];

  const c1: [number, number] = [a[0] + nx1 * handle, a[1] + ny1 * handle];
  const c2: [number, number] = [b[0] + nx2 * handle, b[1] + ny2 * handle];

  const [ux, uy] = cubicTangentAt1(c2, b);
  const headLen = 9.5;
  const headHalf = 4.6;
  const tip = b;
  const base: [number, number] = [tip[0] - ux * headLen, tip[1] - uy * headLen];
  const lineEnd: [number, number] = [tip[0] - ux * (headLen - 1.5), tip[1] - uy * (headLen - 1.5)];

  const f = (v: number): string => v.toFixed(1);
  const line = `M${f(a[0])} ${f(a[1])}C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(lineEnd[0])} ${f(lineEnd[1])}`;
  const head = `M${f(tip[0])} ${f(tip[1])}L${f(base[0] - uy * headHalf)} ${f(base[1] + ux * headHalf)}L${f(base[0] + uy * headHalf)} ${f(base[1] - ux * headHalf)}Z`;
  const mid = cubicAt(a, c1, c2, b, 0.5);

  return { line, head, mid, a, b, fromPort, toPort };
}

/** Build a live preview connector from a card port to the current pointer coordinates. */
export function previewFlowPath(
  a: [number, number],
  fromPort: PortSide,
  cursor: [number, number],
  snapPort?: PortSide,
): { line: string; head: string } {
  const targetPort: PortSide =
    snapPort ??
    (Math.abs(cursor[0] - a[0]) >= Math.abs(cursor[1] - a[1])
      ? cursor[0] >= a[0]
        ? "left"
        : "right"
      : cursor[1] >= a[1]
        ? "top"
        : "bottom");
  const cv = cubicFlowPath(a, fromPort, cursor, targetPort);
  return { line: cv.line, head: cv.head };
}

/** Spread overlapping flow label pills slightly apart so none cover each other. */
export function spreadFlowLabels(
  pts: [number, number][],
  sizes: { w: number; h: number }[],
  bounds: [left: number, top: number, right: number, bottom: number],
): [number, number][] {
  const out = pts.map(([x, y], i): [number, number] => [
    Math.max(bounds[0] + sizes[i].w / 2, Math.min(bounds[2] - sizes[i].w / 2, x)),
    Math.max(bounds[1] + sizes[i].h / 2, Math.min(bounds[3] - sizes[i].h / 2, y)),
  ]);
  const pad = 6;
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const dx = out[j][0] - out[i][0];
        const dy = out[j][1] - out[i][1];
        const minX = (sizes[i].w + sizes[j].w) / 2 + pad;
        const minY = (sizes[i].h + sizes[j].h) / 2 + pad;
        if (Math.abs(dx) < minX && Math.abs(dy) < minY) {
          const pushY = (minY - Math.abs(dy)) / 2 + 1;
          const dir = dy >= 0 ? 1 : -1;
          out[i][1] = Math.max(bounds[1] + sizes[i].h / 2, out[i][1] - dir * pushY);
          out[j][1] = Math.min(bounds[3] - sizes[j].h / 2, out[j][1] + dir * pushY);
        }
      }
    }
  }
  return out;
}

// ---- persistence for user-edited flows ----

const FLOW_STORAGE_PREFIX = "xr_atlas_split_flows_v1:";

interface StoredFlow {
  id: string;
  from: number;
  to: number;
  kind: LinkKind;
  text: Bi;
  fromPort?: PortSide;
  toPort?: PortSide;
  dashed?: boolean;
  custom?: boolean;
}

export function defaultFlowLinks(links: readonly PlanLink[]): FlowLink[] {
  return links.map((l, i) => ({
    ...l,
    id: `def-${i}-${l.from}-${l.to}`,
    dashed: true,
    custom: false,
  }));
}

export function loadFlows(planKey: string, defaults: readonly PlanLink[], layerCount: number): { links: FlowLink[]; customized: boolean } {
  try {
    const raw = localStorage.getItem(FLOW_STORAGE_PREFIX + planKey);
    if (!raw) return { links: defaultFlowLinks(defaults), customized: false };
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return { links: defaultFlowLinks(defaults), customized: false };
    const valid: FlowLink[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const f = item as Partial<StoredFlow>;
      if (
        typeof f.id === "string" &&
        typeof f.from === "number" &&
        typeof f.to === "number" &&
        f.from >= 0 &&
        f.from < layerCount &&
        f.to >= 0 &&
        f.to < layerCount &&
        f.from !== f.to &&
        typeof f.kind === "string" &&
        f.text &&
        typeof f.text.vi === "string" &&
        typeof f.text.en === "string"
      ) {
        valid.push({
          id: f.id,
          from: f.from,
          to: f.to,
          kind: f.kind as LinkKind,
          text: { vi: f.text.vi, en: f.text.en },
          ...(f.fromPort ? { fromPort: f.fromPort } : {}),
          ...(f.toPort ? { toPort: f.toPort } : {}),
          dashed: f.dashed !== false,
          custom: Boolean(f.custom),
        });
      }
    }
    return { links: valid, customized: true };
  } catch {
    return { links: defaultFlowLinks(defaults), customized: false };
  }
}

export function saveFlows(planKey: string, links: readonly FlowLink[]): void {
  try {
    localStorage.setItem(FLOW_STORAGE_PREFIX + planKey, JSON.stringify(links));
  } catch {
    /* ignore storage quota errors */
  }
}

export function clearSavedFlows(planKey: string): void {
  try {
    localStorage.removeItem(FLOW_STORAGE_PREFIX + planKey);
  } catch {
    /* ignore */
  }
}

export function makeFlowId(): string {
  return `fl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}
