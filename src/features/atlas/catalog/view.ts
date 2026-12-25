// The BodyParts3D catalogue page: filters in the sidebar, the models as a grid or table over the 3D view, and the
// details of one model in the right panel. A model of version 4.3 can be shown on the 3D body itself.
import type { Locale } from "@/types/common.types";
import { at, type AtlasKey } from "../i18n";
import type { ViewerImage } from "../imageViewer/imageViewer";
import {
  NO_FILTER, SEGMENT_ROWS, SITE, SORT_KEYS, VOLUMES, VOLUME_COLUMNS,
  loadCatalog, loadIndex, pictureUrl, sortConcepts, spinUrl, stlUrl, toCsv,
  type Catalog, type CatalogIndex, type CatalogTree, type CatalogVersion, type Concept, type Direction, type Filter, type SegmentRow, type SortKey,
} from "./data";

export interface CatalogHost {
  locale: () => Locale;
  /** Show these meshes in the 3D view, alone or lit up within the body; null to stop. */
  show: (model: { elements: string[]; inBody: boolean } | null) => void;
  /** Whether Explore has this FMA concept, and go to it. */
  inAtlas: (fma: string) => boolean;
  explore: (fma: string) => void;
  /** What the button for that says. */
  exploreKey: () => "bp.explore" | "board.put";
  zoom: (img: ViewerImage) => void;
  /** The address or the layout of the page changed. */
  changed: () => void;
  narrow: () => boolean;
  drawer: (side: "left" | "right" | null) => void;
  store: { get: (k: string) => string | null; set: (k: string, v: string) => void };
}

const KEY = "xr_atlas_catalog";
/** The meshes bundled with the app. */
const IN_3D = "4.3";
const FIRST = "4.3";
const PAGE = 60;
const PARTS = 24;
const SIDES: readonly Direction[] = ["front", "back", "left", "right"];

interface Saved {
  version: string;
  tree: CatalogTree;
  filter: Filter;
  sort: SortKey;
  up: boolean;
  list: boolean;
  side: Direction;
  picked: string | null;
  /** Collected concepts per version, as "isa:7088". */
  trays: Record<string, string[]>;
}

type Attrs = Record<string, string | boolean | ((e: Event) => void) | undefined>;
type Kid = Node | string | null | false | undefined;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (typeof v === "function") n.addEventListener(k.slice(2), v);
    else if (v === true) n.setAttribute(k, "");
    else if (typeof v === "string") n.setAttribute(k, v);
  }
  for (const c of kids) if (c) n.append(c);
  return n;
}
function icon(paths: string): SVGSVGElement {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("aria-hidden", "true");
  s.innerHTML = paths; // only the constants below
  return s;
}
const I = {
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
  filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  add: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  cube: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>',
  back: '<path d="M15 5.5L8.5 12l6.5 6.5"/>',
  go: '<path d="M7 17L17 7M9 7h8v8"/>',
  body: '<circle cx="12" cy="4.6" r="2.4"/><path d="M8 9h8l-1 6h-1.5L13 21h-2l-.5-6H9z"/>',
  none: '<path d="M4 5h16v14H4zM4 5l16 14"/>',
  spin: '<path d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3"/><path d="M18 3v4h-4M6 21v-4h4"/>',
  save: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
};

export class CatalogView {
  isOpen = false;
  private index: CatalogIndex | null = null;
  private cat: Catalog | null = null;
  private s: Saved;
  private picked: Concept | null = null;
  private shown: Concept[] = [];
  private error = "";
  private turn = 0; // the latest request to load; older ones are dropped
  private spinning = false;
  private allParts = false;
  /** What the 3D view shows: one concept, or the collection; null while the grid is up. */
  private model: { of: Concept | "tray"; inBody: boolean } | null = null;
  private more: IntersectionObserver | null = null;
  private typing = 0;

  constructor(
    private readonly host: CatalogHost,
    private readonly pane: HTMLElement,
    private readonly stage: HTMLElement,
    private readonly detail: HTMLElement,
  ) {
    this.s = this.read();
  }

  private tr(key: AtlasKey, vars?: Record<string, string | number>): string {
    return at(this.host.locale(), key, vars);
  }
  private num(n: number, digits = 4): string {
    return n.toLocaleString(this.host.locale() === "vi" ? "vi-VN" : "en-US", { maximumFractionDigits: digits });
  }

  // ---- state kept between visits ----

  private read(): Saved {
    const base: Saved = { version: FIRST, tree: "isa", filter: { ...NO_FILTER }, sort: "volume", up: false, list: false, side: "front", picked: null, trays: {} };
    try {
      const o = JSON.parse(this.host.store.get(KEY) ?? "null") as Partial<Saved> | null;
      if (!o || typeof o !== "object") return base;
      const f = (o.filter ?? {}) as Partial<Filter>;
      return {
        version: typeof o.version === "string" ? o.version : base.version,
        tree: o.tree === "partof" ? "partof" : "isa",
        filter: {
          system: [1, 2, 3, 4].includes(f.system!) ? f.system! : 0,
          segment: SEGMENT_ROWS.includes(f.segment!) ? f.segment! : "ANY",
          volume: VOLUME_COLUMNS.includes(f.volume!) ? f.volume! : -1,
          ta: f.ta === true,
          unique: f.unique !== false,
          height: typeof f.height === "number" ? f.height : null,
          query: typeof f.query === "string" ? f.query : "",
        },
        sort: SORT_KEYS.includes(o.sort!) ? o.sort! : "volume",
        up: o.up === true,
        list: o.list === true,
        side: SIDES.includes(o.side!) ? o.side! : "front",
        picked: typeof o.picked === "string" ? o.picked : null,
        trays: o.trays && typeof o.trays === "object" ? Object.fromEntries(Object.entries(o.trays).filter(([, l]) => Array.isArray(l) && l.every((x) => /^(isa|partof):\d+(-[A-Z])?$/.test(x)))) : {},
      };
    } catch {
      return base;
    }
  }
  private save(): void {
    this.host.store.set(KEY, JSON.stringify(this.s));
  }

  /** "4.3:isa:7088", for the page's address. */
  get address(): string {
    return [this.s.version, this.s.tree, ...(this.s.picked ? [this.s.picked] : [])].join(":");
  }

  private get version(): CatalogVersion | null {
    return this.index?.versions.find((v) => v.id === this.s.version) ?? null;
  }
  private get tray(): string[] {
    return (this.s.trays[this.s.version] ??= []);
  }
  private get has3d(): boolean {
    return this.version?.objects === IN_3D;
  }

  // ---- opening, closing, loading ----

  open(address: string | null = null): void {
    this.isOpen = true;
    if (address) {
      const [version, tree, fma] = address.split(":");
      if (version !== this.s.version || (tree === "partof" ? "partof" : "isa") !== this.s.tree || (fma || null) !== this.s.picked) {
        this.s = { ...this.s, version, tree: tree === "partof" ? "partof" : "isa", picked: fma || null, filter: { ...NO_FILTER } };
        this.cat = null;
      }
    }
    if (this.cat) {
      this.render();
      this.paintModel();
    } else void this.load();
  }

  /** `resume` keeps the model on show for when the page opens again. */
  close(resume = false): void {
    this.isOpen = false;
    this.more?.disconnect();
    this.stage.hidden = true;
    if (!resume) this.model = null;
    this.host.show(null);
  }

  /** The language changed. */
  refresh(): void {
    if (this.isOpen) this.render();
  }

  private async load(): Promise<void> {
    const turn = ++this.turn;
    this.cat = null;
    this.picked = null;
    this.error = "";
    if (this.model) this.leaveModel();
    this.render();
    try {
      this.index = await loadIndex();
      if (turn !== this.turn) return;
      if (!this.version) this.s.version = FIRST;
      const cat = await loadCatalog(this.version!, this.s.tree);
      if (turn !== this.turn) return;
      this.cat = cat;
      const { height } = this.s.filter;
      if (height !== null) this.s.filter.height = Math.min(cat.span[1], Math.max(cat.span[0], height));
      this.picked = (this.s.picked && cat.find(this.s.picked)) || null;
    } catch (e) {
      if (turn !== this.turn) return;
      this.error = e instanceof Error ? e.message : String(e);
    }
    this.save();
    if (!this.isOpen) return;
    this.render();
    // As on the source site, the first model is described when none has been chosen.
    if (!this.picked && this.shown.length && !this.host.narrow()) this.select(this.shown[0], false);
  }

  // ---- changes ----

  private setVersion(id: string): void {
    // The concept looked at stays, when the other version has it too.
    this.s.version = id;
    void this.load();
  }
  private setTree(tree: CatalogTree): void {
    if (tree === this.s.tree) return;
    this.s.tree = tree;
    void this.load();
  }
  private setFilter(change: Partial<Filter>): void {
    Object.assign(this.s.filter, change);
    this.save();
    if (this.model) this.leaveModel();
    this.renderPane();
    this.renderStage();
  }
  private select(c: Concept, open = true): void {
    this.picked = c;
    this.s.picked = c.fma;
    this.spinning = false;
    this.allParts = false;
    this.save();
    if (this.model && this.model.of !== "tray" && this.has3d) {
      this.model.of = c;
      this.paintModel();
      this.renderStage();
    } else this.markPicked();
    this.renderDetail();
    this.detail.closest(".inspector")?.scrollTo({ top: 0 });
    if (open && this.host.narrow()) this.host.drawer("right");
    this.host.changed();
  }
  private toggleTray(c: Concept): void {
    const id = `${this.s.tree}:${c.fma}`;
    const at = this.tray.indexOf(id);
    if (at >= 0) this.tray.splice(at, 1);
    else this.tray.push(id);
    this.save();
    if (this.model?.of === "tray") {
      if (this.tray.length) this.paintModel();
      else this.leaveModel();
      this.renderStage();
    }
    for (const b of this.stage.querySelectorAll<HTMLButtonElement>(`[data-add="${c.fma}"]`)) this.markAdded(b, c);
    this.renderTray();
    this.renderDetail();
  }
  private inTray = (c: Concept): boolean => this.tray.includes(`${this.s.tree}:${c.fma}`);

  /** The collection may hold concepts of both trees. */
  private async trayConcepts(): Promise<{ cat: Catalog; c: Concept }[]> {
    const v = this.version!;
    const out: { cat: Catalog; c: Concept }[] = [];
    for (const id of this.tray) {
      const [tree, fma] = id.split(":");
      const cat = await loadCatalog(v, tree as CatalogTree);
      const c = cat.find(fma);
      if (c) out.push({ cat, c });
    }
    return out;
  }

  // ---- the 3D view ----

  private enterModel(of: Concept | "tray"): void {
    this.model = { of, inBody: this.model?.inBody ?? false };
    this.paintModel();
    this.renderStage();
    this.renderDetail();
    if (this.host.narrow()) this.host.drawer(null);
  }
  private leaveModel(): void {
    this.model = null;
    this.host.show(null);
    if (!this.isOpen) return;
    this.renderStage();
    this.renderDetail();
  }
  private paintModel(): void {
    const { model, cat } = this;
    if (!model || !cat) return;
    if (model.of !== "tray") {
      this.host.show({ elements: cat.elements(model.of), inBody: model.inBody });
      return;
    }
    void this.trayConcepts().then((list) => {
      if (this.model === model) this.host.show({ elements: [...new Set(list.flatMap((x) => x.cat.elements(x.c)))], inBody: model.inBody });
    });
  }
  /** A mesh of the 3D body: the name of what it is, and what happens when it is pressed. */
  elementName(element: string): string {
    const c = this.cat?.ofMesh(element);
    return c ? this.bothNames(c) : "";
  }
  pickElement(element: string): void {
    const c = this.cat?.ofMesh(element);
    if (!c) return;
    if (this.model && this.model.of !== "tray") {
      // Pressing a part describes it; the model on screen stays.
      const { model } = this;
      this.model = null;
      this.select(c);
      this.model = model;
      this.renderDetail();
    } else this.select(c);
  }

  /** Keys while the page is open; true when used. */
  key(e: KeyboardEvent): boolean {
    if (e.key === "/") {
      if (this.model) this.leaveModel();
      this.stage.querySelector<HTMLInputElement>(".bp-search input")?.focus();
      return true;
    }
    if (e.key === "Escape" && this.model) {
      this.leaveModel();
      return true;
    }
    if (!e.key.startsWith("Arrow") || this.model || !this.shown.length) return false;
    const cards = [...this.stage.querySelectorAll<HTMLElement>("[data-fma]")];
    const now = this.picked ? cards.findIndex((n) => n.dataset.fma === this.picked!.fma) : -1;
    const top = cards[0]?.offsetTop;
    const columns = this.s.list ? 1 : Math.max(1, cards.filter((n) => n.offsetTop === top).length);
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[e.key] ?? 0;
    const to = now < 0 ? 0 : now + step;
    if (!cards[to]) return true;
    this.select(this.cat!.find(cards[to].dataset.fma!)!, false);
    cards[to].scrollIntoView({ block: "nearest" });
    return true;
  }

  // ---- names ----

  private label = (c: Concept): string => (this.host.locale() === "vi" && c.vi) || c.name;
  private other = (c: Concept): string => (this.host.locale() === "vi" && c.vi && c.vi !== c.name ? c.name : "");
  private bothNames = (c: Concept): string => [this.label(c), this.other(c)].filter(Boolean).join(" · ");
  private methodText = (c: Concept): string => (c.primary ? this.tr("bp.primary") : this.tr("bp.compound", { d: this.num(c.density, 2) }));

  // ---- drawing ----

  private render(): void {
    this.renderPane();
    this.renderStage();
    this.renderDetail();
  }

  private renderPane(): void {
    const { pane, index, cat, s } = this;
    const keep = pane.scrollTop;
    // Redrawing must not take the focus from the control that was pressed.
    const focused = pane.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.k : undefined;
    pane.textContent = "";
    if (!index) return;
    const v = this.version!;
    const f = s.filter;
    const table = cat?.table(f);

    const name = (x: CatalogVersion): string => {
      const organ = /^(heart|brain)/.exec(x.id)?.[1] as "heart" | "brain" | undefined;
      const parts = [organ ? `${this.tr(`bp.v.${organ}`)} ${x.id.replace(/^[a-z]+/, "")}` : x.id];
      if (x.objects === IN_3D) parts.push(this.tr("bp.v.in3d"));
      return parts.join(" · ");
    };
    const select = h("select", { id: "bpVersion", "data-k": "version", onchange: (e) => this.setVersion((e.target as HTMLSelectElement).value) });
    for (const [label, test] of [["bp.group.body", false], ["bp.group.organ", true]] as const) {
      const group = h("optgroup", { label: this.tr(label) });
      for (const x of index.versions.filter((x) => /^[a-z]/.test(x.id) === test)) {
        const o = h("option", { value: x.id }, name(x));
        o.selected = x.id === v.id;
        group.append(o);
      }
      select.append(group);
    }
    const day = new Date(`${index.taken}T00:00:00`).toLocaleDateString(this.host.locale() === "vi" ? "vi-VN" : "en-GB");
    const block = (title: AtlasKey, ...kids: Kid[]): HTMLElement => h("section", { class: "bp-block" }, h("h3", {}, this.tr(title)), ...kids);

    pane.append(
      h("section", { class: "bp-block" },
        h("label", { for: "bpVersion", class: "bp-h" }, this.tr("bp.version")),
        select,
        h("p", { class: "note" }, this.tr("bp.v.meta", { fma: v.fma, n: this.num(v[s.tree].count), date: day })),
        v.note ? h("p", { class: "note warn" }, this.tr("bp.v.beta")) : null,
        /\di\d*$/.test(v.id) ? h("p", { class: "note" }, this.tr("bp.v.i")) : null,
      ),
      block("bp.tree",
        h("div", { class: "seg bp-seg", role: "group" },
          ...(["isa", "partof"] as const).map((t) =>
            h("button", { type: "button", "data-k": t, class: s.tree === t ? "on" : "", "aria-pressed": String(s.tree === t), onclick: () => this.setTree(t) }, this.tr(`bp.tree.${t}`)),
          ),
        ),
      ),
      block("bp.system",
        h("div", { class: "bp-chips", role: "group" },
          ...[0, 1, 2, 3, 4].map((n) =>
            h("button", { type: "button", "data-k": `sys${n}`, class: `chip${f.system === n ? " on" : ""}`, "aria-pressed": String(f.system === n), onclick: () => this.setFilter({ system: n }) }, this.tr(`bp.sys${n}` as AtlasKey)),
          ),
        ),
      ),
      block("bp.table", table ? this.segmentTable(table) : null),
      this.toggle("unique", "bp.unique", f.unique, (on) => this.setFilter({ unique: on }), "bp.unique.t"),
      this.toggle("ta", "bp.ta", f.ta, (on) => this.setFilter({ ta: on })),
      cat ? this.heightControl(cat) : "",
      h("button", { type: "button", class: "bp-reset", "data-k": "reset", hidden: this.filtered ? undefined : true, onclick: () => this.setFilter({ ...NO_FILTER, unique: f.unique }) }, this.tr("bp.reset")),
    );
    pane.scrollTop = keep;
    if (focused) pane.querySelector<HTMLElement>(`[data-k="${focused}"]`)?.focus({ preventScroll: true });
  }

  private get filtered(): boolean {
    const f = this.s.filter;
    return f.system !== 0 || f.segment !== "ANY" || f.volume >= 0 || f.ta || f.height !== null || f.query !== "";
  }

  private toggle(k: string, label: AtlasKey, on: boolean, set: (on: boolean) => void, title?: AtlasKey): HTMLElement {
    const box = h("input", { type: "checkbox", class: "toggle", "data-k": k, onchange: () => set(box.checked) });
    box.checked = on;
    return h("label", { class: "check bp-check", title: title && this.tr(title) }, box, h("span", {}, this.tr(label)));
  }

  private heightControl(cat: Catalog): HTMLElement {
    const f = this.s.filter;
    const [lo, hi] = [Math.ceil(cat.span[0]), Math.floor(cat.span[1])];
    const wrap = h("div", { class: "bp-height" }, this.toggle("height", "bp.height", f.height !== null, (on) => this.setFilter({ height: on ? Math.round((lo + hi) / 2) : null }), "bp.height.t"));
    if (f.height === null) return wrap;
    const out = h("b", {}, `${this.num(f.height, 0)} mm`);
    const range = h("input", {
      type: "range", min: String(lo), max: String(hi), step: "1", value: String(f.height), "data-k": "heightAt", "aria-label": this.tr("bp.height"),
      oninput: () => {
        f.height = Number(range.value);
        out.textContent = `${this.num(f.height, 0)} mm`;
        clearTimeout(this.typing);
        this.typing = window.setTimeout(() => {
          this.save();
          if (this.model) this.leaveModel();
          this.pane.querySelector(".bp-table")?.replaceWith(this.segmentTable(cat.table(f)));
          this.renderResults();
        }, 90);
      },
    });
    wrap.append(h("div", { class: "bp-height-row" }, range, out));
    return wrap;
  }

  private volumeLabel(i: number): string {
    if (i < 0) return this.tr("bp.vol.any");
    const { min, max } = VOLUMES[i];
    return min === null ? `< ${this.num(max!)}` : max === null ? `≥ ${this.num(min)}` : `${this.num(min)}–${this.num(max)}`;
  }

  private segmentTable(counts: number[][]): HTMLElement {
    const f = this.s.filter;
    const most = Math.max(1, ...counts.slice(0, -1).flatMap((r) => r.slice(0, -1)));
    const bodyIcon = (seg: SegmentRow): SVGSVGElement => {
      const on = (s: SegmentRow): string => (seg === s || seg === "ANY" || seg === "M" ? ' class="on"' : "");
      return icon(`<circle cx="12" cy="4" r="2.6"${on("H")}/><path d="M7.5 8h9l-1.3 6.4H8.8z"${on("U")}/><path d="M9 15.6h6L14 22h-1.4L12 17.6 11.4 22H10z"${on("L")}/>`);
    };
    const head = h("tr", {}, h("td"), ...VOLUME_COLUMNS.map((v) => h("th", { scope: "col" }, this.volumeLabel(v))));
    const rows = SEGMENT_ROWS.map((seg, y) =>
      h("tr", { class: seg === "ANY" ? "sum" : "" },
        h("th", { scope: "row", title: this.tr(`bp.seg.${seg}.t`) }, h("span", {}, bodyIcon(seg), this.tr(`bp.seg.${seg}`))),
        ...VOLUME_COLUMNS.map((v, x) => {
          const n = counts[y][x];
          const on = f.segment === seg && f.volume === v;
          const cell = h("button", {
            type: "button", "data-k": `c${seg}${v}`, class: on ? "on" : "", "aria-pressed": String(on), disabled: n || on ? undefined : true,
            title: this.tr("bp.cell", { seg: this.tr(`bp.seg.${seg}`), vol: v < 0 ? this.tr("bp.vol.any") : `${this.volumeLabel(v)} cm³`, n: this.num(n) }),
            // Pressing the chosen cell again lets everything through.
            onclick: () => this.setFilter(on ? { segment: "ANY", volume: -1 } : { segment: seg, volume: v }),
          }, this.num(n));
          if (seg !== "ANY" && v >= 0) cell.style.setProperty("--heat", String(Math.round(Math.sqrt(n / most) * 34)));
          return h("td", {}, cell);
        }),
      ),
    );
    return h("div", { class: "bp-table" }, h("table", {}, h("caption", {}, this.tr("bp.table.unit")), h("thead", {}, head), h("tbody", {}, ...rows)));
  }

  // ---- the stage: grid or table, or the bar over the 3D view ----

  private renderStage(): void {
    const { stage } = this;
    this.more?.disconnect();
    if (!this.isOpen) return;
    stage.hidden = false;
    stage.classList.toggle("bp-over3d", this.model !== null);
    this.host.changed();
    stage.textContent = "";
    if (this.model) {
      stage.append(this.modelBar());
      return;
    }
    const s = this.s;
    const search = h("input", {
      type: "search", autocomplete: "off", spellcheck: "false", placeholder: this.tr("bp.find"), "aria-label": this.tr("bp.find"),
      oninput: () => {
        clearTimeout(this.typing);
        this.typing = window.setTimeout(() => {
          s.filter.query = search.value;
          this.save();
          this.renderPane();
          this.renderResults();
        }, 140);
      },
      onkeydown: (e) => {
        if ((e as KeyboardEvent).key === "Escape") search.blur();
      },
    });
    search.value = s.filter.query;
    const sort = h("select", { "aria-label": this.tr("bp.sort"), title: this.tr("bp.sort"), onchange: () => {
      s.sort = sort.value as SortKey;
      s.up = s.sort === "name" || s.sort === "fma" || s.sort === "bp" || s.sort === "ta";
      this.save();
      this.renderStage();
    } });
    for (const k of SORT_KEYS) {
      const o = h("option", { value: k }, this.tr(`bp.sort.${k}`));
      o.selected = k === s.sort;
      sort.append(o);
    }
    const dir = this.tr(s.up ? "bp.sort.up" : "bp.sort.down");
    const layout = (list: boolean): HTMLElement =>
      h("button", { type: "button", class: s.list === list ? "on" : "", "aria-pressed": String(s.list === list), title: this.tr(list ? "bp.list" : "bp.grid"), "aria-label": this.tr(list ? "bp.list" : "bp.grid"), onclick: () => {
        s.list = list;
        this.save();
        this.renderStage();
      } }, icon(list ? I.list : I.grid));
    stage.append(
      h("header", { class: "bp-head" },
        h("button", { type: "button", class: "icon-btn bp-filters", onclick: () => this.host.drawer("left") }, icon(I.filter), h("span", {}, this.tr("bp.filters"))),
        h("div", { class: "bp-search" }, icon(I.search), search),
        h("div", { class: "seg bp-sides", role: "group", "aria-label": this.tr("bp.side"), title: this.tr("bp.side") },
          ...SIDES.map((d) => h("button", { type: "button", class: s.side === d ? "on" : "", "aria-pressed": String(s.side === d), onclick: () => {
            s.side = d;
            this.save();
            this.renderStage();
            this.renderDetail();
          } }, this.tr(`view.${d}`))),
        ),
        h("div", { class: "bp-sort" }, sort, h("button", { type: "button", title: dir, "aria-label": dir, onclick: () => {
          s.up = !s.up;
          this.save();
          this.renderStage();
        } }, icon(s.up ? I.up : I.down))),
        h("div", { class: "seg bp-layout", role: "group" }, layout(false), layout(true)),
      ),
      h("div", { class: "bp-results" }),
      h("footer", { class: "bp-tray" }),
    );
    this.renderResults();
    this.renderTray();
  }

  private renderResults(): void {
    const box = this.stage.querySelector<HTMLElement>(".bp-results");
    if (!box) return;
    this.more?.disconnect();
    box.textContent = "";
    box.scrollTop = 0;
    const { cat, s } = this;
    if (!cat) {
      this.shown = [];
      box.append(
        this.error
          ? h("div", { class: "bp-msg" }, h("p", {}, this.tr("bp.failed", { msg: this.error })), h("button", { type: "button", class: "primary", onclick: () => void this.load() }, this.tr("bp.retry")))
          : h("p", { class: "bp-msg" }, this.tr("bp.loading")),
      );
      return;
    }
    const { total, shown } = cat.query(s.filter);
    this.shown = sortConcepts(shown, s.sort, s.up, this.label);
    box.append(h("p", { class: "bp-count", role: "status" }, shown.length === total ? this.tr("bp.count", { n: this.num(total) }) : this.tr("bp.count.of", { n: this.num(shown.length), total: this.num(total) })));
    if (!shown.length) {
      box.append(h("div", { class: "bp-msg" }, h("p", {}, this.tr("bp.none")), h("button", { type: "button", class: "primary", onclick: () => {
        this.setFilter({ ...NO_FILTER, unique: s.filter.unique });
      } }, this.tr("bp.reset"))));
      return;
    }
    const list = s.list
      ? h("tbody")
      : h("ul", { class: "bp-grid" });
    if (s.list) {
      const col = (k: AtlasKey, cls = ""): HTMLElement => h("th", { scope: "col", class: cls }, this.tr(k));
      box.append(h("table", { class: "bp-list" }, h("thead", {}, h("tr", {}, h("th"), col("bp.col.name"), h("th", { scope: "col" }, "FMA"), h("th", { scope: "col", class: "wide" }, "TA"), col("bp.col.volume", "n"), col("bp.col.z", "n wide"), col("bp.col.model", "wide"), h("th"))), list));
    } else box.append(list);
    // Thousands of cards: draw them as the end comes near.
    const end = h("div", { class: "bp-end" });
    let drawn = 0;
    const add = (): void => {
      const next = this.shown.slice(drawn, drawn + PAGE);
      drawn += next.length;
      list.append(...next.map((c) => (s.list ? this.row(c) : this.card(c))));
      if (drawn >= this.shown.length) this.more?.disconnect();
    };
    this.more = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && add(), { root: box, rootMargin: "900px" });
    add();
    // A link or a reload: draw as far as the concept it names.
    const at = this.picked ? this.shown.indexOf(this.picked) : -1;
    while (drawn <= at) add();
    box.append(end);
    if (drawn < this.shown.length) this.more.observe(end);
    this.markPicked();
    if (at >= PAGE / 4) list.querySelector(".on")?.scrollIntoView({ block: "center" });
  }

  private picture(c: Concept, side: Direction, size: 120 | 640 = 120, lazy = true): HTMLElement {
    const none = (key: AtlasKey): HTMLElement => h("span", { class: "bp-nopic", title: this.tr(key), role: "img", "aria-label": this.tr(key) }, icon(I.none));
    const url = pictureUrl(this.version!, this.s.tree, c, side, size);
    if (!url) return none("bp.nopic");
    // The source's server stalls for half a minute now and then: show that it is on its way, and ask once more on failure.
    let again = true;
    const img = h("img", {
      src: url, alt: "", width: String(size), height: String(size), class: "wait", decoding: "async", referrerpolicy: "no-referrer",
      ...(lazy ? { loading: "lazy" } : { fetchpriority: "high" }),
      onload: () => img.classList.remove("wait"),
      onerror: () => {
        if (!again) return img.replaceWith(none("bp.picfail"));
        again = false;
        setTimeout(() => (img.src = url), 1500);
      },
    });
    return img;
  }
  /** How complete the model is: a target for a model of its own, a filled circle for one put together. */
  private ring(c: Concept): HTMLElement {
    const n = h("span", { class: `bp-ring${c.primary ? " whole" : ""}`, title: this.methodText(c), role: "img", "aria-label": this.methodText(c) });
    n.style.setProperty("--d", String(c.density));
    return n;
  }
  private markAdded(b: HTMLButtonElement, c: Concept): void {
    const on = this.inTray(c);
    const title = this.tr(on ? "bp.remove" : "bp.add");
    b.replaceChildren(icon(on ? I.check : I.add));
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", String(on));
    b.title = title;
    b.setAttribute("aria-label", `${title}: ${this.label(c)}`);
  }
  private addButton(c: Concept): HTMLButtonElement {
    const b = h("button", { type: "button", class: "bp-add", "data-add": c.fma, onclick: (e) => {
      e.stopPropagation();
      this.toggleTray(c);
    } });
    this.markAdded(b, c);
    return b;
  }

  private card(c: Concept): HTMLElement {
    return h("li", { class: "bp-card", "data-fma": c.fma },
      h("button", { type: "button", class: "bp-open", title: this.bothNames(c), onclick: () => this.select(c) },
        h("span", { class: "bp-pic" }, this.picture(c, this.s.side)),
        h("b", {}, this.label(c)),
        this.other(c) ? h("small", { lang: "en" }, this.other(c)) : null,
        h("span", { class: "bp-vol" }, `${this.num(c.volume)} cm³`),
      ),
      this.ring(c),
      this.addButton(c),
    );
  }
  private row(c: Concept): HTMLElement {
    return h("tr", { "data-fma": c.fma, onclick: () => this.select(c) },
      h("td", { class: "p" }, h("span", { class: "bp-pic" }, this.picture(c, this.s.side))),
      h("td", {}, h("button", { type: "button", class: "bp-open" }, h("b", {}, this.label(c)), this.other(c) ? h("small", { lang: "en" }, this.other(c)) : null)),
      h("td", {}, c.fma),
      h("td", { class: "wide" }, c.ta),
      h("td", { class: "n" }, this.num(c.volume)),
      h("td", { class: "n wide" }, `${this.num(c.box[4], 1)} – ${this.num(c.box[5], 1)}`),
      h("td", { class: "wide" }, h("span", { class: "bp-model" }, this.ring(c), c.primary ? this.tr("bp.primary") : `${this.num(c.density, 2)}%`)),
      h("td", {}, this.addButton(c)),
    );
  }

  private markPicked(): void {
    for (const n of this.stage.querySelectorAll<HTMLElement>("[data-fma]")) {
      const on = n.dataset.fma === this.picked?.fma;
      n.classList.toggle("on", on);
      const b = n.querySelector(".bp-open");
      if (on) b?.setAttribute("aria-current", "true");
      else b?.removeAttribute("aria-current");
    }
  }

  private renderTray(): void {
    const bar = this.stage.querySelector<HTMLElement>(".bp-tray");
    if (!bar) return;
    const { tray } = this;
    bar.hidden = !tray.length || !this.version;
    bar.textContent = "";
    if (bar.hidden) return;
    const chips = h("div", { class: "bp-tray-list" });
    bar.append(
      h("b", {}, this.tr("bp.tray.n", { n: tray.length })),
      chips,
      this.has3d ? h("button", { type: "button", class: "primary small bp-line", onclick: () => this.enterModel("tray") }, icon(I.cube), h("span", {}, this.tr("bp.see3d"))) : "",
      h("button", { type: "button", class: "icon-btn square", title: this.tr("bp.tray.csv"), "aria-label": this.tr("bp.tray.csv"), onclick: () => void this.download() }, icon(I.save)),
      h("button", { type: "button", class: "icon-btn", onclick: () => {
        this.s.trays[this.s.version] = [];
        this.save();
        this.renderStage();
        this.renderDetail();
      } }, this.tr("bp.tray.clear")),
    );
    void this.trayConcepts().then((list) => {
      chips.replaceChildren(...list.map(({ cat, c }) => h("button", { type: "button", class: "chip", title: this.bothNames(c), onclick: () => (cat === this.cat ? this.select(c) : this.open(`${this.s.version}:${cat.tree}:${c.fma}`)) }, this.label(c))));
    });
  }

  private async download(): Promise<void> {
    const v = this.version!;
    const list = (await this.trayConcepts()).map((x) => x.c);
    // The mark tells spreadsheets the text is UTF-8.
    const url = URL.createObjectURL(new Blob(["\ufeff", toCsv(v, list)], { type: "text/csv" }));
    h("a", { href: url, download: `bodyparts3d-${v.id}.csv` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  private modelBar(): HTMLElement {
    const m = this.model!;
    const title = m.of === "tray" ? this.tr("bp.tray.title", { n: this.tray.length }) : this.label(m.of);
    const mode = (inBody: boolean): HTMLElement =>
      h("button", { type: "button", class: m.inBody === inBody ? "on" : "", "aria-pressed": String(m.inBody === inBody), onclick: () => {
        m.inBody = inBody;
        this.paintModel();
        this.renderStage();
      } }, this.tr(inBody ? "bp.inBody" : "bp.alone"));
    return h("div", { class: "bp-bar" },
      h("button", { type: "button", class: "bp-back", onclick: () => this.leaveModel() }, icon(I.back), h("span", {}, this.tr("bp.back"))),
      h("b", { title }, title),
      h("div", { class: "seg", role: "group" }, mode(false), mode(true)),
    );
  }

  // ---- the right panel ----

  private renderDetail(): void {
    const box = this.detail;
    box.textContent = "";
    if (!this.isOpen) return;
    const c = this.picked;
    const { cat } = this;
    const v = this.version;
    if (!c || !cat || !v) {
      box.append(h("p", { class: "note" }, this.tr("bp.pick")));
      return;
    }
    const side = this.s.side;
    const big = pictureUrl(v, this.s.tree, c, side, 640);
    const hero = h("div", { class: "bp-hero" });
    if (this.spinning) hero.append(h("img", { src: spinUrl(c), alt: "", referrerpolicy: "no-referrer", class: "spin" }));
    else if (big) {
      hero.style.backgroundImage = `url("${pictureUrl(v, this.s.tree, c, side)}")`; // stands in while the large one loads
      hero.append(h("button", { type: "button", title: this.tr("wiki.zoom"), "aria-label": this.tr("wiki.zoom"), onclick: () => this.host.zoom({ src: big, title: this.bothNames(c), credit: this.tr("bp.d.credit"), page: SITE }) }, this.picture(c, side, 640, false)));
    } else hero.append(this.picture(c, side));
    if (!c.picture) hero.append(h("p", { class: "note" }, this.tr("bp.nopic")));
    const views = c.picture && h("div", { class: "seg bp-seg bp-views", role: "group", "aria-label": this.tr("bp.side") },
      ...SIDES.map((d) => h("button", { type: "button", class: !this.spinning && side === d ? "on" : "", onclick: () => {
        this.spinning = false;
        this.s.side = d;
        this.save();
        for (const n of this.stage.querySelectorAll<HTMLElement>("[data-fma] .bp-pic")) {
          n.replaceChildren(this.picture(cat.find(n.closest<HTMLElement>("[data-fma]")!.dataset.fma!)!, d));
        }
        for (const [i, b] of [...this.stage.querySelectorAll(".bp-sides button")].entries()) b.classList.toggle("on", SIDES[i] === d);
        this.renderDetail();
      } }, this.tr(`view.${d}`))),
      h("button", { type: "button", class: this.spinning ? "on" : "", onclick: () => {
        this.spinning = true;
        this.renderDetail();
      } }, this.tr("bp.spin")),
    );

    const [x0, x1, y0, y1, z0, z1] = c.box;
    const facts = h("dl", { class: "bp-facts" });
    const fact = (k: AtlasKey, ...value: Kid[]): void => {
      if (value.some(Boolean)) facts.append(h("dt", {}, this.tr(k)), h("dd", {}, ...value));
    };
    fact("bp.d.rep", `BP${c.bp}`);
    fact("bp.d.fma", `FMA${c.fma}`);
    fact("bp.d.ta", c.ta);
    fact("bp.d.latin", c.latin && h("span", { lang: "la" }, c.latin));
    fact("bp.d.ja", c.japanese && h("span", { lang: "ja" }, c.japanese));
    fact("bp.d.syn", c.synonyms && h("span", { lang: "en" }, c.synonyms));
    fact("bp.d.system", c.system ? this.tr(`bp.sys${c.system}` as AtlasKey) : "");
    fact("bp.d.seg", h("span", { title: this.tr(`bp.seg.${c.segment}.t`) }, this.tr(`bp.seg.${c.segment}`)));
    fact("bp.d.volume", `${this.num(c.volume)} cm³`);
    fact("bp.d.size", `${[x1 - x0, y1 - y0, z1 - z0].map((n) => this.num(n, 1)).join(" × ")} mm`);
    fact("bp.d.z", `${this.num(z0, 1)} – ${this.num(z1, 1)} mm`);
    fact("bp.d.method", this.tr(c.primary ? "bp.d.element" : "bp.d.compound"));
    fact("bp.d.density", h("span", { class: "bp-model" }, this.ring(c), this.tr("bp.d.densityOf", { d: this.num(c.density, 2), n: this.num(c.ends) })));
    if (c.space) facts.append(h("dt", {}), h("dd", {}, this.tr("bp.d.space")));

    const go = (o: Concept): HTMLElement => h("button", { type: "button", class: "chip", title: this.bothNames(o), onclick: () => this.select(o, false) }, this.label(o));
    const parts = cat.components(c);
    const partList = h("ul", { class: "bp-parts" }, ...(this.allParts ? parts : parts.slice(0, PARTS)).map((p) =>
      h("li", {}, p.concept && p.concept !== c ? h("button", { type: "button", title: this.bothNames(p.concept), onclick: () => this.select(p.concept!, false) }, this.label(p.concept)) : h("span", {}, p.concept ? this.label(p.concept) : ""), h("code", {}, p.element)),
    ));
    const twins = cat.twins(c);
    const inModel = this.model !== null && this.model.of === c;
    const link = (href: string, text: string): HTMLElement => h("li", {}, h("a", { href, target: "_blank", rel: "noopener noreferrer" }, text, icon(I.go)));

    box.append(
      hero, views || "",
      h("div", { class: "bp-title" },
        h("h2", {}, this.label(c)),
        this.other(c) ? h("p", { lang: "en" }, this.other(c)) : null,
      ),
      h("div", { class: "bp-actions" },
        this.has3d && !inModel ? h("button", { type: "button", class: "primary bp-line", onclick: () => this.enterModel(c) }, icon(I.cube), h("span", {}, this.tr("bp.see3d"))) : null,
        h("button", { type: "button", class: "bp-second", "aria-pressed": String(this.inTray(c)), onclick: () => this.toggleTray(c) }, icon(this.inTray(c) ? I.check : I.add), h("span", {}, this.tr(this.inTray(c) ? "bp.remove" : "bp.add"))),
        this.has3d && this.host.inAtlas(c.fma) ? h("button", { type: "button", class: "bp-second", onclick: () => this.host.explore(c.fma) }, icon(I.body), h("span", {}, this.tr(this.host.exploreKey()))) : null,
      ),
      this.has3d ? "" : h("p", { class: "note" }, this.tr(c.picture ? "bp.no3d" : "bp.no3dpic", { v: v.id })),
      facts,
      c.definition ? h("section", { class: "bp-more" }, h("h3", {}, this.tr("bp.d.def")), h("p", { lang: "en" }, c.definition)) : "",
      h("section", { class: "bp-more" }, h("h3", {}, this.tr("bp.d.parts", { n: this.num(parts.length) })), partList,
        !this.allParts && parts.length > PARTS ? h("button", { type: "button", class: "text-btn", onclick: () => {
          this.allParts = true;
          this.renderDetail();
        } }, this.tr("bp.d.partsMore", { n: this.num(parts.length - PARTS) })) : null),
      twins.length ? h("section", { class: "bp-more" }, h("h3", {}, this.tr("bp.d.twins")), h("div", { class: "chips" }, ...twins.map(go))) : "",
      h("section", { class: "bp-more" }, h("h3", {}, this.tr("bp.d.links")),
        h("ul", { class: "bp-links" },
          link(SITE, this.tr("bp.d.source")),
          this.index!.stl.includes(Number(c.fma)) ? link(stlUrl(c), this.tr("bp.d.stl")) : null,
        ),
        h("p", { class: "note" }, this.tr("bp.d.credit")),
        this.host.locale() === "vi" && c.vi ? h("p", { class: "note" }, this.tr("bp.d.viNote")) : null,
      ),
    );
  }
}
