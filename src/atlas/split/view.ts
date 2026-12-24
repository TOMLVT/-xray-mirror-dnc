// A structure taken apart into its layers. Level one shows every layer side by side, numbered in
// anatomical order; level two shows one layer with its parts named. Layers move in the plane of the
// screen, so turning the view spins each one in place and they never slide over each other.
import type { Locale } from "../../core/types";
import { at, categoryLabel, type AtlasKey } from "../i18n";
import { elementColor, type Atlas, type Rgb } from "../model";
import type { AtlasGeometry, AtlasRenderer } from "../renderer";
import { layoutLayers, spreadLabels, type Area } from "./layout";
import { wallFor, type Plan, type PlanLayer } from "./plan";
import { SPLIT_SOURCES, type SplitSource } from "./sources";

type Vec3 = [number, number, number];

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
  changed(): void;
}

/** Text drawn over the picture, for saving it as an image. */
export interface SplitMark {
  text: string;
  x: number;
  y: number;
  align: "left" | "right" | "center";
  line?: [number, number, number, number];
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
  /** Half-height of the tallest layer in the row, so the names in a row line up. */
  drop: number;
}

interface Callout {
  ci: number;
  p: Vec3;
  el: HTMLButtonElement;
  line: SVGPathElement;
  dot: SVGCircleElement;
  side: "left" | "right";
  h: number;
}

/** A long lens, so the layers at the sides are seen from the same direction as the one in the middle. */
const LENS = (12 * Math.PI) / 180;
const DURATION = 620;
const STAGGER = 45;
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
const icon = (path: string): string => `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const ICONS = {
  split: '<path d="M12 3l8 4-8 4-8-4 8-4z"/><path d="M4 12l8 4 8-4M4 17l8 4 8-4"/>',
  join: '<path d="M12 3v6M9 6.5L12 9l3-2.5M12 21v-6M9 17.5l3-2.5 3 2.5M5 12h14"/>',
  prev: '<path d="M15 6l-6 6 6 6"/>',
  next: '<path d="M9 6l6 6-6 6"/>',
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

  private readonly bar = el("div", "split-bar");
  private readonly overlay = el("div", "split-overlay");
  private readonly lines = document.createElementNS(SVG, "svg");
  private readonly tags: HTMLButtonElement[] = [];
  private readonly title = el("b");
  private readonly sub = el("small");
  private readonly slider = el("input");
  private readonly btn: Record<"prev" | "next" | "all" | "join", HTMLButtonElement>;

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
      all: button("wide", ICONS.grid, () => this.show(-1)),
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
    this.bar.append(this.btn.prev, text, this.btn.next, this.slider, this.btn.all, this.btn.join);
    this.bar.setAttribute("role", "group");
    this.lines.setAttribute("class", "split-lines");
    this.lines.setAttribute("aria-hidden", "true");
    this.overlay.append(this.lines);
    this.bar.hidden = this.overlay.hidden = true;
    stage.append(this.overlay, this.bar);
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
    this.hover = -1;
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
      };
    });
    this.host.renderer.offsets = new Float32Array(body.atlas.elements.length * 3);
    this.bar.hidden = this.overlay.hidden = false;
    this.stage.classList.add("splitting");
    this.buildTags();
    this.host.renderer.setLens(LENS);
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
    this.closing = done ?? ((): void => undefined);
    this.overlay.hidden = this.bar.hidden = true;
    this.active = -1;
    this.hover = -1;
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
    this.closing = null;
    this.plan = null;
    this.pieces = [];
    this.clearCallouts();
    for (const t of this.tags.splice(0)) t.remove();
    this.host.renderer.offsets = null;
    this.host.renderer.setLens();
    this.stage.classList.remove("splitting");
    const body = this.host.body();
    if (body) for (let i = 0; i < body.atlas.elements.length; i++) this.host.renderer.setColor(i, elementColor(body.atlas, i));
    this.host.renderer.requestRender();
    this.host.changed();
    done?.();
  }

  /** Look at one layer on its own, or at all of them (-1). */
  show(i: number): void {
    if (!this.plan || this.closing || i === this.active) return;
    this.active = i;
    this.setHover(-1);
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

  /** The layer whose place on screen is under a point of the stage, or -1. Thin vessels are hard to hit exactly. */
  layerNear(x: number, y: number): number {
    if (!this.open || this.active >= 0) return -1;
    return this.pieces.findIndex((p) => {
      const b = this.screenBox(p);
      return b !== null && x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
    });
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

  setHover(i: number): void {
    if (i === this.hover || !this.plan) return;
    this.hover = i;
    this.paint();
    this.tags.forEach((t, k) => t.classList.toggle("on", k === i));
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
      gap: small ? 8 : 18,
    };
  }

  private arrange(): void {
    const r = this.host.renderer;
    const shown = this.active < 0 ? this.pieces : [this.pieces[this.active]];
    const area = this.area(this.active >= 0);
    // The width a layer sweeps as it turns lies between its width and its depth; allow for the wider.
    const boxes = shown.map((p) => ({ w: 2 * Math.max(p.half[0], p.half[2], 0.0005) * 1.06, h: 2 * Math.max(p.half[1], 0.0005) * 1.04, min: this.active < 0 ? this.tagWidth(p) : 0 }));
    const { scale, cells } = layoutLayers(boxes, area);
    const tan = Math.tan(r.camera.fov / 2);
    const depth = Math.max(...shown.map((p) => Math.max(p.half[0], p.half[2])));
    // The near half of a deep layer looks bigger than the plane it is measured in: step back for it.
    const dist = (scale * area.h) / (2 * tan) + depth * 0.7;
    const perPx = (2 * dist * tan) / area.h;
    for (const p of this.pieces) {
      p.from = { ...p.now };
      p.to = { x: 0, y: 0, k: 1 };
    }
    shown.forEach((p, i) => (p.to = { x: cells[i].x * perPx, y: cells[i].y * perPx, k: 1 }));
    shown.forEach((p, i) => (p.drop = Math.max(...shown.filter((_, j) => cells[j].row === cells[i].row).map((q) => q.half[1]))));
    const ys = shown.map((p) => [p.to.y - p.half[1], p.to.y + p.half[1]]);
    this.range = [this.anchor[1] + Math.min(0, ...ys.map((y) => y[0])), this.anchor[1] + Math.max(0, ...ys.map((y) => y[1]))];
    r.animateTo({ ...r.goal, dist, target: [...this.anchor] }, DURATION);
    this.buildCallouts();
    this.paint();
    this.animate();
  }

  private tagWidth(p: Piece): number {
    const t = this.tags[this.pieces.indexOf(p)];
    const was = t.hidden;
    t.hidden = false;
    const w = t.offsetWidth;
    t.hidden = was;
    return w;
  }

  /** Fit the layers in the view again (after a resize, or on request). */
  reframe(): void {
    if (this.open) this.arrange();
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
    for (const p of this.pieces) {
      const d = this.shiftOf(p, axes);
      for (const e of p.layer.els) off.set(d, e * 3);
    }
  }

  /** How far a mesh has been moved. */
  offsetOf(e: number): Vec3 {
    const off = this.host.renderer.offsets;
    return off ? [off[e * 3], off[e * 3 + 1], off[e * 3 + 2]] : [0, 0, 0];
  }

  // ---- colours ----

  private paint(): void {
    const body = this.host.body();
    if (!body || !this.plan) return;
    const r = this.host.renderer;
    const bg: Rgb = r.style === "film" ? [0, 0, 0] : r.background;
    this.pieces.forEach((p, i) => {
      const dim = this.hover >= 0 && this.active < 0 && i !== this.hover;
      for (const e of p.layer.els) {
        const c = this.plan!.colors.get(e) ?? elementColor(body.atlas, e);
        r.setColor(e, dim ? (c.map((v, a) => v * 0.35 + bg[a] * 0.65) as Rgb) : c);
      }
    });
    r.requestRender();
  }

  /** The theme or the film look changed. */
  repaint(): void {
    if (this.plan) this.paint();
  }

  // ---- names on the picture ----

  private buildTags(): void {
    for (const t of this.tags.splice(0)) t.remove();
    this.pieces.forEach((_, i) => {
      const b = el("button", "split-tag");
      b.type = "button";
      b.append(el("i", "", String(i + 1)), el("span"));
      b.addEventListener("click", () => this.show(i));
      b.addEventListener("pointerenter", () => this.setHover(i));
      b.addEventListener("pointerleave", () => this.setHover(-1));
      b.addEventListener("focus", () => this.setHover(i));
      b.addEventListener("blur", () => this.setHover(-1));
      this.overlay.append(b);
      this.tags.push(b);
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
    for (let k = m.o; k < m.o + m.n; k += step) {
      const v = g.indices[k] * g.positionSize;
      const q = [g.positions[v], g.positions[v + 1], g.positions[v + 2]];
      pts.push((g.quant ? q.map((x, a) => g.quant!.min[a] + (x / 65535) * g.quant!.extent[a]) : q) as Vec3);
    }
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
      const line = document.createElementNS(SVG, "path");
      const dot = document.createElementNS(SVG, "circle");
      dot.setAttribute("r", "3");
      this.lines.append(line, dot);
      this.overlay.append(b);
      this.callouts.push({ ci, p: p[0], el: b, line, dot, side: "left", h: 20 });
    }
    this.callouts.forEach((c) => (c.el.textContent = this.host.nameOf(c.ci)));
    this.callouts.forEach((c) => (c.h = c.el.offsetHeight));
    this.hiddenParts = parts.size - chosen.length;
  }
  private hiddenParts = 0;

  /** After each picture: put the names where their layers are. */
  draw(): void {
    if (!this.plan || this.closing) return;
    const r = this.host.renderer;
    const axes = this.axes();
    const pitch = Math.abs(Math.sin(r.camera.pitch));
    const settled = this.spread > 0.6;
    this.tags.forEach((t, i) => {
      const p = this.pieces[i];
      const drop = p.drop * Math.cos(r.camera.pitch) + Math.max(p.half[0], p.half[2]) * pitch;
      const at3 = [0, 1, 2].map((a) => this.anchor[a] + (axes.right[a] * p.now.x + axes.up[a] * p.now.y) * this.spread - axes.up[a] * drop);
      const s = this.active < 0 && settled ? r.project(at3) : null;
      t.hidden = !s;
      if (s) t.style.transform = `translate(${s[0]}px, ${s[1] + 6}px) translateX(-50%)`;
      t.style.opacity = String(Math.max(0, Math.min(1, (p.now.k - 0.7) / 0.3)));
    });
    this.drawCallouts();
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
    const order = this.callouts.map((_, i) => i).sort((a, b) => at2[a][0] - at2[b][0]);
    order.forEach((i, k) => (this.callouts[i].side = k < order.length / 2 ? "left" : "right"));
    const box = this.screenBox(p) ?? [0, 0, w, h];
    const pad = w < 620 ? 8 : 22;
    const max = w < 620 ? 104 : 200;
    const edge = {
      left: Math.max(max + 8, box[0] - pad),
      right: Math.min(w - max - 8, box[2] + pad),
    };
    for (const side of ["left", "right"] as const) {
      const own = this.callouts.map((_, i) => i).filter((i) => this.callouts[i].side === side);
      const ys = spreadLabels(own.map((i) => at2[i][1]), own.map((i) => this.callouts[i].h), 76, h - 78, 6);
      own.forEach((i, k) => {
        const c = this.callouts[i];
        const x = edge[side];
        c.el.style.transform = side === "left" ? `translate(${x}px, ${ys[k]}px) translate(-100%, -50%)` : `translate(${x}px, ${ys[k]}px) translate(0, -50%)`;
        c.el.classList.toggle("left", side === "left");
        c.el.classList.toggle("on", c.ci === this.host.selection());
        const bend = side === "left" ? x + 14 : x - 14;
        c.line.setAttribute("d", `M${x} ${ys[k]}H${bend}L${at2[i][0]} ${at2[i][1]}`);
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
      return this.tags.flatMap((t, i) => {
        if (t.hidden) return [];
        const b = t.getBoundingClientRect();
        return [{ text: `${i + 1}. ${this.nameOfLayer(this.pieces[i].layer)}`, x: b.left - base.left + b.width / 2, y: b.top - base.top + b.height / 2, align: "center" as const }];
      });
    }
    return this.callouts.map((c) => {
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
    });
    for (const c of this.callouts) c.el.textContent = this.host.nameOf(c.ci);
    this.callouts.forEach((c) => (c.h = c.el.offsetHeight));
    const l = this.active >= 0 ? this.plan.layers[this.active] : null;
    this.title.textContent = l ? `${this.active + 1}/${n} · ${this.nameOfLayer(l)}` : this.host.nameOf(this.plan.ci);
    this.sub.textContent = l
      ? this.hiddenParts > 0
        ? this.tr("split.moreParts", { n: this.hiddenParts })
        : this.tr("split.partsHint")
      : `${this.tr("split.count", { n })} · ${this.orderText(this.plan)}`;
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
    label(this.btn.join, "split.join");
    this.btn.all.hidden = !l;
    this.slider.hidden = Boolean(l);
    this.slider.title = this.tr("split.spread");
    this.slider.setAttribute("aria-label", this.tr("split.spread"));
    this.bar.setAttribute("aria-label", this.tr("split.title"));
    this.host.renderer.requestRender();
  }

  /** The card in the information panel: the layers in order, with what each one is. */
  renderPanel(plan: Plan | null, subject: number): void {
    const card = this.panel;
    card.textContent = "";
    const body = this.host.body();
    const wall = body && !plan && subject >= 0 ? wallFor(body.atlas, subject) : null;
    card.hidden = !plan && !wall;
    if (!body || card.hidden) return;
    const head = el("div", "split-head");
    head.append(el("h3", "", this.tr("split.title")));
    card.append(head);
    const sources = (keys: readonly SplitSource[]): void => {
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
      card.append(p);
    };
    if (wall) {
      card.append(el("p", "split-lead", this.tr("split.wall")));
      const ol = el("ol", "split-wall");
      for (const l of wall.layers) ol.append(el("li", "", l[this.host.locale()]));
      card.append(ol);
      if (wall.elsewhere) {
        const { source, ids } = wall.elsewhere;
        const side = body.atlas.concepts[subject].name.toLowerCase();
        const id = side.includes("left") ? ids.left : side.includes("right") ? ids.right : ids.both;
        const b = el("button", "split-else", this.tr("split.elsewhere"));
        b.type = "button";
        b.addEventListener("click", () => this.host.elsewhere(source, id));
        card.append(b);
      }
      sources(wall.sources);
      return;
    }
    const on = this.open && this.plan?.ci === plan!.ci;
    const main = el("button", `primary small${on ? " on" : ""}`);
    main.type = "button";
    main.innerHTML = icon(on ? ICONS.join : ICONS.split);
    main.append(el("span", "", this.tr(on ? "split.join" : "split.open")));
    main.title = this.tr(on ? "split.joinTitle" : "split.openTitle");
    main.addEventListener("click", () => this.host.toggle());
    head.append(main);
    card.append(el("p", "split-lead", `${this.host.nameOf(plan!.ci)}: ${this.tr("split.count", { n: plan!.layers.length })}, ${this.orderText(plan!).toLowerCase()}.`));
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
      b.addEventListener("click", () => {
        if (!(this.open && this.plan?.ci === plan!.ci)) this.host.toggle();
        this.show(this.active === i ? -1 : i);
      });
      b.addEventListener("pointerenter", () => this.open && this.setHover(i));
      b.addEventListener("pointerleave", () => this.open && this.setHover(-1));
      li.append(b);
      ol.append(li);
    });
    card.append(ol);
    sources(plan!.sources);
  }
}
