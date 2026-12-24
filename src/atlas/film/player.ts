// Clinical films: the player. Plays a case on the atlas's own 3D body,
// step by step from start to finish. The panel beside it lists the steps and what each one rests on.
import "./film.css";
import type { Locale } from "../../core/types";
import type { Atlas } from "../model";
import type { AtlasGeometry, AtlasRenderer, Camera, RenderStyle } from "../renderer";
import { CASES, METHOD_SOURCES } from "./cases";
import { Scene, conceptFor, layoutLabels, type Vec3 } from "./scene";
import { SOURCES } from "./sources";
import {
  Cycle,
  NUM_KEYS,
  PACE,
  beatAt,
  ddxAt,
  nextFreeze,
  numAt,
  partOf,
  readingTime,
  sourcesOf,
  stepAt,
  stepIndex,
  stepsOf,
  type Beat,
  type DdxState,
  type FilmCase,
  type NumKey,
  type Question,
  type Source,
  type Text,
  type TimedStep,
  type View,
} from "./timeline";

export interface FilmHost {
  renderer: AtlasRenderer;
  body(): { atlas: Atlas; geometry: AtlasGeometry } | null;
  locale(): Locale;
  /** Leave the films and open a structure. */
  explore(concept: number): void;
  /** Put back the layers and background the user had before a film. */
  showLayers(): void;
  /** Leave the films. */
  leave(): void;
  /** Another case, or the list, is on screen: keep the address in step. */
  changed(): void;
  store: { get(k: string): string | null; set(k: string, v: string): void };
}

const UI = {
  lead: {
    vi: "Mỗi phim là một quy trình đúng, chạy trọn từ đầu đến cuối trên cơ thể 3D. Bên phải ghi rõ từng bước và căn cứ của bước đó.",
    en: "Each film is one correct procedure, played from start to finish on the 3D body. The steps, and what each rests on, are listed at the right.",
  },
  start: { vi: "Xem phim", en: "Watch" },
  watched: { vi: "Đã xem", en: "Watched" },
  list: { vi: "Tất cả phim", en: "All films" },
  length: { vi: "{s} bước · phim {n} giây, cộng thời gian đọc chú thích", en: "{s} steps · {n} s of film, plus time to read the labels" },
  procedure: { vi: "Thủ thuật", en: "Procedures" },
  diagnosis: { vi: "Cấp cứu", en: "Emergencies" },
  noBody: { vi: "Đang tải cơ thể 3D…", en: "Loading the 3D body…" },
  simulated: {
    vi: "Người bệnh, diễn biến và chuyển động cơ quan là mô phỏng để dạy học, thời gian đã rút ngắn. Nội dung soạn với sự hỗ trợ của AI theo các nguồn đã ghi, chưa được bác sĩ duyệt.",
    en: "The patient, the course of the case and the organ movement are simulated for teaching, and time is shortened. Written with AI help from the sources listed; not yet reviewed by a clinician.",
  },
  steps: { vi: "Các bước và căn cứ", en: "Steps and what they rest on" },
  basis: { vi: "Căn cứ", en: "Basis" },
  ddx: { vi: "Chẩn đoán phân biệt", en: "Differential diagnosis" },
  open: { vi: "đang xét", en: "open" },
  unlikely: { vi: "ít khả năng", en: "unlikely" },
  likely: { vi: "nghĩ nhiều", en: "likely" },
  confirmed: { vi: "xác định", en: "confirmed" },
  pov: { vi: "Góc nhìn người thực hiện", en: "Operator's view" },
  step: { vi: "Bước {i}/{n}", en: "Step {i} of {n}" },
  go: { vi: "Tiếp tục", en: "Continue" },
  done: { vi: "Hết quy trình. Bấm vào một bước bên cạnh để xem lại bước đó.", en: "End of the procedure. Press a step at the side to see it again." },
  again: { vi: "Xem lại từ đầu", en: "Watch again" },
  play: { vi: "Phát", en: "Play" },
  pause: { vi: "Tạm dừng", en: "Pause" },
  speed: { vi: "Tốc độ", en: "Speed" },
  seek: { vi: "Vị trí trong phim", en: "Position in the film" },
  points: { vi: "Ba điều cần nhớ", en: "Three things to remember" },
  recall: { vi: "Tự kiểm tra", en: "Test yourself" },
  explore: { vi: "Mở trong atlas", en: "Open in the atlas" },
  sources: { vi: "Nguồn của phim này", en: "Sources of this film" },
  method: { vi: "Cách dựng phim dựa trên", en: "The format is based on" },
  next: { vi: "Phim tiếp theo", en: "Next film" },
} satisfies Record<string, Text>;

/** "freeze": the film holds by itself while the labels are read; "held": the user stopped it there. */
type Phase = "playing" | "paused" | "freeze" | "held" | "end";
const FRAME_MS = 1000 / 60;
const DONE_KEY = "xr_atlas_films_done";
/** Where the film was when the page went away, to carry on after a reload. */
const PLACE_KEY = "xr_atlas_film_place";
/** Drawn width of thin instruments in metres; the rest are the size of a breathing tube. */
const WIDTH: Record<string, number> = { needle: 0.0025, ngTube: 0.0045, needleFine: 0.0012, wire: 0.001, catheter: 0.003, blade: 0.004 };
const SPEEDS = [0.75, 1, 1.5];

type Child = Node | string | null | false;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string | boolean | ((e: Event) => void)> = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (typeof v === "function") n.addEventListener(k.slice(2), v);
    else if (v === true) n.setAttribute(k, "");
    else if (v !== false) n.setAttribute(k, v);
  }
  for (const c of kids) if (c) n.append(c);
  return n;
}
const svgEl = (tag: string, attrs: Record<string, string | number>): SVGElement => {
  const n = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
};

/** How the view was before the films, to put back afterwards. */
interface Before {
  camera: Camera;
  style: RenderStyle;
  xray: boolean;
  gain: number;
  clip: { on: boolean; plane: number[] };
}

export class FilmPlayer {
  private film: FilmCase | null = null;
  private scene: Scene | null = null;
  private before: Before | null = null;
  private t = 0;
  private phase: Phase = "paused";
  private speed = 1;
  private steps: TimedStep[] = [];
  /** Step rows in the panel, and the one marked as current. */
  private rows: HTMLElement[] = [];
  private current = -1;
  private hist: { beats: Cycle; breaths: Cycle } | null = null;
  private view: View | null = null;
  private frozen: Beat | null = null;
  /** Milliseconds the current freeze still holds. */
  private hold = 0;
  private raf = 0;
  private last = 0;
  private readonly narrow = window.matchMedia("(max-width: 900px)");

  // Parts of the page the player writes to while a film runs.
  private readonly hud: HTMLElement;
  private readonly marks: SVGSVGElement;
  private readonly prop: SVGGElement;
  private readonly lines: SVGGElement;
  private readonly labels = h("div", { class: "film-labels" });
  private readonly badge = h("div", { class: "film-badge" });
  private readonly dock = h("div", { class: "film-dock" });
  private readonly say = h("div", { class: "film-say", "aria-live": "polite" });
  private readonly ddx = h("section", { class: "film-ddx" });
  private readonly playBtn = h("button", { type: "button", class: "film-play", onclick: () => this.playPause() });
  private readonly bar = h("input", { type: "range", min: "0", step: "0.01", oninput: () => this.seek(Number(this.bar.value)) });
  private readonly track = h("div", { class: "film-track" });
  private readonly speedBtn = h("button", { type: "button", class: "film-speed", onclick: () => this.nextSpeed() });
  private readonly debrief = h("div", { class: "film-debrief" });
  private captionShown: Text | null | undefined;
  private ddxShown = "";

  constructor(
    private readonly host: FilmHost,
    private readonly stage: HTMLElement,
    private readonly panel: HTMLElement,
  ) {
    this.marks = svgEl("svg", { class: "film-marks", "aria-hidden": "true" }) as SVGSVGElement;
    this.prop = svgEl("g", {}) as SVGGElement;
    this.lines = svgEl("g", {}) as SVGGElement;
    this.marks.append(this.prop, this.lines);
    this.dock.append(this.say, h("div", { class: "film-controls" }, this.playBtn, h("div", { class: "film-seek" }, this.track, this.bar), this.speedBtn));
    this.hud = h("div", { class: "film-hud", hidden: true });
    this.hud.append(this.marks, this.labels, this.badge, this.dock);
    stage.append(this.hud);
    this.narrow.addEventListener("change", () => this.placeDdx());
    window.addEventListener("pagehide", () => {
      if (this.film) host.store.set(PLACE_KEY, JSON.stringify([this.film.id, this.frozen ? this.t - 0.2 : this.t]));
    });
  }

  get caseId(): string | null {
    return this.film?.id ?? null;
  }

  private tx(t: Text): string {
    return t[this.host.locale()];
  }

  // ======================= opening and closing =======================

  /** Show the list of films, or go straight to one. */
  open(id: string | null = null): void {
    const film = CASES.find((c) => c.id === id);
    if (film) this.start(film);
    else this.showList();
  }

  /** Put the body back as it was. */
  close(): void {
    this.stop();
    this.panel.textContent = "";
  }

  private stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.film = null;
    this.scene = null;
    this.hud.hidden = true;
    const r = this.host.renderer;
    r.fx = null;
    if (this.before) {
      const { camera, style, xray, gain, clip } = this.before;
      this.before = null;
      r.style = style;
      r.xray = xray;
      r.filmGain = gain;
      Object.assign(r.clip, clip);
      r.jump(camera);
      this.stage.classList.toggle("film", style === "film");
      this.host.showLayers();
    }
    r.requestRender();
  }

  /** The language changed, or a new body was loaded. */
  refresh(): void {
    if (!this.film) {
      this.showList();
      return;
    }
    this.captionShown = undefined;
    this.ddxShown = "";
    this.buildPanel();
    this.buildTrack();
    this.renderPhase();
    this.draw();
  }

  /** The films as cards, for the list here and the one in the sidebar. */
  private cards(pick: (id: string) => void): HTMLElement[] {
    const done = this.doneList();
    return [
      h("p", { class: "film-lead" }, this.tx(UI.lead)),
      ...(["procedure", "diagnosis"] as const).flatMap((group) => [
        h("h3", { class: "film-group" }, this.tx(UI[group])),
        h(
        "ul",
        { class: "film-cards" },
        ...CASES.filter((c) => c.group === group).map((c) =>
          h(
            "li",
            {},
            h(
              "button",
              { type: "button", onclick: () => pick(c.id) },
              h("b", {}, this.tx(c.title)),
              h("span", {}, this.tx(c.teaser)),
              h("small", {}, this.tx(UI.length).replace("{s}", String(stepsOf(c).length)).replace("{n}", String(Math.round(c.end / PACE))), done.includes(c.id) ? ` · ${this.tx(UI.watched)}` : ""),
            ),
          ),
        ),
        ),
      ]),
      h("p", { class: "note" }, this.tx(UI.simulated)),
    ];
  }

  /** Fill the sidebar's list. */
  renderMenu(into: HTMLElement, pick: (id: string) => void): void {
    into.replaceChildren(...this.cards(pick));
  }

  private showList(): void {
    this.stop();
    this.panel.replaceChildren(...this.cards((id) => this.open(id)), this.sourceList(UI.method, METHOD_SOURCES));
    this.host.changed();
  }

  private doneList(): string[] {
    try {
      const v: unknown = JSON.parse(this.host.store.get(DONE_KEY) ?? "[]");
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  }

  private start(film: FilmCase): void {
    const body = this.host.body();
    if (!body) {
      this.panel.replaceChildren(h("p", { class: "note" }, this.tx(UI.noBody)));
      return;
    }
    const r = this.host.renderer;
    this.before ??= {
      camera: { ...r.goal, target: [...r.goal.target] },
      style: r.style,
      xray: r.xray,
      gain: r.filmGain,
      clip: { on: r.clip.on, plane: [...r.clip.plane] },
    };
    this.film = film;
    this.scene = new Scene(body.atlas, body.geometry, film);
    r.selected.fill(0);
    r.visible.set(this.scene.visible);
    r.fx = this.scene.fx;
    r.xray = false;
    r.filmGain = 0.5; // bones step back so the organs of the lesson stand out
    this.stage.classList.add("film");
    this.hud.hidden = false;
    this.steps = stepsOf(film);
    this.hist = { beats: new Cycle(film.beats, "hr", film.end), breaths: new Cycle(film.beats, "rr", film.end) };
    this.bar.max = String(film.end);
    this.view = null;
    this.captionShown = undefined;
    this.ddxShown = "";
    this.debrief.textContent = "";
    this.buildPanel();
    this.buildTrack();
    const place = this.takePlace(film);
    this.t = place;
    this.frozen = null;
    this.setPhase(place > 0 ? "paused" : "playing");
    this.draw();
    this.last = 0;
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(this.tick);
    this.host.changed();
  }

  /** Where this film was left by a reload; used once. */
  private takePlace(film: FilmCase): number {
    try {
      const v: unknown = JSON.parse(this.host.store.get(PLACE_KEY) ?? "null");
      this.host.store.set(PLACE_KEY, "null");
      if (Array.isArray(v) && v[0] === film.id && typeof v[1] === "number" && v[1] > 0 && v[1] < film.end) return v[1];
    } catch {
      /* damaged: start at the beginning */
    }
    return 0;
  }

  // ======================= time =======================

  private readonly tick = (now: number): void => {
    this.raf = requestAnimationFrame(this.tick);
    if (!this.last) this.last = now;
    const ms = now - this.last;
    if (ms < FRAME_MS - 2) return;
    this.last = now;
    // Nothing should run on behind a dialog, and a tab coming back must not jump ahead.
    if (document.querySelector("dialog[open]")) return;
    const dt = Math.min(ms, 120) / 1000;
    if (this.phase === "playing") this.advance(dt * this.speed * PACE);
    else if (this.phase === "freeze") {
      this.hold -= ms * this.speed;
      if (this.hold > 0) return;
      this.toggle();
    } else return;
    this.draw();
  };

  private advance(dt: number): void {
    const film = this.film!;
    const to = Math.min(film.end, this.t + dt);
    const stop = nextFreeze(film.beats, this.t, to);
    this.t = stop ? stop.t : to;
    if (stop) {
      this.frozen = stop;
      const { marks, note } = stop.freeze!;
      this.hold = readingTime([note, ...marks.map((m) => m.text)].reduce((n, x) => n + this.tx(x).length, 0));
      this.setPhase("freeze");
    } else if (to >= film.end) this.setPhase("end");
  }

  private seek(t: number, play = this.phase === "playing" || this.phase === "freeze"): void {
    const film = this.film;
    if (!film) return;
    this.t = Math.max(0, Math.min(film.end, t));
    this.frozen = null;
    this.setPhase(this.t >= film.end ? "end" : play ? "playing" : "paused");
    this.draw();
  }

  /** Go on from wherever the film stands, or pause it. */
  toggle(): void {
    if (!this.film) return;
    if (this.phase === "playing") this.setPhase("paused");
    else {
      if (this.phase === "end") this.t = 0;
      this.frozen = null;
      this.setPhase("playing");
    }
    this.draw();
  }

  /** The play button and the space bar: during a freeze they stop the clock instead of skipping the labels. */
  private playPause(): void {
    if (this.phase === "freeze") this.setPhase("held");
    else this.toggle();
  }

  private nextSpeed(): void {
    this.speed = SPEEDS[(SPEEDS.indexOf(this.speed) + 1) % SPEEDS.length];
    this.showSpeed();
  }
  private showSpeed(): void {
    this.speedBtn.textContent = `${this.speed.toLocaleString(this.host.locale() === "vi" ? "vi-VN" : "en-US")}×`;
    this.speedBtn.title = this.tx(UI.speed);
    this.speedBtn.setAttribute("aria-label", `${this.tx(UI.speed)} ${this.speedBtn.textContent}`);
  }

  /** A key pressed in film mode. Returns whether it was used. */
  key(e: KeyboardEvent): boolean {
    if (e.key === "Escape") {
      if (this.film) this.showList();
      else this.host.leave();
      return true;
    }
    if (!this.film) return false;
    if (e.key === " " && !(e.target as HTMLElement).closest("button, a, summary, input")) {
      this.playPause();
      return true;
    }
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      if ((e.target as HTMLElement).closest('[role="separator"]')) return false;
      this.seek(this.t + (e.key === "ArrowLeft" ? -5 : 5));
      return true;
    }
    return false;
  }

  // ======================= what each stop shows =======================

  private setPhase(p: Phase): void {
    this.phase = p;
    if (p === "end") {
      const done = this.doneList();
      if (!done.includes(this.film!.id)) this.host.store.set(DONE_KEY, JSON.stringify([...done, this.film!.id]));
    }
    this.renderPhase();
  }

  private renderPhase(): void {
    const p = this.phase;
    this.hud.dataset.phase = p;
    const running = p === "playing" || p === "freeze";
    this.playBtn.innerHTML = running
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12.5-7.5z"/></svg>';
    this.playBtn.title = this.tx(running ? UI.pause : UI.play);
    this.playBtn.setAttribute("aria-label", this.playBtn.title);
    this.showSpeed();
    this.bar.setAttribute("aria-label", this.tx(UI.seek));
    this.captionShown = undefined;
    this.labels.textContent = "";
    this.lines.textContent = "";

    const button = (t: Text): HTMLButtonElement => h("button", { type: "button", class: "film-go", onclick: () => this.toggle() }, this.tx(t));
    if (this.frozen?.freeze) {
      const { marks, note } = this.frozen.freeze;
      this.say.replaceChildren(h("p", {}, this.tx(note)), button(UI.go));
      marks.forEach((m, i) => this.labels.append(h("div", { class: "film-label" }, h("i", {}, String(i + 1)), this.tx(m.text))));
    } else if (p === "end") this.say.replaceChildren(h("p", {}, this.tx(UI.done)), button(UI.again));
  }

  private choiceList(q: Question, answered: number, pick: (i: number) => void): HTMLElement {
    return h(
      "div",
      { class: "film-choices" },
      ...q.choices.map((c, i) => {
        const cls = answered < 0 ? "" : c.right ? "right" : i === answered ? "wrong" : "";
        return h("button", { type: "button", class: cls, disabled: answered >= 0, onclick: () => pick(i) }, this.tx(c.text));
      }),
    );
  }

  // ======================= side panel =======================

  private buildPanel(): void {
    const film = this.film!;
    this.current = -1;
    this.rows = this.steps.map((s, i) =>
      h(
        "li",
        {},
        h("button", { type: "button", class: "film-step", onclick: () => this.seek(s.start, true) }, h("i", {}, String(i + 1)), h("b", {}, this.tx(s.name))),
        h(
          "div",
          { class: "film-basis" },
          h("p", {}, h("strong", {}, `${this.tx(UI.basis)}: `), this.tx(s.basis)),
          h("p", { class: "film-from" }, ...s.from.map((id) => h("a", { href: SOURCES[id].url, target: "_blank", rel: "noopener" }, SOURCES[id].title))),
        ),
      ),
    );
    this.renderDebrief();
    this.panel.replaceChildren(
      h("div", { class: "film-head" }, h("button", { type: "button", class: "text-btn", onclick: () => this.showList() }, `‹ ${this.tx(UI.list)}`), h("h2", {}, this.tx(film.title))),
      h("section", { class: "film-steps" }, h("h3", {}, this.tx(UI.steps)), h("ol", {}, ...this.rows)),
      this.debrief,
      this.sourceList(UI.sources, sourcesOf(film).map((id) => SOURCES[id])),
      h("p", { class: "note" }, this.tx(UI.simulated)),
    );
    this.placeDdx();
  }

  /** Mark the step on screen in the list and on the seek bar, and keep it in sight. */
  private markStep(): void {
    const i = stepIndex(this.steps, this.t);
    if (i === this.current) return;
    const first = this.current < 0;
    this.current = i;
    [...this.rows, ...this.track.children].forEach((n, k) => {
      const on = k % this.steps.length === i;
      n.classList.toggle("on", on);
      if (on) n.setAttribute("aria-current", "step");
      else n.removeAttribute("aria-current");
    });
    // The heading stays readable at the start; afterwards the list follows the film.
    if (first && i === 0) return;
    const smooth = !first && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const show = (): void => this.rows[i]?.scrollIntoView({ block: "nearest", behavior: smooth ? "smooth" : "auto" });
    // After a reload the page still puts its own scroll position back in this frame.
    if (first) window.setTimeout(show, 100);
    else show();
  }

  /** The differential sits in a corner of the picture; on a phone there is no room, so it joins the panel. */
  private placeDdx(): void {
    if (!this.film) return;
    if (!this.film.ddx) this.ddx.remove();
    else if (this.narrow.matches) this.panel.querySelector(".film-head")?.after(this.ddx);
    else this.hud.append(this.ddx);
  }

  private sourceList(title: Text, list: Source[]): HTMLElement {
    return h("section", { class: "film-sources" }, h("h3", {}, this.tx(title)), h("ul", {}, ...list.map((s) => h("li", {}, h("a", { href: s.url, target: "_blank", rel: "noopener" }, s.title)))));
  }

  private renderDebrief(): void {
    const film = this.film!;
    const atlas = this.host.body()?.atlas;
    const recall = film.recall.map((q) => {
      const box = h("div", { class: "film-recall" });
      const show = (answered: number): void => {
        const c = q.choices[answered];
        box.replaceChildren(h("p", { class: "film-ask" }, this.tx(q.ask)), this.choiceList(q, answered, show), ...(c ? [h("p", { class: `film-feedback ${c.right ? "right" : "wrong"}`, role: "status" }, this.tx(c.feedback))] : []));
      };
      show(-1);
      return box;
    });
    const chips = film.explore
      .map((k) => (atlas ? conceptFor(atlas, k) : -1))
      .filter((ci) => ci >= 0)
      .map((ci) => h("button", { type: "button", class: "chip", onclick: () => this.host.explore(ci) }, (this.host.locale() === "vi" && atlas!.viDisplayName(ci)) || atlas!.displayName(ci)));
    const next = CASES[(CASES.indexOf(film) + 1) % CASES.length];
    this.debrief.replaceChildren(
      h("h3", {}, this.tx(UI.points)),
      h("ol", {}, ...film.points.map((p) => h("li", {}, this.tx(p)))),
      film.caution ? h("p", { class: "film-caution" }, this.tx(film.caution)) : "",
      h("h3", {}, this.tx(UI.recall)),
      ...recall,
      h("h3", {}, this.tx(UI.explore)),
      h("div", { class: "chips" }, ...chips),
      h("button", { type: "button", class: "film-go", onclick: () => this.open(next.id) }, `${this.tx(UI.next)}: ${this.tx(next.title)}`),
    );
  }

  private buildTrack(): void {
    const { end } = this.film!;
    this.current = -1;
    this.track.replaceChildren(...this.steps.map((s, i) => h("span", { style: `width:${((s.end - s.start) / end) * 100}%`, title: this.tx(s.name) }, String(i + 1))));
  }

  // ======================= drawing =======================

  private numbersNow(t: number): Record<NumKey, number> {
    const out = {} as Record<NumKey, number>;
    for (const k of NUM_KEYS) out[k] = numAt(this.film!.beats, k, t);
    return out;
  }

  private draw(): void {
    const film = this.film;
    const scene = this.scene;
    const hist = this.hist;
    if (!film || !scene || !hist) return;
    const { t } = this;
    const { beats } = film;
    const r = this.host.renderer;
    const num = this.numbersNow(t);
    // The film runs faster than the clock; the heart and the breathing keep their real rate.
    const heartbeats = hist.beats.at(t) / PACE;
    scene.update({ num, ecg: stepAt(beats, "ecg", t) ?? "sinus", glow: stepAt(beats, "glow", t) ?? [], beats: heartbeats, breaths: hist.breaths.at(t) / PACE, t });
    r.flowFrom = [...scene.heartCentre(), heartbeats];
    this.moveCamera(stepAt(beats, "view", t) ?? null);
    r.requestRender();
    if (film.ddx) this.drawDdx(film.ddx, ddxAt(film, t));
    this.drawText(stepAt(beats, "caption", t) ?? null);
    this.bar.value = String(t);
    this.markStep();
  }

  private moveCamera(v: View | null): void {
    if (!v || v === this.view || !this.scene) return;
    const first = this.view === null;
    this.view = v;
    const at = this.scene.place(v.at);
    if (!at) return;
    const r = this.host.renderer;
    const aspect = this.stage.clientWidth / Math.max(1, this.stage.clientHeight);
    const dist = (v.h / (2 * Math.tan(r.camera.fov / 2))) * Math.max(1, 0.9 / aspect);
    // The caption covers the bottom of the picture: aim a little lower so the subject sits above it.
    const target: Vec3 = v.pitch < 0.8 ? [at[0], at[1] - v.h * 0.09, at[2]] : [at[0], at[1], at[2] - v.h * 0.18];
    const goal: Camera = { yaw: v.yaw, pitch: v.pitch, dist, target, fov: r.camera.fov };
    const cut = v.cutAbove && this.scene.place(v.cutAbove);
    const solid = Boolean(cut) || v.solid === true;
    const switched = (r.style === "solid") !== solid;
    r.clip.on = Boolean(cut);
    if (cut) r.clip.plane = [0, 1, 0, -cut[1]];
    // Looking down the throat needs surfaces, not a see-through radiograph.
    r.style = solid ? "solid" : "film";
    r.background = [0.03, 0.045, 0.065];
    r.visible.set(solid ? this.scene.bare : this.scene.visible);
    this.stage.classList.toggle("film", !solid);
    if (first || switched) r.jump(goal);
    else r.animateTo(goal, 700);
  }

  private drawDdx(list: NonNullable<FilmCase["ddx"]>, state: Record<string, DdxState>): void {
    const key = JSON.stringify(state);
    if (key === this.ddxShown) return;
    this.ddxShown = key;
    this.ddx.replaceChildren(
      h("h3", {}, this.tx(UI.ddx)),
      h("ul", {}, ...list.map((d) => h("li", { class: state[d.id] }, h("span", {}, this.tx(d.name)), h("small", {}, this.tx(UI[state[d.id]]))))),
    );
  }

  private drawText(caption: Text | null): void {
    const p = this.phase;
    if ((p === "playing" || p === "paused") && caption !== this.captionShown) {
      this.captionShown = caption;
      this.say.replaceChildren(h("p", {}, caption ? this.tx(caption) : ""));
    }
    const pov = this.view?.pov ? this.tx(UI.pov) : "";
    const i = stepIndex(this.steps, this.t);
    const count = this.tx(UI.step).replace("{i}", String(i + 1)).replace("{n}", String(this.steps.length));
    const text = [`${count}: ${this.tx(this.steps[i].name)}`, pov].filter(Boolean).join(" · ");
    if (this.badge.textContent !== text) this.badge.textContent = text;
    this.hud.classList.toggle("pov", Boolean(pov));
  }

  /** After every 3D frame: instruments and labels follow the body, also while the user turns it. */
  overlay(): void {
    const scene = this.scene;
    if (!scene || !this.film) return;
    const r = this.host.renderer;
    const w = this.stage.clientWidth;
    const ht = this.stage.clientHeight;
    this.marks.setAttribute("viewBox", `0 0 ${w} ${ht}`);

    // The side letters sit beside the caption box, or in a strip above it when it fills the width.
    const beside = this.dock.offsetLeft >= SIDE_MARK.width;
    this.stage.style.setProperty("--side-mark-bottom", `${beside ? 14 : ht - this.dock.offsetTop + 6}px`);

    const from = beatAt(this.film.beats, "prop", this.t);
    const kind = from?.prop ?? "none";
    const path = typeof kind === "object" ? kind.path.map((a) => scene.place(a)).filter((p): p is Vec3 => p !== null) : kind === "none" ? [] : kind === "needle" ? scene.needle(0.07, 0.025) : scene.needle(0.12, 0.05);
    const in3d = path.map((p) => r.project(p)).filter((p): p is [number, number] => p !== null);
    const slide = typeof kind === "object" ? kind.slide : 2;
    const pts = from && slide ? partOf(in3d, (this.t - from.t) / slide) : in3d;
    this.prop.textContent = "";
    const perMetre = ht / (2 * r.camera.dist * Math.tan(r.camera.fov / 2));
    if (pts.length > 1) {
      const name = typeof kind === "object" ? kind.kind : kind;
      const width = Math.max(2, perMetre * (WIDTH[name] ?? 0.009));
      const d = smooth(pts);
      this.prop.append(svgEl("path", { d, class: `prop ${name}`, "stroke-width": width + 2 }), svgEl("path", { d, class: "prop-core", "stroke-width": Math.max(1, width * 0.45) }));
    }

    const freeze = this.frozen?.freeze;
    if (!freeze) return;
    const boxes = [...this.labels.children] as HTMLElement[];
    const seen = freeze.marks.map((m, i) => {
      const at = scene.place(m.at);
      const p = at && r.project(at);
      boxes[i].hidden = !p;
      return p ? { x: p[0], y: p[1], height: boxes[i].offsetHeight, box: boxes[i] } : null;
    });
    const shown = seen.filter((s) => s !== null);
    const ddxBottom = this.narrow.matches || !this.film.ddx ? 56 : this.ddx.offsetTop + this.ddx.offsetHeight + 12;
    const placed = layoutLabels(shown, w, { left: ddxBottom, right: 56 }, this.dock.offsetTop - 10 - (beside ? 0 : SIDE_MARK.height));
    this.lines.textContent = "";
    placed.forEach((l, i) => {
      const { box, height } = shown[i];
      box.style.top = `${l.top}px`;
      box.dataset.side = l.side;
      const x0 = l.side === "left" ? box.offsetLeft + box.offsetWidth : box.offsetLeft;
      this.lines.append(svgEl("path", { d: `M${x0} ${l.top + height / 2}L${l.x} ${l.y}` }), svgEl("circle", { cx: l.x, cy: l.y, r: 5 }));
    });
  }
}

/** Room for one side letter (see .om in atlas.css), px. */
const SIDE_MARK = { width: 62, height: 36 };

/** A smooth curve through screen points. */
function smooth(p: [number, number][]): string {
  let d = `M${p[0][0]} ${p[0][1]}`;
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i - 1] ?? p[i];
    const b = p[i];
    const c = p[i + 1];
    const e = p[i + 2] ?? c;
    d += `C${b[0] + (c[0] - a[0]) / 6} ${b[1] + (c[1] - a[1]) / 6} ${c[0] - (e[0] - b[0]) / 6} ${c[1] - (e[1] - b[1]) / 6} ${c[0]} ${c[1]}`;
  }
  return d;
}
