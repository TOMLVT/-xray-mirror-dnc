// A structure taken apart into its layers. Level one shows every layer, numbered in anatomical order,
// one behind the other and joined by arrows (what flows where) or side by side in a grid; level two
// shows one layer with its parts named. Layers move in the plane of the screen, so turning the view
// spins each one in place and the arrangement stays.
import { bendLinks, curve, drawCurve, pointOn, type Bend, type Rect } from "./curves";
import { SplitDetailPopup, type DetailPanels } from "./detailPopup";
import {
  bestPorts,
  cardRect,
  clearSavedFlows,
  cubicFlowPath,
  defaultFlowLinks,
  loadFlows,
  makeFlowId,
  nearestPort,
  PORT_SIDES,
  portPoint,
  previewFlowPath,
  saveFlows,
  spreadFlowLabels,
  type CardRect,
  type FlowLink,
  type PortSide,
} from "./flows";
import { DARK, LIT, TIED, darken, shades, towards } from "./hover";
import type { Locale } from "@/types/common.types";
import { at, categoryLabel, type AtlasKey } from "../i18n";
import { elementColor, type Atlas, type Rgb } from "../data/model";
import type { AtlasGeometry, AtlasRenderer } from "../viewer/renderer";
import { layoutLayers, outline, placeNames, routeLinks, spreadLabels, stackLayers, type Area, type Outline, type Route, type Stack } from "./layout";
import type { LinkKind } from "./links";
import { wallFor, type Plan, type PlanLayer } from "./plan";
import { SPLIT_SOURCES, type SplitSource } from "./sources";

type Vec3 = [number, number, number];

export type Arrangement = "stack" | "grid";

export interface SplitHost {
  renderer: AtlasRenderer;
  body(): { atlas: Atlas; geometry: AtlasGeometry } | null;
  locale(): Locale;
  nameOf(ci: number): string;
  /** The structure the panel describes (the part picked last). */
  selection(): number;
  select(ci: number): void;
  /** Take the structure of the panel apart, or put it back together. */
  toggle(): void;
  /** Open the structure in the atlas that has real layers for it. */
  elsewhere(source: string, id: string): void;
  /** Which meshes are shown may have changed. */
  refreshVisibility(): void;
  /** How the user likes all the layers laid out. */
  arrangement(): Arrangement;
  setArrangement(a: Arrangement): void;
  /** Whether the list of layers in the panel is unfolded. */
  listOpen(): boolean;
  setListOpen(open: boolean): void;
  changed(): void;
  /** What the detail popup shows beside the structure. */
  panels: DetailPanels;
  /** Open the comments panel targeting a specific anatomical layer/structure. */
  commentOn?(subject: string): void;
}

/** Text drawn over the picture, for saving it as an image. */
export interface SplitMark {
  text: string;
  x: number;
  y: number;
  align: "left" | "right" | "center";
  line?: [number, number, number, number];
  /** An arrow: its line and its head as SVG paths, and its colour. */
  path?: { line: string; head: string; color: string };
}

interface Piece {
  layer: PlanLayer;
  /** Centre and half-size at rest. */
  c: Vec3;
  half: Vec3;
  /** Place on the screen plane in metres from the anchor, and how far apart (0 at rest, 1 in place). */
  now: { x: number; y: number; k: number };
  from: { x: number; y: number; k: number };
  to: { x: number; y: number; k: number };
  /** Half-height of the tallest layer in the row, so the names in a row line up, and what it is on its way to. */
  drop: number;
  dropTo: number;
  /** Points on its surface, for its outline. */
  pts: Vec3[];
  /** Where the user has put it, like `to`; null while it lies where the layout placed it. */
  put: { x: number; y: number } | null;
}

interface Callout {
  ci: number;
  p: Vec3;
  el: HTMLButtonElement;
  line: SVGPathElement;
  dot: SVGCircleElement;
  side: "left" | "right";
  w: number;
  h: number;
}

interface LinkView {
  el: HTMLButtonElement;
  line: SVGPathElement;
  hit: SVGPathElement;
  head: SVGPathElement;
  w: number;
  h: number;
  /** Between layers that lie anywhere: the bend chosen, and the one drawn on its way there. */
  goal: Bend | null;
  bend: Bend | null;
}

interface CardView {
  root: HTMLDivElement;
  foot: HTMLDivElement;
  num: HTMLElement;
  name: HTMLElement;
  count: HTMLElement;
  inspect: HTMLButtonElement;
  ports: Record<PortSide, HTMLButtonElement>;
}

const LINK_COLOR: Record<LinkKind, string> = {
  oxy: "#d8402f",
  deoxy: "#4a72d6",
  portal: "#8060c4",
  air: "#1f9db8",
  bile: "#5c9c36",
  urine: "#c9971a",
  food: "#b8713a",
  milk: "#c0679a",
  signal: "#8a62c8",
  light: "#dc9a12",
  force: "#74808d",
};
/** The stack is seen from a little to the side and above, the way its layers step back. */
const TILT_YAW = 0.42;
const TILT_PITCH = 0.2;
/** On a stage narrower than this the layers are always in a grid: a stack would be too small to read. */
const NARROW = 620;

/** A long lens, so the layers at the sides are seen from the same direction as the one in the middle. */
const LENS = (12 * Math.PI) / 180;
const DURATION = 620;
const STAGGER = 45;
/** Hovering: how quickly light and size follow (ms), how much larger, and how long it holds over a gap (ms). */
const GLIDE = 95;
const SWELL = 0.07;
const LINGER = 120;
/** How dark the other parts of a layer looked at on its own go. */
const PART_DARK = 0.75;
const reduceMotion = (): boolean => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
const ease = (k: number): number => 1 - Math.pow(1 - k, 3);
const css = (c: Rgb): string => `rgb(${c.map((v) => Math.round(v * 255)).join(",")})`;
const SVG = "http://www.w3.org/2000/svg";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
}
/** A vertex of the atlas in metres. */
function vertex(g: AtlasGeometry, i: number): Vec3 {
  const v = i * g.positionSize;
  const q: Vec3 = [g.positions[v], g.positions[v + 1], g.positions[v + 2]];
  return g.quant ? (q.map((x, a) => g.quant!.min[a] + (x / 65535) * g.quant!.extent[a]) as Vec3) : q;
}
const icon = (path: string): string => `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
export const ICONS = {
  split: '<path d="M12 3l8 4-8 4-8-4 8-4z"/><path d="M4 12l8 4 8-4M4 17l8 4 8-4"/>',
  join: '<path d="M12 3v6M9 6.5L12 9l3-2.5M12 21v-6M9 17.5l3-2.5 3 2.5M5 12h14"/>',
  prev: '<path d="M15 6l-6 6 6 6"/>',
  next: '<path d="M9 6l6 6-6 6"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a5.5 5.5 0 0 1 0 11h-3"/>',
  stack: '<rect x="3.5" y="8" width="9.5" height="12.5" rx="1.6"/><path d="M7.5 5.2h7.7a1.6 1.6 0 0 1 1.6 1.6v10.4M11.3 2.6h7.4a1.6 1.6 0 0 1 1.6 1.6v10"/>',
  grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.2"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.2"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.2"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.2"/>',
};

export class SplitView {
  plan: Plan | null = null;
  /** The layer looked at on its own, or -1 for all of them. */
  active = -1;
  private pieces: Piece[] = [];
  private anchor: Vec3 = [0, 0, 0];
  private spread = 1;
  private hover = -1;
  private t0 = 0;
  private raf = 0;
  private closing: (() => void) | null = null;
  private layerOf = new Map<number, number>();
  private callouts: Callout[] = [];
  /** Points on the surface of each part, the first nearest its middle. */
  private anchors = new Map<number, Vec3[]>();
  /** The view the lines were last aimed for, and the wait before aiming them again. */
  private aimed = "";
  private aimTimer = 0;
  private range: [number, number] = [0, 1];
  /** Size of each name on the picture, in CSS pixels. */
  private tagSizes: { w: number; h: number }[] = [];
  /** The lines from the names to their layers. */
  private leads: SVGPathElement[] = [];
  /** Whether the layers stand one behind the other now (not in a grid, nor one on its own). */
  private stacked = false;
  /** The view the stack chose for itself, to tell whether the user has turned it since. */
  private posed: [number, number] | null = null;
  private links: LinkView[] = [];
  private linkHover = -1;
  private flowLinks: FlowLink[] = [];
  private flowsCustomized = false;
  private cards: CardView[] = [];
  private cardRects: (CardRect | null)[] = [];
  private readonly cardsLayer = el("div", "split-cards-layer");
  private readonly previewLine = document.createElementNS(SVG, "path");
  private readonly previewHead = document.createElementNS(SVG, "path");
  private flowEditor: HTMLElement | null = null;
  private readonly popup: SplitDetailPopup;
  private connecting: {
    from: number;
    fromPort: PortSide;
    pointerId: number;
    target: number;
    targetPort?: PortSide;
  } | null = null;

  // What the pointer brings out, on its way from one state to the next.
  /** The part pointed at in a layer looked at on its own, or -1. */
  private part = -1;
  private leaveTimer = 0;
  private glideRaf = 0;
  private glideAt = 0;
  /** How dark each mesh is and is to be. */
  private dark = { now: new Float32Array(0), to: new Float32Array(0) };
  /** How far each layer has come to the front (0 to 1), and is to. */
  private lift: { now: number; to: number }[] = [];

  private readonly bar = el("div", "split-bar");
  private readonly overlay = el("div", "split-overlay");
  private readonly lines = document.createElementNS(SVG, "svg");
  private readonly tags: HTMLButtonElement[] = [];
  private readonly title = el("b");
  private readonly sub = el("small");
  private readonly slider = el("input");
  private readonly btn: Record<"prev" | "next" | "layout" | "reset" | "all" | "join", HTMLButtonElement>;

  constructor(
    private readonly host: SplitHost,
    private readonly stage: HTMLElement,
    private readonly panel: HTMLElement,
  ) {
    const button = (key: string, path: string, run: () => void): HTMLButtonElement => {
      const b = el("button", key);
      b.type = "button";
      b.innerHTML = icon(path);
      b.addEventListener("click", run);
      return b;
    };
    this.btn = {
      prev: button("sq", ICONS.prev, () => this.step(-1)),
      next: button("sq", ICONS.next, () => this.step(1)),
      layout: button("sq", ICONS.grid, () => {
        this.host.setArrangement(this.host.arrangement() === "stack" ? "grid" : "stack");
        this.putBack();
      }),
      reset: button("sq", ICONS.undo, () => this.putBack()),
      all: button("wide", ICONS.split, () => this.show(-1)),
      join: button("wide main", ICONS.join, () => this.host.toggle()),
    };
    this.btn.all.append(el("span"));
    this.btn.join.append(el("span"));
    this.slider.type = "range";
    this.slider.min = "0";
    this.slider.max = "100";
    this.slider.addEventListener("input", () => {
      this.spread = Number(this.slider.value) / 100;
      this.host.renderer.requestRender();
    });
    const text = el("div", "split-title");
    text.append(this.title, this.sub);
    this.bar.append(this.btn.prev, text, this.btn.next, this.slider, this.btn.reset, this.btn.layout, this.btn.all, this.btn.join);
    this.bar.setAttribute("role", "group");
    this.lines.setAttribute("class", "split-lines");
    this.lines.setAttribute("aria-hidden", "true");
    this.previewLine.setAttribute("class", "split-flow-preview");
    this.previewHead.setAttribute("class", "split-flow-preview-head");
    this.previewLine.style.display = this.previewHead.style.display = "none";
    this.lines.append(this.previewLine, this.previewHead);
    this.overlay.append(this.cardsLayer, this.lines);
    this.bar.hidden = this.overlay.hidden = true;
    stage.append(this.overlay, this.bar);
    this.popup = new SplitDetailPopup({
      locale: () => this.host.locale(),
      nameOf: (ci) => this.host.nameOf(ci),
      nameOfLayer: (l) => this.nameOfLayer(l),
      panels: this.host.panels,
      linkColor: (k) => LINK_COLOR[k],
      onOpenFull: (idx) => this.show(idx),
      onSelectConcept: (ci) => this.host.select(ci),
      onComment: (_idx, layerName) => {
        const organ = this.plan ? this.host.nameOf(this.plan.ci) : "";
        this.host.commentOn?.(organ ? `${organ} · ${layerName}` : layerName);
      },
    });
    new ResizeObserver(() => this.open && this.reframe()).observe(stage);
  }

  get open(): boolean {
    return this.plan !== null && !this.closing;
  }

  private tr(key: AtlasKey, vars?: Record<string, string | number>): string {
    return at(this.host.locale(), key, vars);
  }

  nameOfLayer(l: PlanLayer): string {
    if ("text" in l.label) return l.label.text[this.host.locale()];
    if ("cat" in l.label) return categoryLabel(this.host.locale(), l.label.cat, l.label.cat);
    return this.host.nameOf(l.label.concept);
  }

  orderText(plan: Plan): string {
    return this.tr(`split.order.${plan.order}`);
  }

  // ---- opening and closing ----

  start(plan: Plan, active = -1): void {
    if (this.closing) this.finishClose();
    const body = this.host.body();
    if (!body) return;
    this.plan = plan;
    this.active = Math.max(-1, Math.min(plan.layers.length - 1, active));
    this.hover = this.linkHover = this.part = -1;
    this.carried = this.swap = -1;
    this.depth = plan.layers.map((_, i) => i).reverse();
    this.lift = plan.layers.map(() => ({ now: 0, to: 0 }));
    this.dark = { now: new Float32Array(body.atlas.elements.length), to: new Float32Array(body.atlas.elements.length) };
    this.spread = 1;
    this.slider.value = "100";
    const b = body.atlas.bbox(plan.layers.flatMap((l) => l.els))!;
    this.anchor = [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2];
    this.layerOf = new Map();
    this.anchors.clear();
    this.pieces = plan.layers.map((layer, i) => {
      for (const e of layer.els) this.layerOf.set(e, i);
      const q = body.atlas.bbox(layer.els)!;
      const rest = (): Piece["now"] => ({ x: 0, y: 0, k: 0 });
      return {
        layer,
        c: [(q[0] + q[3]) / 2, (q[1] + q[4]) / 2, (q[2] + q[5]) / 2],
        half: [(q[3] - q[0]) / 2, (q[4] - q[1]) / 2, (q[5] - q[2]) / 2],
        now: rest(),
        from: rest(),
        to: rest(),
        drop: 0,
        dropTo: 0,
        pts: this.samples(layer.els),
        put: null,
      };
    });
    this.host.renderer.offsets = new Float32Array(body.atlas.elements.length * 3);
    this.bar.hidden = this.overlay.hidden = false;
    this.stage.classList.add("splitting");
    const loaded = loadFlows(this.planKey(), plan.links, plan.layers.length);
    this.flowLinks = loaded.links;
    this.flowsCustomized = loaded.customized;
    this.buildCards();
    this.buildTags();
    this.buildLinks();
    this.host.renderer.setLens(LENS);
    const axes = this.axes();
    const off = this.host.renderer.camera.target.map((v, a) => v - this.anchor[a]);
    const along = (d: Vec3): number => off.reduce((t, v, a) => t + v * d[a], 0);
    this.pan = { x: along(axes.right), y: along(axes.up) };
    this.posed = null;
    this.pose();
    this.refresh(); // the names first: the layout leaves room for them
    this.arrange();
    this.refresh();
    this.host.refreshVisibility();
    this.host.changed();
  }

  /** Slide the layers back together, then hand the picture back. */
  close(animate = true, done?: () => void): void {
    if (!this.plan) return;
    if (this.closing) {
      if (!animate) this.finishClose();
      return;
    }
    this.stacked = false;
    this.carried = this.swap = -1;
    this.host.renderer.stack = null;
    this.host.renderer.over = [];
    this.closing = done ?? ((): void => undefined);
    this.overlay.hidden = this.bar.hidden = true;
    this.active = -1;
    clearTimeout(this.leaveTimer);
    this.hover = this.linkHover = this.part = -1;
    this.host.refreshVisibility();
    this.paint();
    if (!animate || reduceMotion()) {
      this.finishClose();
      return;
    }
    for (const p of this.pieces) {
      p.from = { x: p.now.x * this.spread, y: p.now.y * this.spread, k: p.now.k * this.spread };
      p.to = { x: 0, y: 0, k: 0 };
    }
    this.spread = 1;
    this.animate();
  }

  private finishClose(): void {
    const done = this.closing;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    cancelAnimationFrame(this.glideRaf);
    this.glideRaf = 0;
    clearTimeout(this.leaveTimer);
    this.closing = null;
    this.plan = null;
    this.pieces = [];
    this.flowLinks = [];
    this.flowsCustomized = false;
    this.popup.close();
    this.closeFlowEditor();
    this.cancelConnect();
    this.clearCards();
    this.clearCallouts();
    for (const t of [...this.tags.splice(0), ...this.leads.splice(0)]) t.remove();
    this.clearLinks();
    this.stacked = false;
    this.host.renderer.offsets = null;
    this.host.renderer.stack = null;
    this.host.renderer.over = [];
    this.host.renderer.swell = this.host.renderer.glow = null;
    this.host.renderer.setLens();
    this.stage.classList.remove("splitting", "stacked");
    const body = this.host.body();
    if (body) for (let i = 0; i < body.atlas.elements.length; i++) this.host.renderer.setColor(i, elementColor(body.atlas, i));
    this.host.renderer.requestRender();
    this.host.changed();
    done?.();
  }

  /** Look at one layer on its own, or at all of them (-1). */
  show(i: number): void {
    if (!this.plan || this.closing || i === this.active) return;
    this.closeFlowEditor();
    this.active = i;
    this.point(-1);
    for (const p of this.pieces) p.now = { x: p.now.x * this.spread, y: p.now.y * this.spread, k: p.now.k * this.spread };
    this.spread = 1;
    this.slider.value = "100";
    this.host.refreshVisibility();
    this.arrange();
    this.refresh();
    this.host.changed();
  }

  step(d: number): void {
    if (!this.plan) return;
    const n = this.plan.layers.length;
    this.show(this.active < 0 ? (d > 0 ? 0 : n - 1) : (this.active + d + n) % n);
  }

  /** The layer a mesh is in, or -1. */
  layerAt(e: number): number {
    return this.layerOf.get(e) ?? -1;
  }

  /** Whether a mesh belongs to the structure taken apart, shown in a layer or left out as a stray copy. */
  holds(e: number): boolean {
    return this.layerOf.has(e) || !!this.plan?.strays.includes(e);
  }

  /** Open the interactive 3D Apple-glass detail popup for layer `i`. */
  inspectLayer(i: number): void {
    const body = this.host.body();
    if (!this.plan || !body || this.closing || i < 0 || i >= this.plan.layers.length) return;
    this.closeFlowEditor();
    this.popup.open(this.plan, i, body.atlas, body.geometry, this.flowLinks);
  }

  /** Whether the interactive detail popup is currently open. */
  get popupOpen(): boolean {
    return this.popup.isOpen;
  }

  /** Whether cards are currently shown (grid/exploded card layout, not stacked and not single-layer). */
  get cardsMode(): boolean {
    return this.open && this.active < 0 && !this.stacked;
  }

  private planKey(): string {
    if (!this.plan) return "";
    const body = this.host.body();
    const id = body?.atlas.concepts[this.plan.ci]?.id ?? String(this.plan.ci);
    return `${id}:${this.plan.layers.map((l) => l.id).join(",")}`;
  }

  /** The layer whose place on screen is under a point of the stage, or -1. Thin vessels are hard to hit exactly. */
  layerNear(x: number, y: number): number {
    if (!this.open || this.active >= 0) return -1;
    if (this.cardsMode) {
      const hitCard = (i: number): boolean => {
        const cr = this.cardRects[i];
        return cr !== null && x >= cr.l && x <= cr.r && y >= cr.t && y <= cr.b;
      };
      if (this.hover >= 0 && hitCard(this.hover)) return this.hover;
      const found = this.pieces.findIndex((_, i) => hitCard(i));
      if (found >= 0) return found;
    }
    const holds = (p: Piece): boolean => {
      const b = this.screenBox(p);
      return b !== null && x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
    };
    // The one pointed at keeps the pointer where places overlap.
    return this.hover >= 0 && holds(this.pieces[this.hover]) ? this.hover : this.pieces.findIndex(holds);
  }

  /** The layer under a point: what the pointer is on, given the mesh in front there (-1 for none). */
  layerUnder(e: number, x: number, y: number): number {
    return e < 0 ? this.layerNear(x, y) : this.layerAt(e);
  }

  /** The layers as drawn now, by points on their surface. */
  private outlines(): Outline[] {
    const r = this.host.renderer;
    const axes = this.axes();
    return this.pieces.map((p) => {
      const d = this.shiftOf(p, axes);
      return outline(p.pts.map((q) => r.project([q[0] + d[0], q[1] + d[1], q[2] + d[2]]) ?? [0, 0]));
    });
  }

  /** Points spread over the meshes of a layer, enough to know its outline. */
  private samples(els: number[]): Vec3[] {
    const { atlas, geometry: g } = this.host.body()!;
    const total = els.reduce((t, e) => t + atlas.elements[e].n, 0);
    const step = Math.max(1, Math.floor(total / 500));
    const pts: Vec3[] = [];
    for (const e of els) {
      const m = atlas.elements[e];
      for (let k = m.o; k < m.o + m.n; k += step) pts.push(vertex(g, g.indices[k]));
    }
    return pts;
  }

  /** Left, top, right and bottom of a layer on the stage, in CSS pixels. */
  private screenBox(p: Piece): [number, number, number, number] | null {
    const r = this.host.renderer;
    const { yaw, pitch, dist, fov } = r.camera;
    const axes = this.axes();
    const d = this.shiftOf(p, axes);
    const s = r.project([p.c[0] + d[0], p.c[1] + d[1], p.c[2] + d[2]]);
    if (!s) return null;
    const perPx = (2 * dist * Math.tan(fov / 2)) / Math.max(1, this.stage.clientHeight);
    const deep = Math.abs(Math.sin(yaw)) * p.half[0] + Math.abs(Math.cos(yaw)) * p.half[2];
    // The near face of a deep layer is drawn larger.
    const near = dist / Math.max(dist * 0.3, dist - deep);
    const w = ((Math.abs(Math.cos(yaw)) * p.half[0] + Math.abs(Math.sin(yaw)) * p.half[2]) / perPx) * near;
    const h = ((Math.abs(Math.cos(pitch)) * p.half[1] + Math.abs(Math.sin(pitch)) * deep) / perPx) * near;
    return [s[0] - w, s[1] - h, s[0] + w, s[1] + h];
  }

  /** Whether a mesh is out of the picture because another layer is looked at. */
  hides(e: number): boolean {
    if (!this.plan) return false;
    if (this.active < 0) return this.plan.strays.includes(e);
    return this.layerOf.get(e) !== this.active;
  }

  /** The pointer is on a mesh, or beside them all (-1), at a point of the stage. */
  over(e: number, x: number, y: number): void {
    if (!this.open || this.raf) return; // layers sliding past a resting pointer are not pointed at
    if (this.active >= 0) {
      const on = e >= 0 && this.layerAt(e) === this.active;
      this.point(-1, -1, on ? this.host.body()!.atlas.conceptOf(e) : -1, !on);
    } else this.setHover(this.layerUnder(e, x, y));
  }

  /** Point at a layer; -1 to stop pointing. */
  setHover(i: number): void {
    this.point(i, -1, -1, i < 0);
  }

  /** Point at a layer, an arrow or a part. `later`: wait a moment, so that crossing a gap does not flash. */
  private point(layer: number, link = -1, part = -1, later = false): void {
    if (!this.plan) return;
    if (later) {
      if (this.leaveTimer || (this.hover < 0 && this.linkHover < 0 && this.part < 0)) return;
      this.leaveTimer = window.setTimeout(() => this.point(-1), LINGER);
      return;
    }
    clearTimeout(this.leaveTimer);
    this.leaveTimer = 0;
    if (layer === this.hover && link === this.linkHover && part === this.part) return;
    this.hover = layer;
    this.linkHover = link;
    this.part = part;
    const i = layer;
    this.paint();
    this.markLinks();
    const dark = shades(this.pieces.length, this.flowLinks, layer, link);
    [...this.tags, ...this.leads].forEach((t, k) => t.classList.toggle("quiet", dark[k % dark.length] === DARK));
    this.tags.forEach((t, k) => t.classList.toggle("on", k === i || (link >= 0 && dark[k] === LIT)));
    this.cards.forEach((c, k) => {
      c.root.classList.toggle("on", k === i || (link >= 0 && dark[k] === LIT));
      c.root.classList.toggle("quiet", dark[k] === DARK);
    });
    for (const c of this.callouts) for (const n of [c.el, c.line, c.dot]) {
      n.classList.toggle("on", c.ci === part || c.ci === this.host.selection());
      n.classList.toggle("quiet", part >= 0 && c.ci !== part);
    }
    for (const row of this.panel.querySelectorAll<HTMLElement>("[data-layer]")) row.classList.toggle("hover", Number(row.dataset.layer) === i);
  }

  // ---- placing the layers ----

  private area(detail: boolean): Area {
    const w = this.stage.clientWidth;
    const h = this.stage.clientHeight;
    const small = w < 620;
    return {
      w,
      h,
      top: small ? 104 : 72,
      bottom: detail ? 84 : 78,
      side: detail ? (small ? 118 : Math.min(250, w * 0.25)) : small ? 12 : 44,
      label: detail ? 0 : 46,
      gap: small ? 8 : !detail && this.plan?.links.length ? 40 : 18, // room for the arrows
    };
  }

  /** Whether all the layers are to be stacked: not in the film or X-ray look, which have no front and back. */
  private get stacks(): boolean {
    const r = this.host.renderer;
    return this.host.arrangement() === "stack" && r.style === "solid" && !r.xray && this.stage.clientWidth >= NARROW;
  }

  /** Turn the body the way the stack steps back, from the side of it that faces the viewer. */
  private pose(from?: number): void {
    if (!this.stacks) return;
    const g = this.host.renderer.goal;
    const quarter = Math.PI / 2;
    // From a view it leans to already, keep to the same side.
    const base = Math.round((from ?? g.yaw - (this.leaning() ? TILT_YAW : 0)) / quarter) * quarter;
    this.posed = [base + TILT_YAW, TILT_PITCH];
  }

  /** Whether the view is still the one the stack chose, so closing it may go back to the one before. */
  leaning(): boolean {
    const g = this.host.renderer.goal;
    return this.posed !== null && Math.abs(g.yaw - this.posed[0]) < 1e-3 && Math.abs(g.pitch - this.posed[1]) < 1e-3;
  }

  /** Try the stack at growing heights kept for the arrows, until they all fit under it. */
  private stackUp(area: Area): { scale: number; cells: { x: number; y: number }[] } | null {
    const n = this.pieces.length;
    // Seen from the slant the stack takes, or from the same slant of another side.
    const wide = (p: Piece): number => 2 * Math.max(Math.cos(TILT_YAW) * p.half[0] + Math.sin(TILT_YAW) * p.half[2], Math.sin(TILT_YAW) * p.half[0] + Math.cos(TILT_YAW) * p.half[2]) * 0.96;
    const box = {
      w: Math.max(...this.pieces.map(wide)),
      h: 2 * Math.max(...this.pieces.map((p) => p.half[1])),
    };
    const links = this.plan!.links.map((l, i) => ({ from: l.from, to: l.to, w: this.links[i].w, h: this.links[i].h }));
    let room = links.length ? 30 : 0;
    let last: Stack | null = null;
    for (let k = 0; ; k++) {
      // Room for a name over each layer; less of it when there are many.
      const st: Stack | null = stackLayers(n, box, { ...area, side: 22, bottom: area.bottom + room }, n > 6 ? 86 : 100) ?? last;
      if (!st) return null;
      const shapes = st.cells.map((c, i) => {
        const [x, y] = [area.w / 2 + c.x, area.h / 2 - c.y];
        const [w, h] = [wide(this.pieces[i]) / st.scale / 2, this.pieces[i].half[1] / st.scale];
        return outline([[x - w, y - h], [x + w, y - h], [x - w, y + h], [x + w, y + h]]);
      });
      const low = Math.max(0, ...routeLinks(shapes, links, area.w).map((q, i) => q.y + links[i].h / 2));
      const over = low - (area.h - area.bottom);
      // Out of room: a low arrow may then run under the bar at the bottom, which slides away.
      if (over <= 1 || k === 6 || st === last) {
        this.stacked = true;
        return st;
      }
      last = st;
      room += over;
    }
  }

  private arrange(): void {
    const r = this.host.renderer;
    this.stacked = false;
    r.stack = null;
    const shown = this.active < 0 ? this.pieces : [this.pieces[this.active]];
    const area = this.area(this.active >= 0);
    // The width a layer sweeps as it turns lies between its width and its depth; allow for the wider.
    const boxes = shown.map((p) => ({ w: 2 * Math.max(p.half[0], p.half[2], 0.0005) * 1.06, h: 2 * Math.max(p.half[1], 0.0005) * 1.04, min: this.active < 0 ? this.tagWidth(p) : 0 }));
    const put = this.active < 0 && this.moved;
    const stack = this.active < 0 && !put && this.stacks ? this.stackUp(area) : null;
    if (put) this.stacked = this.stacks;
    this.stage.classList.toggle("stacked", this.stacked);
    this.btn.layout.hidden = this.active >= 0 || area.w < NARROW;
    let { scale, cells } = stack ? { scale: stack.scale, cells: stack.cells.map((c, i) => ({ ...c, row: i })) } : layoutLayers(boxes, area);
    // Layers the user has placed stay there: only the view is fitted round them.
    let to = { x: 0, y: 0 };
    if (put) {
      const [l, right, b, t] = this.extent(shown.map((p) => p.put!));
      scale = Math.max((right - l) / Math.max(40, area.w - 2 * area.side), (t - b) / Math.max(40, area.h - area.top - area.bottom - area.label), 1e-6);
      cells = shown.map((p, i) => ({ x: p.put!.x, y: p.put!.y, row: i }));
      to = { x: (l + right) / 2, y: (b + t) / 2 };
    }
    const tan = Math.tan(r.camera.fov / 2);
    const depth = Math.max(...shown.map((p) => Math.max(p.half[0], p.half[2])));
    // The near half of a deep layer looks bigger than the plane it is measured in: step back for it.
    const dist = (scale * area.h) / (2 * tan) + depth * 0.7;
    const perPx = (2 * dist * tan) / area.h;
    for (const p of this.pieces) {
      p.from = { ...p.now };
      p.to = { x: 0, y: 0, k: 1 };
    }
    const unit = put ? 1 : perPx;
    shown.forEach((p, i) => (p.to = { x: cells[i].x * unit, y: cells[i].y * unit, k: 1 }));
    if (put) to.y -= ((area.bottom - area.top) / 2 + (this.stacked ? -area.label / 2 : area.label / 2)) * perPx;
    this.panTo = to;
    if (!put) shown.forEach((p, i) => (p.drop = p.dropTo = Math.max(...shown.filter((_, j) => cells[j].row === cells[i].row).map((q) => q.half[1]))));
    this.measure(shown);
    this.panFrom = { ...this.pan };
    this.held = false;
    const [yaw, pitch] = stack && this.posed ? this.posed : [r.goal.yaw, r.goal.pitch];
    if (!this.keepView) r.animateTo({ ...r.goal, yaw, pitch, dist, target: [...this.anchor] }, DURATION);
    else r.animateTo({ ...r.goal, dist, target: [...this.anchor] }, DURATION);
    this.buildCallouts();
    this.paint();
    this.animate();
  }

  /** Left, right, bottom and top of layers lying at some places, in metres from the anchor. */
  private extent(at: { x: number; y: number }[], of = this.pieces): [number, number, number, number] {
    const side = of.map((p) => Math.max(p.half[0], p.half[2]));
    return [
      Math.min(...at.map((c, i) => c.x - side[i])),
      Math.max(...at.map((c, i) => c.x + side[i])),
      Math.min(...at.map((c, i) => c.y - of[i].half[1])),
      Math.max(...at.map((c, i) => c.y + of[i].half[1])),
    ];
  }

  /** How far the view may move over the layers where they are going. */
  private measure(shown: Piece[]): void {
    this.bounds = this.extent(shown.map((p) => p.to), shown);
    const ys = this.slanted ? shown.map((p) => p.to.y) : [this.bounds[2], this.bounds[3]];
    this.range = [this.anchor[1] + Math.min(0, ...ys), this.anchor[1] + Math.max(0, ...ys)];
  }

  private tagWidth(p: Piece): number {
    const t = this.tags[this.pieces.indexOf(p)];
    const was = t.hidden;
    t.hidden = false;
    const w = t.offsetWidth;
    t.hidden = was;
    return w;
  }

  /** Fit the layers in the view again (after a resize, or on request), from where they are seen now. */
  reframe(): void {
    if (!this.open) return;
    this.keepView = true;
    this.arrange();
    this.keepView = false;
  }
  private keepView = false;

  // ---- moving over the layers ----

  /** Where the middle of the stage is, from the middle of the layers: right and up on the screen, in metres. */
  private pan = { x: 0, y: 0 };
  private panFrom = { x: 0, y: 0 };
  private panTo = { x: 0, y: 0 };
  /** The user has moved it: an animation under way no longer does. */
  private held = false;
  /** How far it may go: left, right, down and up. */
  private bounds: [number, number, number, number] = [0, 0, 0, 0];

  private perPx(): number {
    const { dist, fov } = this.host.renderer.camera;
    return (2 * dist * Math.tan(fov / 2)) / Math.max(1, this.stage.clientHeight);
  }

  private moveTo(x: number, y: number): void {
    const [l, r, b, t] = this.bounds;
    this.held = true;
    this.pan = { x: Math.max(l, Math.min(r, x)), y: Math.max(b, Math.min(t, y)) };
    this.host.renderer.requestRender();
  }

  /** Drag the layers across the stage, by pixels. */
  moveBy(dx: number, dy: number): void {
    const k = this.perPx();
    this.moveTo(this.pan.x - dx * k, this.pan.y + dy * k);
  }

  /** Scroll from layer to layer: along the slant of the stack, or down the grid. */
  scrollBy(px: number): void {
    const [a, z] = [this.pieces[0].to, this.pieces[this.pieces.length - 1].to];
    const d = Math.hypot(z.x - a.x, z.y - a.y);
    if (!this.slanted || d < 1e-6) this.moveBy(0, -px);
    else this.moveBy((-px * (z.x - a.x)) / d, (px * (z.y - a.y)) / d);
  }

  /** The bar at the bottom: from the first layer of the stack (0) to the last (1), else from bottom to top. */
  moveToFraction(f: number): void {
    const [a, z] = [this.pieces[0].to, this.pieces[this.pieces.length - 1].to];
    if (this.slanted) this.moveTo(a.x + (z.x - a.x) * f, a.y + (z.y - a.y) * f);
    else this.moveTo(this.pan.x, this.range[0] - this.anchor[1] + (this.range[1] - this.range[0]) * f);
  }

  /** Zoom so that what is under a point of the stage stays under it. */
  zoomAt(factor: number, x: number, y: number): void {
    const before = this.perPx();
    this.host.renderer.zoom(factor);
    const k = before - this.perPx();
    this.moveTo(this.pan.x + (x - this.stage.clientWidth / 2) * k, this.pan.y - (y - this.stage.clientHeight / 2) * k);
  }

  // ---- taking a layer somewhere else ----

  /** The layer in the user's hand and the one it would change places with, or -1. */
  private carried = -1;
  private swap = -1;
  private carriedFrom = { x: 0, y: 0, depth: 0 };
  /** The layers from the back to the front. */
  private depth: number[] = [];

  /** Whether the user has placed the layers by hand. */
  private get moved(): boolean {
    return this.pieces.some((p) => p.put);
  }

  /** Whether the layers climb in one slanting row, as the stack lays them. */
  private get slanted(): boolean {
    return this.stacked && !this.moved;
  }

  /** Take hold of a layer. False when there is none to take, or it is on its way somewhere. */
  grab(i: number): boolean {
    const p = this.pieces[i];
    if (!this.open || !p || this.active >= 0 || this.raf || this.spread < 0.2) return false;
    this.point(i);
    this.carried = i;
    p.dropTo = p.half[1]; // out of its row, the name comes up close
    this.carriedFrom = { x: p.now.x, y: p.now.y, depth: this.depth.indexOf(i) };
    this.depth.push(...this.depth.splice(this.carriedFrom.depth, 1));
    this.paint();
    return true;
  }

  /** Move the layer held by some pixels. Close over the middle of another one, the two will change places. */
  carry(dx: number, dy: number): void {
    const p = this.pieces[this.carried];
    if (!p) return;
    const k = this.perPx() / this.spread;
    p.now.x += dx * k;
    p.now.y -= dy * k;
    p.to = { ...p.now };
    let near = -1;
    let least = Infinity;
    this.pieces.forEach((q, i) => {
      if (q === p) return;
      const d = Math.hypot(q.now.x - p.now.x, q.now.y - p.now.y) / k;
      const size = (Math.max(q.half[0], q.half[2]) + q.half[1]) / k;
      if (d < Math.max(20, Math.min(56, size * 0.3)) && d < least) [near, least] = [i, d];
    });
    if (near !== this.swap) {
      this.swap = near;
      this.paint();
    }
    this.host.renderer.requestRender();
  }

  /** Let go of the layer: it stays there, or changes places with the one under it. */
  drop(): void {
    const p = this.pieces[this.carried];
    if (!p) return;
    const q = this.pieces[this.swap];
    if (q) {
      p.to = { ...q.to };
      q.dropTo = q.half[1];
      q.to = { x: this.carriedFrom.x, y: this.carriedFrom.y, k: 1 };
      // Their places in depth change too, so a stack stays a stack.
      this.depth.splice(this.depth.indexOf(this.carried), 1);
      this.depth.splice(this.carriedFrom.depth, 0, this.carried);
      const [a, b] = [this.depth.indexOf(this.carried), this.depth.indexOf(this.swap)];
      [this.depth[a], this.depth[b]] = [this.depth[b], this.depth[a]];
    }
    for (const o of this.pieces) {
      o.put = { x: o.to.x, y: o.to.y };
      o.from = { ...o.now };
    }
    this.carried = this.swap = -1;
    this.held = true;
    this.measure(this.pieces);
    this.btn.reset.hidden = false;
    this.point(-1, -1, -1, true);
    this.paint();
    this.animate();
  }

  /** Every layer back where the layout places it. */
  private putBack(): void {
    for (const p of this.pieces) p.put = null;
    this.depth = this.pieces.map((_, i) => i).reverse();
    this.pose();
    this.rearrange();
  }

  /** Back to the view and the size the layers opened in; with an angle, seen from that side again. */
  refit(yaw?: number): void {
    this.pose(yaw);
    if (yaw !== undefined && !(this.stacked && this.posed)) {
      const { renderer: r } = this.host;
      r.animateTo({ ...r.goal, yaw, pitch: 0.05 }); // laying the layers out anew keeps this angle
    }
    this.rearrange();
  }

  /** Lay the layers out anew in the arrangement asked for. */
  private rearrange(): void {
    if (!this.open) return;
    this.point(-1);
    this.arrange();
    this.refresh();
  }

  /** Heights the up/down slider may reach while the layers are laid out. */
  slideRange(): [number, number] {
    return this.range;
  }

  private animate(): void {
    cancelAnimationFrame(this.raf);
    this.t0 = performance.now();
    const still = reduceMotion();
    const tick = (): void => {
      const t = performance.now() - this.t0;
      let busy = false;
      this.pieces.forEach((p, i) => {
        const k = still ? 1 : Math.max(0, Math.min(1, (t - i * STAGGER) / DURATION));
        if (k < 1) busy = true;
        const e = ease(k);
        for (const a of ["x", "y", "k"] as const) p.now[a] = p.from[a] + (p.to[a] - p.from[a]) * e;
        if (i === 0 && !this.held) this.pan = { x: this.panFrom.x + (this.panTo.x - this.panFrom.x) * e, y: this.panFrom.y + (this.panTo.y - this.panFrom.y) * e };
      });
      this.host.renderer.requestRender();
      if (busy) this.raf = requestAnimationFrame(tick);
      else {
        this.raf = 0;
        if (this.closing) this.finishClose();
      }
    };
    tick();
  }

  /** Right and up on the screen, as directions in the body. */
  private axes(): { right: Vec3; up: Vec3 } {
    const { yaw, pitch } = this.host.renderer.camera;
    return {
      right: [Math.cos(yaw), 0, -Math.sin(yaw)],
      up: [-Math.sin(pitch) * Math.sin(yaw), Math.cos(pitch), -Math.sin(pitch) * Math.cos(yaw)],
    };
  }

  private shiftOf(p: Piece, axes = this.axes()): Vec3 {
    const { x, y, k } = p.now;
    const s = this.spread;
    return [0, 1, 2].map((a) => ((this.anchor[a] - p.c[a]) * k + axes.right[a] * x + axes.up[a] * y) * s) as Vec3;
  }

  /** Before each picture: move every mesh with its layer. */
  beforeDraw(): void {
    const off = this.host.renderer.offsets;
    if (!off || !this.plan) return;
    const axes = this.axes();
    // The camera follows the layers' own plane, so a turn of the view does not shift them.
    if (!this.closing) this.host.renderer.camera.target = [0, 1, 2].map((a) => this.anchor[a] + axes.right[a] * this.pan.x + axes.up[a] * this.pan.y) as Vec3;
    for (const p of this.pieces) {
      const d = this.shiftOf(p, axes);
      for (const e of p.layer.els) off.set(d, e * 3);
    }
    this.swell();
    if (this.stacked || (this.active < 0 && this.moved) || this.carried >= 0) this.order();
    else {
      this.host.renderer.stack = null;
      this.host.renderer.over = [];
    }
  }

  /** The layers pointed at are drawn a little larger, about their own middle. */
  private swell(): void {
    const r = this.host.renderer;
    if (!this.lift.some((l) => l.now > 0)) {
      r.swell = null;
      return;
    }
    r.swell ??= new Float32Array(this.dark.now.length * 4);
    const z = r.swell;
    for (let k = 3; k < z.length; k += 4) z[k] = 1;
    this.pieces.forEach((p, i) => {
      for (const e of p.layer.els) z.set([...p.c, 1 + SWELL * this.lift[i].now], e * 4);
    });
  }

  /** Which layer is painted over which: the first in front, but one pointed at fades in before all. */
  private order(): void {
    const order = this.depth;
    const r = this.host.renderer;
    r.stack = order.filter((i) => this.lift[i].now < 1).map((i) => this.pieces[i].layer.els);
    r.over = order
      .filter((i) => this.lift[i].now > 0)
      .sort((a, b) => this.lift[a].now - this.lift[b].now)
      .map((i) => ({ els: this.pieces[i].layer.els, alpha: this.lift[i].now }));
  }

  /** How far a mesh has been moved. */
  offsetOf(e: number): Vec3 {
    const off = this.host.renderer.offsets;
    return off ? [off[e * 3], off[e * 3 + 1], off[e * 3 + 2]] : [0, 0, 0];
  }

  // ---- colours ----

  /** Set out for the light and shade that what is pointed at asks for. */
  private paint(): void {
    const body = this.host.body();
    if (!body || !this.plan) return;
    const dark = shades(this.pieces.length, this.flowLinks, this.hover, this.linkHover);
    const any = this.hover >= 0 || this.linkHover >= 0;
    // While a layer is moved the others stay easy to see, the one it would change places with most of all.
    if (this.carried >= 0) dark.forEach((_, i) => (dark[i] = i === this.carried || i === this.swap ? LIT : TIED));
    this.pieces.forEach((p, i) => {
      this.lift[i].to = any && dark[i] === LIT ? 1 : 0;
      for (const e of p.layer.els) this.dark.to[e] = this.part >= 0 ? (body.atlas.conceptOf(e) === this.part ? LIT : PART_DARK) : dark[i];
    });
    this.color();
    if (reduceMotion()) this.glide(Infinity);
    else if (!this.glideRaf) {
      this.glideAt = performance.now();
      this.glideRaf = requestAnimationFrame(this.glideTick);
    }
  }

  private readonly glideTick = (): void => {
    const t = performance.now();
    const ms = Math.min(50, t - this.glideAt);
    this.glideAt = t;
    this.glideRaf = this.glide(ms) ? requestAnimationFrame(this.glideTick) : 0;
  };

  /** Move light, shade and size on by some milliseconds; false once they are there. */
  private glide(ms: number): boolean {
    let busy = false;
    const { now, to } = this.dark;
    this.pieces.forEach((p, i) => {
      const l = this.lift[i];
      l.now = towards(l.now, l.to, ms, GLIDE);
      if (l.now !== l.to) busy = true;
      for (const e of p.layer.els) {
        now[e] = towards(now[e], to[e], ms, GLIDE);
        if (Math.abs(now[e] - to[e]) > 1e-3) busy = true;
      }
    });
    this.color();
    return busy;
  }

  private color(): void {
    const body = this.host.body();
    if (!body || !this.plan) return;
    const r = this.host.renderer;
    // On a dark stage the shade stops earlier, or the layers would sink into it.
    const floor = r.background[0] + r.background[1] + r.background[2] > 1.5 ? 0.5 : 0.46;
    r.glow ??= new Float32Array(this.dark.now.length).fill(1);
    for (const p of this.pieces) {
      for (const e of p.layer.els) {
        const d = this.dark.now[e];
        r.setColor(e, darken(this.plan.colors.get(e) ?? elementColor(body.atlas, e), d, floor));
        r.glow[e] = 1 - 0.7 * d;
      }
    }
    r.requestRender();
  }

  /** The theme or the film look changed. */
  repaint(): void {
    if (!this.plan) return;
    this.paint();
    if (this.open && this.active < 0 && this.stacks !== this.stacked) this.reframe();
  }

  // ---- iOS frosted-glass cards & Figma-style flow ports ----

  private clearCards(): void {
    for (const c of this.cards.splice(0)) c.root.remove();
    this.cardRects = [];
  }

  private buildCards(): void {
    this.clearCards();
    const INSPECT_ICON = '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>';
    this.pieces.forEach((p, i) => {
      const root = el("div", "split-card-box");
      root.style.setProperty("--c", css(p.layer.color));
      root.hidden = true;

      const inspect = el("button", "split-card-inspect");
      inspect.type = "button";
      inspect.innerHTML = icon(INSPECT_ICON);
      inspect.addEventListener("pointerdown", (e) => e.stopPropagation());
      inspect.addEventListener("click", (e) => {
        e.stopPropagation();
        this.inspectLayer(i);
      });
      inspect.addEventListener("pointerenter", () => this.setHover(i));
      inspect.addEventListener("pointerleave", () => this.setHover(-1));

      const foot = el("div", "split-card-foot");
      const num = el("i", "split-card-num", String(i + 1));
      const name = el("span", "split-card-name");
      const count = el("small", "split-card-count");
      foot.append(num, name, count);
      this.dragByCard(foot, i);
      foot.addEventListener("pointerenter", () => this.setHover(i));
      foot.addEventListener("pointerleave", () => this.setHover(-1));

      const ports = {} as Record<PortSide, HTMLButtonElement>;
      for (const side of PORT_SIDES) {
        const port = el("button", `split-port ${side}`);
        port.type = "button";
        port.dataset.side = side;
        port.addEventListener("pointerdown", (e) => this.startConnect(e, i, side));
        port.addEventListener("pointerenter", () => this.setHover(i));
        port.addEventListener("pointerleave", () => !this.connecting && this.setHover(-1));
        root.append(port);
        ports[side] = port;
      }

      root.append(inspect, foot);
      this.cardsLayer.append(root);
      this.cards.push({ root, foot, num, name, count, inspect, ports });
      this.cardRects.push(null);
    });
  }

  /** Drag a card by its frosted footer to reposition/swap it; a plain click opens the 3D Detail Popup. */
  private dragByCard(handle: HTMLElement, i: number): void {
    let at: { x: number; y: number; id: number } | null = null;
    let moving = false;
    handle.addEventListener("pointerdown", (e) => {
      if (e.button || at) return;
      e.stopPropagation();
      moving = false;
      at = { x: e.clientX, y: e.clientY, id: e.pointerId };
      handle.setPointerCapture(e.pointerId);
    });
    handle.addEventListener("pointermove", (e) => {
      if (at?.id !== e.pointerId) return;
      const [dx, dy] = [e.clientX - at.x, e.clientY - at.y];
      if (!moving) {
        if (Math.hypot(dx, dy) < (e.pointerType === "touch" ? 8 : 4) || !this.grab(i)) return;
        moving = true;
      }
      this.carry(dx, dy);
      at.x = e.clientX;
      at.y = e.clientY;
    });
    const end = (e: PointerEvent): void => {
      if (at?.id !== e.pointerId) return;
      at = null;
      if (moving) this.drop();
      else if (e.type === "pointerup") this.inspectLayer(i);
      moving = false;
    };
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  }

  /** Figma-style drag-from-port to connect one layer card to another. */
  private startConnect(e: PointerEvent, from: number, fromPort: PortSide): void {
    if (e.button !== 0 || !this.cardsMode) return;
    e.preventDefault();
    e.stopPropagation();
    this.closeFlowEditor();
    const portBtn = this.cards[from]?.ports[fromPort];
    if (!portBtn) return;
    portBtn.setPointerCapture(e.pointerId);
    this.connecting = { from, fromPort, pointerId: e.pointerId, target: -1 };
    this.stage.classList.add("connecting");
    this.cards[from].root.classList.add("connect-source");

    const updatePreview = (clientX: number, clientY: number): void => {
      if (!this.connecting) return;
      const base = this.stage.getBoundingClientRect();
      const x = clientX - base.left;
      const y = clientY - base.top;
      const srcRect = this.cardRects[from];
      if (!srcRect) return;
      const a = portPoint(srcRect, fromPort);

      let target = -1;
      let targetPort: PortSide | undefined;
      let snapPt: [number, number] = [x, y];
      for (let k = 0; k < this.cardRects.length; k++) {
        if (k === from) continue;
        const cr = this.cardRects[k];
        if (!cr) continue;
        const pad = 18;
        if (x >= cr.l - pad && x <= cr.r + pad && y >= cr.t - pad && y <= cr.b + pad) {
          const near = nearestPort(cr, x, y);
          target = k;
          targetPort = near.side;
          snapPt = near.point;
          break;
        }
      }
      this.connecting.target = target;
      this.connecting.targetPort = targetPort;
      this.cards.forEach((c, k) => {
        c.root.classList.toggle("drop-target", k === target);
        for (const s of PORT_SIDES) c.ports[s].classList.toggle("snap", k === target && s === targetPort);
      });
      const prev = previewFlowPath(a, fromPort, snapPt, targetPort);
      this.previewLine.style.display = this.previewHead.style.display = "";
      this.previewLine.setAttribute("d", prev.line);
      this.previewHead.setAttribute("d", prev.head);
    };

    const onMove = (ev: PointerEvent): void => {
      if (this.connecting?.pointerId !== ev.pointerId) return;
      updatePreview(ev.clientX, ev.clientY);
    };
    const onEnd = (ev: PointerEvent): void => {
      if (this.connecting?.pointerId !== ev.pointerId) return;
      portBtn.removeEventListener("pointermove", onMove);
      portBtn.removeEventListener("pointerup", onEnd);
      portBtn.removeEventListener("pointercancel", onEnd);
      const { target, targetPort } = this.connecting;
      this.cancelConnect();
      if (ev.type === "pointerup" && target >= 0 && target !== from && this.plan) {
        const defaultLabel =
          this.host.locale() === "vi"
            ? `${this.nameOfLayer(this.pieces[from].layer)} → ${this.nameOfLayer(this.pieces[target].layer)}`
            : `${this.nameOfLayer(this.pieces[from].layer)} → ${this.nameOfLayer(this.pieces[target].layer)}`;
        const created: FlowLink = {
          id: makeFlowId(),
          from,
          to: target,
          fromPort,
          toPort: targetPort,
          kind: "oxy",
          text: { vi: defaultLabel, en: defaultLabel },
          dashed: true,
          custom: true,
        };
        this.flowLinks.push(created);
        this.persistFlows();
        this.buildLinks();
        this.nameLinks();
        this.draw();
        this.openFlowEditor(this.flowLinks.length - 1);
      }
    };
    portBtn.addEventListener("pointermove", onMove);
    portBtn.addEventListener("pointerup", onEnd);
    portBtn.addEventListener("pointercancel", onEnd);
    updatePreview(e.clientX, e.clientY);
  }

  private cancelConnect(): void {
    this.connecting = null;
    this.stage.classList.remove("connecting");
    this.previewLine.style.display = this.previewHead.style.display = "none";
    for (const c of this.cards) {
      c.root.classList.remove("connect-source", "drop-target");
      for (const s of PORT_SIDES) c.ports[s].classList.remove("snap");
    }
  }

  private persistFlows(): void {
    this.flowsCustomized = true;
    saveFlows(this.planKey(), this.flowLinks);
    this.host.changed();
  }

  private resetFlows(): void {
    if (!this.plan) return;
    this.closeFlowEditor();
    clearSavedFlows(this.planKey());
    this.flowLinks = defaultFlowLinks(this.plan.links);
    this.flowsCustomized = false;
    this.buildLinks();
    this.nameLinks();
    this.draw();
    this.host.changed();
  }

  private closeFlowEditor(): void {
    this.flowEditor?.remove();
    this.flowEditor = null;
  }

  /** Inline Apple-glass popover to edit a flow's label, colour/kind, style, direction or delete it. */
  private openFlowEditor(index: number): void {
    this.closeFlowEditor();
    const fl = this.flowLinks[index];
    const lv = this.links[index];
    if (!fl || !lv || !this.plan) return;

    const pop = el("div", "split-flow-editor");
    pop.setAttribute("role", "dialog");
    pop.addEventListener("pointerdown", (e) => e.stopPropagation());

    const head = el("div", "sfe-head");
    const routeText = `${this.nameOfLayer(this.pieces[fl.from].layer)} → ${this.nameOfLayer(this.pieces[fl.to].layer)}`;
    head.append(el("b", "", routeText));
    const closeBtn = el("button", "sfe-x", "×");
    closeBtn.type = "button";
    closeBtn.title = this.tr("practice.close");
    closeBtn.addEventListener("click", () => this.closeFlowEditor());
    head.append(closeBtn);

    const input = el("input", "sfe-input");
    input.type = "text";
    input.value = fl.text[this.host.locale()];
    input.placeholder = this.tr("split.flowLabelPh");
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") {
        e.preventDefault();
        commitText();
        this.closeFlowEditor();
      } else if (e.key === "Escape") {
        this.closeFlowEditor();
      }
    });
    const commitText = (): void => {
      const val = input.value.trim();
      if (!val) return;
      fl.text = { ...fl.text, [this.host.locale()]: val };
      this.persistFlows();
      this.nameLinks();
      this.draw();
    };
    input.addEventListener("input", commitText);

    const kinds = el("div", "sfe-kinds");
    for (const kind of Object.keys(LINK_COLOR) as LinkKind[]) {
      const sw = el("button", "sfe-swatch");
      sw.type = "button";
      sw.style.setProperty("--k", LINK_COLOR[kind]);
      sw.classList.toggle("on", fl.kind === kind);
      sw.title = kind;
      sw.addEventListener("click", () => {
        fl.kind = kind;
        for (const n of [lv.line, lv.head, lv.el]) n.style.setProperty("--k", LINK_COLOR[kind]);
        for (const b of kinds.querySelectorAll("button")) b.classList.toggle("on", b === sw);
        this.persistFlows();
      });
      kinds.append(sw);
    }

    const row = el("div", "sfe-actions");
    const btnFlip = el("button", "sfe-btn", this.tr("split.flowFlip"));
    btnFlip.type = "button";
    btnFlip.addEventListener("click", () => {
      [fl.from, fl.to] = [fl.to, fl.from];
      [fl.fromPort, fl.toPort] = [fl.toPort, fl.fromPort];
      this.persistFlows();
      this.nameLinks();
      this.draw();
      this.openFlowEditor(index);
    });

    const btnDash = el("button", "sfe-btn", fl.dashed !== false ? this.tr("split.flowSolid") : this.tr("split.flowDashed"));
    btnDash.type = "button";
    btnDash.addEventListener("click", () => {
      fl.dashed = fl.dashed === false;
      lv.line.classList.toggle("solid", fl.dashed === false);
      btnDash.textContent = fl.dashed !== false ? this.tr("split.flowSolid") : this.tr("split.flowDashed");
      this.persistFlows();
    });

    const btnDel = el("button", "sfe-btn danger", this.tr("practice.delete"));
    btnDel.type = "button";
    btnDel.addEventListener("click", () => {
      this.flowLinks.splice(index, 1);
      this.closeFlowEditor();
      this.persistFlows();
      this.buildLinks();
      this.nameLinks();
      this.draw();
    });

    row.append(btnFlip, btnDash, btnDel);
    if (this.flowsCustomized) {
      const btnReset = el("button", "sfe-btn", this.tr("split.flowReset"));
      btnReset.type = "button";
      btnReset.addEventListener("click", () => this.resetFlows());
      row.append(btnReset);
    }

    pop.append(head, input, kinds, row);
    this.overlay.append(pop);
    this.flowEditor = pop;

    // Position smartly near the flow pill inside the stage
    const stageRect = this.stage.getBoundingClientRect();
    const pillRect = lv.el.getBoundingClientRect();
    const pw = pop.offsetWidth || 268;
    const ph = pop.offsetHeight || 160;
    const px = Math.max(12, Math.min(stageRect.width - pw - 12, pillRect.left - stageRect.left + pillRect.width / 2 - pw / 2));
    const py =
      pillRect.bottom - stageRect.top + 10 + ph < stageRect.height - 12
        ? pillRect.bottom - stageRect.top + 10
        : Math.max(68, pillRect.top - stageRect.top - ph - 10);
    pop.style.left = `${px}px`;
    pop.style.top = `${py}px`;
    requestAnimationFrame(() => input.focus());
  }

  // ---- names on the picture ----

  private buildTags(): void {
    for (const t of [...this.tags.splice(0), ...this.leads.splice(0)]) t.remove();
    this.pieces.forEach((p, i) => {
      const lead = document.createElementNS(SVG, "path");
      lead.setAttribute("class", "split-lead-line");
      this.lines.append(lead);
      this.leads.push(lead);
      const b = el("button", "split-tag");
      b.type = "button";
      b.append(el("i", "", String(i + 1)), el("span"));
      b.style.setProperty("--c", css(p.layer.color));
      this.dragByTag(b, i);
      b.addEventListener("pointerenter", () => this.setHover(i));
      b.addEventListener("pointerleave", () => this.setHover(-1));
      b.addEventListener("focus", () => this.setHover(i));
      b.addEventListener("blur", () => this.setHover(-1));
      this.overlay.append(b);
      this.tags.push(b);
    });
  }

  /** A layer can be taken by its name too, which is easier for a small one. Without a move it is a click. */
  private dragByTag(b: HTMLButtonElement, i: number): void {
    let at: { x: number; y: number; id: number } | null = null;
    let moving = false;
    b.addEventListener("pointerdown", (e) => {
      moving = false;
      if (e.button || at) return;
      at = { x: e.clientX, y: e.clientY, id: e.pointerId };
      b.setPointerCapture(e.pointerId);
    });
    b.addEventListener("pointermove", (e) => {
      if (at?.id !== e.pointerId) return;
      const [dx, dy] = [e.clientX - at.x, e.clientY - at.y];
      if (!moving) {
        if (Math.hypot(dx, dy) < (e.pointerType === "touch" ? 8 : 4) || !this.grab(i)) return;
        moving = true;
      }
      this.carry(dx, dy);
      at.x = e.clientX;
      at.y = e.clientY;
    });
    const end = (e: PointerEvent): void => {
      if (at?.id !== e.pointerId) return;
      at = null;
      if (moving) this.drop();
    };
    b.addEventListener("pointerup", end);
    b.addEventListener("pointercancel", end);
    b.addEventListener("click", () => {
      if (!moving) this.show(i);
      moving = false;
    });
  }

  // ---- arrows between the layers ----

  private clearLinks(): void {
    for (const l of this.links.splice(0)) {
      l.el.remove();
      l.line.remove();
      l.hit.remove();
      l.head.remove();
    }
  }

  private buildLinks(): void {
    this.clearLinks();
    this.flowLinks.forEach((l, i) => {
      const line = document.createElementNS(SVG, "path");
      const hit = document.createElementNS(SVG, "path");
      const head = document.createElementNS(SVG, "path");
      line.setAttribute("class", l.dashed === false ? "split-flow solid" : "split-flow");
      hit.setAttribute("class", "split-flow-hit");
      head.setAttribute("class", "split-head-mark");
      const b = el("button", "split-link");
      b.type = "button";
      for (const n of [line, head, b]) n.style.setProperty("--k", LINK_COLOR[l.kind]);
      const over = (on: boolean): void => {
        this.point(-1, on ? i : -1, -1, !on);
      };
      for (const target of [b, hit]) {
        target.addEventListener("pointerenter", () => over(true));
        target.addEventListener("pointerleave", () => over(false));
      }
      b.addEventListener("focus", () => over(true));
      b.addEventListener("blur", () => over(false));
      const openOrShow = (ev: Event): void => {
        ev.stopPropagation();
        if (this.cardsMode) this.openFlowEditor(i);
        else this.show(l.to);
      };
      b.addEventListener("click", openOrShow);
      hit.addEventListener("click", openOrShow);
      this.lines.append(line, hit, head);
      this.overlay.append(b);
      this.links.push({ el: b, line, hit, head, w: 0, h: 0, goal: null, bend: null });
    });
  }

  private nameLinks(): void {
    this.links.forEach((v, i) => {
      const l = this.flowLinks[i];
      if (!l) return;
      v.el.textContent = l.text[this.host.locale()];
      v.el.title = `${this.nameOfLayer(this.pieces[l.from].layer)} → ${this.nameOfLayer(this.pieces[l.to].layer)}`;
      v.el.hidden = false;
      v.w = v.el.offsetWidth;
      v.h = v.el.offsetHeight;
    });
  }

  /** Bring out the arrows of the layer pointed at, and quieten the rest. */
  private markLinks(): void {
    this.links.forEach((v, i) => {
      const l = this.flowLinks[i];
      if (!l) return;
      const on = this.linkHover === i || (this.hover >= 0 && (l.from === this.hover || l.to === this.hover));
      const quiet = !on && (this.linkHover >= 0 || this.hover >= 0);
      for (const n of [v.el, v.line, v.head]) {
        n.classList.toggle("on", on);
        n.classList.toggle("quiet", quiet);
      }
    });
  }

  /** Arrows between layers that lie side by side or where the user put them: curves round what is in the way. */
  private drawCurves(shapes: Outline[], names: (Rect | null)[], k: number): void {
    const [w, h] = [this.stage.clientWidth, this.stage.clientHeight];
    const small = w < NARROW;
    const links = this.flowLinks.map((l, i) => ({ from: l.from, to: l.to, w: small ? 1 : this.links[i].w, h: small ? 1 : this.links[i].h }));
    if (!links.length) return;
    // Choosing the bends takes a while: only when something has moved, and not for every picture of a move.
    const t = performance.now();
    const lie = [w, h, ...shapes.flatMap((o) => [o.l, o.t, o.r, o.b]), ...names.flatMap((n) => n ?? [0]), ...links.map((l) => l.w)].map(Math.round).join();
    const known = this.links.every((v) => v.goal);
    const wait = known && lie !== this.lie && t - this.lieAt < 90;
    const same = wait || (known && lie === this.lie);
    if (!same) [this.lie, this.lieAt] = [lie, t];
    const goals = same ? this.links.map((v) => v.goal!) : bendLinks(shapes, names, links, [6, small ? 104 : 66, w - 6, h - 12], this.links.map((v) => v.goal));
    const ms = Math.min(50, t - this.curvesAt);
    this.curvesAt = t;
    let busy = wait;
    this.links.forEach((v, i) => {
      const goal = (v.goal = goals[i]);
      const was = v.bend && !reduceMotion() ? v.bend : goal;
      v.bend = { bow: towards(was.bow, goal.bow, ms, GLIDE), at: towards(was.at, goal.at, ms, GLIDE) };
      if (v.bend.bow !== goal.bow || v.bend.at !== goal.at) busy = true;
      const cv = curve(shapes[links[i].from], shapes[links[i].to], v.bend.bow);
      const d = drawCurve(cv);
      v.line.style.display = v.hit.style.display = v.head.style.display = "";
      v.line.setAttribute("d", d.line);
      v.hit.setAttribute("d", d.line);
      v.head.setAttribute("d", d.head);
      const [x, y] = pointOn(cv, v.bend.at);
      // On a narrow stage there is only room for the arrows; the card says what each one carries.
      v.el.hidden = small || x < 0 || x > w || y < 50 || y > h;
      const within = Math.max(v.w / 2 + 6, Math.min(w - v.w / 2 - 6, x)); // whole, also at the edge of the stage
      v.el.style.transform = `translate(${within}px, ${y}px) translate(-50%, -50%)`;
      v.el.style.opacity = String(k);
    });
    if (busy) this.host.renderer.requestRender();
  }
  private curvesAt = 0;
  /** How everything lay when the bends were last chosen. */
  private lie = "";
  private lieAt = 0;

  /** Accurate Figma-style cubic Bezier connectors anchored to card edge ports. */
  private drawCardFlows(k: number): void {
    const [w, h] = [this.stage.clientWidth, this.stage.clientHeight];
    const small = w < NARROW;
    const active = this.flowLinks
      .map((fl, i) => ({ fl, i, fromRect: this.cardRects[fl.from], toRect: this.cardRects[fl.to] }))
      .filter((x): x is { fl: FlowLink; i: number; fromRect: CardRect; toRect: CardRect } => Boolean(x.fromRect && x.toRect));

    // Decide ports and spread multiple links sharing the same card edge so none overlap.
    const chosen = active.map((x) => ({ ...x, ...bestPorts(x.fromRect, x.toRect, x.fl.fromPort, x.fl.toPort) }));
    const edgeSlots = new Map<string, number[]>();
    chosen.forEach((c, idx) => {
      const k1 = `${c.fl.from}:${c.fromPort}`;
      const k2 = `${c.fl.to}:${c.toPort}`;
      edgeSlots.set(k1, [...(edgeSlots.get(k1) ?? []), idx * 2]);
      edgeSlots.set(k2, [...(edgeSlots.get(k2) ?? []), idx * 2 + 1]);
    });
    const slotOffset = (key: string, token: number): number => {
      const arr = edgeSlots.get(key);
      if (!arr || arr.length <= 1) return 0;
      const pos = arr.indexOf(token);
      return (pos - (arr.length - 1) / 2) * 18;
    };

    const mids: [number, number][] = [];
    const sizes: { w: number; h: number }[] = [];
    const visibleIndices: number[] = [];

    for (const v of this.links) {
      v.el.hidden = true;
      v.line.style.display = v.hit.style.display = v.head.style.display = "none";
    }

    chosen.forEach((c, idx) => {
      const v = this.links[c.i];
      if (!v) return;
      const a = portPoint(c.fromRect, c.fromPort, slotOffset(`${c.fl.from}:${c.fromPort}`, idx * 2));
      const b = portPoint(c.toRect, c.toPort, slotOffset(`${c.fl.to}:${c.toPort}`, idx * 2 + 1));
      const flow = cubicFlowPath(a, c.fromPort, b, c.toPort);
      v.line.style.display = v.hit.style.display = v.head.style.display = "";
      v.line.setAttribute("d", flow.line);
      v.hit.setAttribute("d", flow.line);
      v.head.setAttribute("d", flow.head);
      v.line.classList.toggle("solid", c.fl.dashed === false);
      mids.push(flow.mid);
      sizes.push({ w: Math.max(40, v.w), h: Math.max(20, v.h) });
      visibleIndices.push(c.i);
    });

    const placed = spreadFlowLabels(mids, sizes, [10, small ? 102 : 66, w - 10, h - 14]);
    visibleIndices.forEach((linkIdx, pos) => {
      const v = this.links[linkIdx];
      const [x, y] = placed[pos];
      v.el.hidden = small || x < 0 || x > w || y < 52 || y > h;
      v.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
      v.el.style.opacity = String(k);
    });
  }

  private drawLinks(shapes: Outline[] | null, names: (Rect | null)[]): void {
    const show = shapes !== null && this.spread > 0.6;
    const k = Math.max(0, Math.min(1, (Math.min(...this.pieces.map((p) => p.now.k)) - 0.8) / 0.2));
    this.lines.style.opacity = this.active < 0 ? String(k) : "";
    if (show && this.cardsMode) {
      this.drawCardFlows(k);
      return;
    }
    if (show && !this.slanted) {
      this.drawCurves(shapes, names, k);
      return;
    }
    for (const v of this.links) v.goal = v.bend = null;
    const routes: Route[] = show ? routeLinks(shapes, this.flowLinks.map((l, i) => ({ from: l.from, to: l.to, w: this.links[i].w, h: this.links[i].h })), this.stage.clientWidth) : [];
    this.links.forEach((v, i) => {
      v.el.hidden = !show || !routes[i]?.seen;
      v.line.style.display = v.hit.style.display = v.head.style.display = show && routes[i] ? "" : "none";
      if (!show || !routes[i]) return;
      const q = routes[i];
      const s = Math.sign(q.x2 - q.x1) || 1;
      const c = Math.min(9, Math.abs(q.x2 - q.x1) / 2);
      const d = `M${q.x1} ${q.y1 + 4}V${q.y - c}q0 ${c} ${s * c} ${c}H${q.x2 - s * c}q${s * c} 0 ${s * c} ${-c}V${q.y2 + 11}`;
      v.line.setAttribute("d", d);
      v.hit.setAttribute("d", d);
      v.head.setAttribute("d", `M${q.x2} ${q.y2 + 3}l-5 9h10z`);
      v.el.style.transform = `translate(${q.tx}px, ${q.y}px) translate(-50%, -50%)`;
      v.el.style.opacity = String(k);
    });
  }

  private clearCallouts(): void {
    clearTimeout(this.aimTimer);
    this.aimed = "";
    for (const c of this.callouts.splice(0)) {
      c.el.remove();
      c.line.remove();
      c.dot.remove();
    }
  }

  /** Points spread over the surface of a part, for its line to end on; the first is nearest the middle. */
  private surfacePoints(els: number[]): Vec3[] {
    const { atlas, geometry: g } = this.host.body()!;
    const e = els.reduce((a, b) => (atlas.elements[b].n > atlas.elements[a].n ? b : a));
    const m = atlas.elements[e];
    const step = Math.max(1, Math.floor(m.n / 600));
    const pts: Vec3[] = [];
    for (let k = m.o; k < m.o + m.n; k += step) pts.push(vertex(g, g.indices[k]));
    const mean = [0, 1, 2].map((a) => pts.reduce((t, p) => t + p[a], 0) / pts.length);
    const far = (p: Vec3): number => Math.hypot(p[0] - mean[0], p[1] - mean[1], p[2] - mean[2]);
    return pts.sort((a, b) => far(a) - far(b));
  }

  /** End each line on a spot of its part that can be seen from here, not on one behind another part. */
  private aim(): void {
    const body = this.host.body();
    if (!body || this.active < 0 || !this.callouts.length) return;
    const r = this.host.renderer;
    const d = this.shiftOf(this.pieces[this.active]);
    const idAt = r.idMap();
    for (const c of this.callouts) {
      const seen: { p: Vec3; s: [number, number] }[] = [];
      for (const p of this.anchors.get(c.ci) ?? []) {
        const s = r.project([p[0] + d[0], p[1] + d[1], p[2] + d[2]]);
        if (!s) continue;
        // A few pixels all round, so the end is not on the very rim of the part.
        const own = [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]].every(([x, y]) => {
          const e = idAt(s[0] + x, s[1] + y);
          return e >= 0 && body.atlas.conceptOf(e) === c.ci;
        });
        if (own) seen.push({ p, s });
      }
      if (!seen.length) continue;
      const mx = seen.reduce((t, q) => t + q.s[0], 0) / seen.length;
      const my = seen.reduce((t, q) => t + q.s[1], 0) / seen.length;
      const far = (q: { s: [number, number] }): number => Math.hypot(q.s[0] - mx, q.s[1] - my);
      c.p = seen.reduce((a, b) => (far(b) < far(a) ? b : a)).p;
    }
    r.requestRender();
  }

  /** Aim the lines once the view has come to rest. */
  private aimSoon(): void {
    const { yaw, pitch, dist, target } = this.host.renderer.camera;
    const view = [this.active, yaw, pitch, dist, ...target, this.stage.clientWidth, this.stage.clientHeight].join();
    if (view === this.aimed) return;
    this.aimed = view;
    clearTimeout(this.aimTimer);
    this.aimTimer = window.setTimeout(() => this.aim(), 140);
  }

  private buildCallouts(): void {
    this.clearCallouts();
    if (this.active < 0 || !this.plan) return;
    const { atlas } = this.host.body()!;
    const parts = new Map<number, number[]>();
    for (const e of this.pieces[this.active].layer.els) {
      const c = atlas.conceptOf(e);
      parts.set(c, [...(parts.get(c) ?? []), e]);
    }
    const size = (els: number[]): number => {
      const b = atlas.bbox(els)!;
      return Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]);
    };
    const small = this.stage.clientWidth < 620;
    const room = Math.max(3, Math.floor((this.stage.clientHeight - 190) / (small ? 46 : 40)));
    const max = Math.min(small ? 8 : 16, room * 2);
    const chosen = [...parts].sort((a, b) => size(b[1]) - size(a[1])).slice(0, max);
    for (const [ci, els] of chosen) {
      let p = this.anchors.get(ci);
      if (!p) this.anchors.set(ci, (p = this.surfacePoints(els)));
      const b = el("button", "split-callout");
      b.type = "button";
      b.addEventListener("click", () => this.host.select(ci));
      for (const [ev, on] of [["pointerenter", true], ["focus", true], ["pointerleave", false], ["blur", false]] as const) b.addEventListener(ev, () => this.point(-1, -1, on ? ci : -1, !on));
      const line = document.createElementNS(SVG, "path");
      const dot = document.createElementNS(SVG, "circle");
      dot.setAttribute("r", "3");
      this.lines.append(line, dot);
      this.overlay.append(b);
      this.callouts.push({ ci, p: p[0], el: b, line, dot, side: "left", w: 100, h: 20 });
    }
    this.callouts.forEach((c) => (c.el.textContent = this.host.nameOf(c.ci)));
    this.measureCallouts();
  }

  /** After each picture: put the names and iOS glass cards where their layers are. */
  draw(): void {
    if (!this.plan || this.closing) return;
    const r = this.host.renderer;
    const axes = this.axes();
    const pitch = Math.abs(Math.sin(r.camera.pitch));
    const settled = this.spread > 0.6;
    const useCards = this.cardsMode && settled;
    const shapes = this.stacked || this.cardsMode || (this.active < 0 && this.links.length) ? this.outlines() : null;
    const boxes: (Rect | null)[] = this.pieces.map(() => null);
    const names = shapes && this.stacked && settled ? placeNames(shapes, this.tagSizes, this.stage.clientWidth, 70) : null;
    this.stage.classList.toggle("card-grid", useCards);

    this.tags.forEach((t, i) => {
      const p = this.pieces[i];
      if (p.drop !== p.dropTo) {
        p.drop = Math.abs(p.drop - p.dropTo) < 2e-4 || reduceMotion() ? p.dropTo : p.drop + (p.dropTo - p.drop) * 0.16;
        r.requestRender();
      }
      const drop = p.drop * Math.cos(r.camera.pitch) + Math.max(p.half[0], p.half[2]) * pitch;
      const at3 = [0, 1, 2].map((a) => this.anchor[a] + (axes.right[a] * p.now.x + axes.up[a] * p.now.y) * this.spread - axes.up[a] * drop);
      const s = this.active < 0 && settled ? r.project(at3) : null;
      // A layer moved off the stage takes its name along.
      const o = shapes?.[i];
      const gone = o !== undefined && (o.r < 4 || o.l > this.stage.clientWidth - 4 || o.b < 60 || o.t > this.stage.clientHeight - 4);
      const opacity = Math.max(0, Math.min(1, (p.now.k - 0.85) / 0.15));

      const card = this.cards[i];
      if (card) {
        if (useCards && o && !gone) {
          const padX = 16;
          const padTop = 14;
          const footH = 44;
          const minW = Math.max(156, (this.tagSizes[i]?.w ?? 120) + 34);
          const rawW = Math.max(o.r - o.l + padX * 2, minW);
          const rawH = Math.max(o.b - o.t + padTop + footH + 10, 130);
          const cx = (o.l + o.r) / 2;
          const l = cx - rawW / 2;
          const tPos = o.t - padTop;
          const rPos = l + rawW;
          const bPos = tPos + rawH;
          this.cardRects[i] = cardRect(l, tPos, rPos, bPos);
          card.root.hidden = false;
          card.root.style.transform = `translate(${l.toFixed(1)}px, ${tPos.toFixed(1)}px)`;
          card.root.style.width = `${rawW.toFixed(1)}px`;
          card.root.style.height = `${rawH.toFixed(1)}px`;
          card.root.style.opacity = String(opacity);
          boxes[i] = [l, tPos, rPos, bPos];
        } else {
          this.cardRects[i] = null;
          card.root.hidden = true;
        }
      }

      t.hidden = !s || gone || useCards;
      const lead = this.leads[i];
      lead.style.display = !useCards && s && names && !gone && shapes![i].high(names[i].px) > names[i].y ? "" : "none";
      if (!useCards && s && shapes && names) {
        const { x, y, px } = names[i];
        const top = shapes[i].high(px);
        t.style.transform = `translate(${x}px, ${y}px) translateY(-100%)`;
        if (!gone) boxes[i] = [x, y - this.tagSizes[i].h, x + this.tagSizes[i].w, y];
        lead.setAttribute("d", `M${px} ${y}V${top + 3}m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0`);
      } else if (!useCards && s) {
        t.style.transform = `translate(${s[0]}px, ${s[1] + 6}px) translateX(-50%)`;
        const { w, h } = this.tagSizes[i];
        if (!gone) boxes[i] = [s[0] - w / 2, s[1] + 6, s[0] + w / 2, s[1] + 6 + h];
      }
      t.style.opacity = lead.style.opacity = String(opacity);
    });
    this.drawLinks(shapes, boxes);
    this.drawCallouts();
  }

  private measureCallouts(): void {
    for (const c of this.callouts) {
      c.el.hidden = false;
      c.w = c.el.offsetWidth;
      c.h = c.el.offsetHeight;
    }
  }

  private drawCallouts(): void {
    if (!this.callouts.length) return;
    this.aimSoon();
    const r = this.host.renderer;
    const w = this.stage.clientWidth;
    const h = this.stage.clientHeight;
    const p = this.pieces[this.active];
    const d = this.shiftOf(p);
    const at2 = this.callouts.map((c) => r.project([c.p[0] + d[0], c.p[1] + d[1], c.p[2] + d[2]]) ?? [w / 2, h / 2]);
    // Half of the names go to each side, by where their part is, so the lines do not cross the picture.
    // A part that a zoom has taken off the stage takes its name along.
    const seen = at2.map(([x, y]) => x > 4 && x < w - 4 && y > 60 && y < h - 8);
    this.callouts.forEach((c, i) => {
      c.el.hidden = !seen[i];
      c.line.style.display = c.dot.style.display = seen[i] ? "" : "none";
    });
    const order = this.callouts.map((_, i) => i).filter((i) => seen[i]).sort((a, b) => at2[a][0] - at2[b][0]);
    order.forEach((i, k) => (this.callouts[i].side = k < order.length / 2 ? "left" : "right"));
    const box = this.screenBox(p) ?? [0, 0, w, h];
    const pad = w < 620 ? 8 : 22;
    const widest = (side: "left" | "right"): number => Math.max(0, ...order.map((i) => this.callouts[i]).map((c) => (c.side === side ? c.w : 0)));
    const edge = {
      left: Math.max(widest("left") + 8, box[0] - pad),
      right: Math.min(w - widest("right") - 8, box[2] + pad),
    };
    for (const side of ["left", "right"] as const) {
      const own = this.callouts.map((_, i) => i).filter((i) => seen[i] && this.callouts[i].side === side);
      const ys = spreadLabels(own.map((i) => at2[i][1]), own.map((i) => this.callouts[i].h), 76, h - 78, 6);
      own.forEach((i, k) => {
        const c = this.callouts[i];
        const x = edge[side];
        c.el.style.transform = side === "left" ? `translate(${x}px, ${ys[k]}px) translate(-100%, -50%)` : `translate(${x}px, ${ys[k]}px) translate(0, -50%)`;
        c.el.classList.toggle("left", side === "left");
        c.el.classList.toggle("on", c.ci === this.part || c.ci === this.host.selection());
        const bend = side === "left" ? x + 14 : x - 14;
        const [px, py] = at2[i];
        // The picture reaches behind the names when it is large: a part there is joined to the near edge of its name.
        const behind = side === "left" ? px < bend : px > bend;
        const from = side === "left" ? x - c.w : x;
        const near = Math.max(from + 8, Math.min(from + c.w - 8, px));
        c.line.setAttribute("d", behind ? `M${near} ${ys[k] + (Math.sign(py - ys[k]) * c.h) / 2}L${px} ${py}` : `M${x} ${ys[k]}H${bend}L${px} ${py}`);
        c.dot.setAttribute("cx", String(at2[i][0]));
        c.dot.setAttribute("cy", String(at2[i][1]));
      });
    }
  }

  /** The names as drawn now, in CSS pixels, for a saved picture. */
  marks(): SplitMark[] {
    if (!this.open) return [];
    const base = this.stage.getBoundingClientRect();
    if (this.active < 0) {
      const arrows = this.links.flatMap((v, i): SplitMark[] => {
        if (v.el.hidden || !this.flowLinks[i]) return [];
        const b = v.el.getBoundingClientRect();
        const path = { line: v.line.getAttribute("d")!, head: v.head.getAttribute("d")!, color: LINK_COLOR[this.flowLinks[i].kind] };
        return [{ text: v.el.textContent ?? "", x: b.left - base.left + b.width / 2, y: b.top - base.top + b.height / 2, align: "center", path }];
      });
      const names = this.tags.flatMap((t, i) => {
        if (t.hidden) return [];
        const b = t.getBoundingClientRect();
        return [{ text: `${i + 1}. ${this.nameOfLayer(this.pieces[i].layer)}`, x: b.left - base.left + b.width / 2, y: b.top - base.top + b.height / 2, align: "center" as const }];
      });
      return [...arrows, ...names];
    }
    return this.callouts.filter((c) => !c.el.hidden).map((c) => {
      const b = c.el.getBoundingClientRect();
      const y = b.top - base.top + b.height / 2;
      const x = c.side === "left" ? b.right - base.left : b.left - base.left;
      return { text: this.host.nameOf(c.ci), x, y, align: c.side === "left" ? ("right" as const) : ("left" as const), line: [x, y, Number(c.dot.getAttribute("cx")), Number(c.dot.getAttribute("cy"))] };
    });
  }

  // ---- texts ----

  /** Rewrite every name (a new language, or another layer). */
  refresh(): void {
    if (!this.plan) return;
    const n = this.plan.layers.length;
    this.tags.forEach((t, i) => {
      const name = this.nameOfLayer(this.pieces[i].layer);
      t.lastElementChild!.textContent = name;
      t.title = this.tr("split.openLayer", { name });
      const was = t.hidden;
      t.hidden = false;
      this.tagSizes[i] = { w: t.offsetWidth, h: t.offsetHeight };
      t.hidden = was;
      const c = this.cards[i];
      if (c) {
        c.name.textContent = name;
        const elsLen = this.pieces[i].layer.els.length;
        c.count.textContent = elsLen > 1 ? this.tr("insp.parts", { n: elsLen }) : "";
        c.inspect.title = this.tr("split.popupOpen", { name });
        c.inspect.setAttribute("aria-label", this.tr("split.popupOpen", { name }));
        for (const s of PORT_SIDES) {
          c.ports[s].title = this.tr("split.flowConnectHint");
          c.ports[s].setAttribute("aria-label", this.tr("split.flowConnectHint"));
        }
      }
    });
    this.nameLinks();
    for (const c of this.callouts) c.el.textContent = this.host.nameOf(c.ci);
    this.measureCallouts();
    const l = this.active >= 0 ? this.plan.layers[this.active] : null;
    this.title.textContent = l ? `${this.active + 1}/${n} · ${this.nameOfLayer(l)}` : this.host.nameOf(this.plan.ci);
    this.sub.hidden = l !== null;
    this.sub.textContent = l ? "" : `${this.tr("split.count", { n })} · ${this.orderText(this.plan)}`;
    const label = (b: HTMLButtonElement, key: AtlasKey): void => {
      const text = this.tr(key);
      b.title = text;
      b.setAttribute("aria-label", text);
      const span = b.querySelector("span");
      if (span) span.textContent = text;
    };
    label(this.btn.prev, "split.prev");
    label(this.btn.next, "split.next");
    label(this.btn.all, "split.all");
    const stacked = this.host.arrangement() === "stack";
    this.btn.layout.innerHTML = icon(stacked ? ICONS.grid : ICONS.stack);
    label(this.btn.layout, stacked ? "split.toGrid" : "split.toStack");
    label(this.btn.reset, "split.putBack");
    this.btn.reset.hidden = Boolean(l) || !this.moved;
    label(this.btn.join, "split.join");
    this.btn.all.hidden = !l;

    this.slider.hidden = Boolean(l);
    this.slider.title = this.tr("split.spread");
    this.slider.setAttribute("aria-label", this.tr("split.spread"));
    this.bar.setAttribute("aria-label", this.tr("split.title"));
    this.host.renderer.requestRender();
  }

  /** The card in the information panel: the layers in order, with what each one is. */
  /** The layers of a structure, in the panel; or in another place, where a press on one goes to `onLayer`. */
  renderPanel(plan: Plan | null, subject: number, card = this.panel, onLayer?: (layer: PlanLayer, row: HTMLElement) => void): void {
    card.textContent = "";
    const body = this.host.body();
    const wall = body && !plan && subject >= 0 ? wallFor(body.atlas, subject) : null;
    card.hidden = !plan && !wall;
    if (!body || card.hidden) return;
    // The list of layers folds away under its heading; the panel is rebuilt often, so the host keeps the state.
    const fold = (summary: string): HTMLElement => {
      const acc = el("div", "split-acc");
      const toggle = el("button", "split-toggle");
      toggle.type = "button";
      const text = el("span", "txt", this.tr("split.title"));
      text.append(el("small", "", summary));
      toggle.append(text);
      toggle.insertAdjacentHTML("beforeend", icon('<path d="M6 9l6 6 6-6"/>'));
      const h = el("h3");
      h.append(toggle);
      const content = el("div", "split-body");
      content.id = onLayer ? "popupLayers" : "splitLayers";
      toggle.setAttribute("aria-controls", content.id);
      const clip = el("div", "split-clip");
      content.append(clip);
      const set = (open: boolean): void => {
        acc.classList.toggle("open", open);
        toggle.setAttribute("aria-expanded", String(open));
      };
      set(onLayer ? true : this.host.listOpen());
      toggle.addEventListener("click", () => {
        const open = !acc.classList.contains("open");
        if (!onLayer) this.host.setListOpen(open);
        set(open);
      });
      acc.append(h, content);
      card.append(acc);
      return clip;
    };
    const sources = (keys: readonly SplitSource[], into: HTMLElement = card): void => {
      if (!keys.length) return;
      const p = el("p", "note split-src", `${this.tr("split.sources")} `);
      keys.forEach((k, i) => {
        if (i) p.append(" · ");
        const a = el("a", "", SPLIT_SOURCES[k].title);
        a.href = SPLIT_SOURCES[k].url;
        a.target = "_blank";
        a.rel = "noopener";
        p.append(a);
      });
      into.append(p);
    };
    if (wall) {
      const clip = fold(this.tr("split.count", { n: wall.layers.length }));
      clip.append(el("p", "split-lead", this.tr("split.wall")));
      const ol = el("ol", "split-wall");
      for (const l of wall.layers) ol.append(el("li", "", l[this.host.locale()]));
      clip.append(ol);
      if (wall.elsewhere && !onLayer) {
        const { source, ids } = wall.elsewhere;
        const side = body.atlas.concepts[subject].name.toLowerCase();
        const id = side.includes("left") ? ids.left : side.includes("right") ? ids.right : ids.both;
        const b = el("button", "split-else", this.tr("split.elsewhere"));
        b.type = "button";
        b.addEventListener("click", () => this.host.elsewhere(source, id));
        clip.append(b);
      }
      sources(wall.sources, clip);
      return;
    }
    const on = !onLayer && this.open && this.plan?.ci === plan!.ci;
    const clip = fold(`${this.host.nameOf(plan!.ci)}: ${this.tr("split.count", { n: plan!.layers.length })}, ${this.orderText(plan!).toLowerCase()}.`);
    const ol = el("ol", "split-list");
    plan!.layers.forEach((l, i) => {
      const li = el("li");
      const b = el("button");
      b.type = "button";
      b.dataset.layer = String(i);
      const num = el("i", "", String(i + 1));
      num.style.setProperty("--c", css(l.color));
      const txt = el("span", "txt");
      const parts = l.els.length > 1 ? this.tr("insp.parts", { n: l.els.length }) : "";
      const name = el("b", "", this.nameOfLayer(l));
      if (parts) name.append(el("small", "", ` ${parts}`));
      txt.append(name);
      if (l.note) txt.append(el("span", "d", l.note[this.host.locale()]));
      b.append(num, txt);
      if (on && this.active === i) {
        b.classList.add("on");
        b.setAttribute("aria-current", "true");
      }
      if (onLayer) b.addEventListener("click", () => onLayer(l, b));
      else {
        b.addEventListener("click", () => {
          if (!(this.open && this.plan?.ci === plan!.ci)) this.host.toggle();
          this.show(this.active === i ? -1 : i);
        });
        b.addEventListener("pointerenter", () => this.open && this.setHover(i));
        b.addEventListener("pointerleave", () => this.open && this.setHover(-1));
      }
      li.append(b);
      ol.append(li);
    });
    clip.append(ol);
    const activeLinks = on ? this.flowLinks : plan!.links;
    if (activeLinks.length || (on && this.flowsCustomized)) {
      const headRow = el("div", "split-links-head");
      headRow.append(el("h4", "split-links-title", this.tr("split.links")));
      if (on && this.flowsCustomized) {
        const rb = el("button", "split-links-reset", this.tr("split.flowReset"));
        rb.type = "button";
        rb.addEventListener("click", () => this.resetFlows());
        headRow.append(rb);
      }
      card.append(headRow);
      const ul = el("ul", "split-links");
      for (const l of activeLinks) {
        const li = el("li");
        li.style.setProperty("--k", LINK_COLOR[l.kind]);
        const ends = el("b", "", `${this.nameOfLayer(plan!.layers[l.from])} → ${this.nameOfLayer(plan!.layers[l.to])}`);
        li.append(ends, el("span", "d", l.text[this.host.locale()]));
        ul.append(li);
      }
      card.append(ul);
    }
    sources(plan!.sources);
  }
}
