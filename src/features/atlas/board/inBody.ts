/**
 * From a board into the body: the structures picked (or all that lie on the board) in their own places, in blue,
 * with the rest of the body seen through; and a small picture of the same for the right panel.
 */

import { $, el } from "../app/dom";
import { saveSession } from "../app/sessionStore";
import { state, tr } from "../app/state";
import { HIDDEN_BY_DEFAULT } from "../data/model";
import { icon } from "../practice/icons";
import { syncProps } from "../practice/props";
import { setTool } from "../practice/tools";
import { applyVisibility } from "../ui/layers";
import { quiz } from "../ui/quiz";
import { frameWithContext } from "../viewer/selection";
import { updateSlideRange } from "../viewer/stageNav";
import { board, itemName, items, pick, pickedOrgans, resumeBoard, shape, suspendBoard, tints } from "./board";
import type { OrganItem } from "./model";
import { drawnAt, outline, type Shape } from "./shape";

/** What there is to show: the body as a whole has no place in itself. */
export function organsForBody(): OrganItem[] {
  const picked = pickedOrgans();
  const list = picked.length ? picked : items().filter((i): i is OrganItem => i.kind === "organ" && !i.hidden);
  return list.filter((i) => i.concept !== "body" && shape(i));
}

/** Its meshes, without the parts put away. */
function meshesOf(it: OrganItem): number[] {
  const off = new Set(it.off);
  return shape(it)!.els.filter((e) => !off.has(state.atlas!.elements[e].k));
}

interface Tag {
  node: HTMLElement;
  at: [number, number, number];
}
let tags: Tag[] = [];

export function showInBody(): void {
  if (!board.data || board.inBody || !state.atlas || !organsForBody().length) return;
  setTool("select");
  saveSession();
  suspendBoard();
  board.inBody = true;
  $("#app").dataset.inbody = "";
  // From the whole body in to the place, so that one sees where it is.
  state.renderer.frame(state.atlas.index.bbox, false, true, { yaw: 0, pitch: 0.05 });
  paintInBody();
  syncProps();
  syncBodyBar();
  $("#viewport").focus({ preventScroll: true });
}

/** Take the body off the stage again, without yet laying the board out. */
export function clearInBody(): void {
  if (!board.inBody) return;
  board.inBody = false;
  delete $("#app").dataset.inbody;
  tags = [];
  $("#bodyTags").textContent = "";
  $("#hoverTip").hidden = true;
  state.renderer.selected.fill(0);
  state.renderer.xray = quiz.userXray;
  applyVisibility();
}

export function backToBoard(): void {
  if (!board.inBody) return;
  resumeBoard(); // this clears the body away
  syncProps();
  $("#boardLayer").focus({ preventScroll: true });
}

export const toggleInBody = (): void => (board.inBody ? backToBoard() : showInBody());

/** Show what is picked now; `frame`: go there. */
export function paintInBody(frame = true): void {
  const a = state.atlas;
  if (!a || !board.inBody) return;
  const list = organsForBody();
  if (!list.length) {
    backToBoard();
    return;
  }
  const r = state.renderer;
  const on = new Set(list.flatMap(meshesOf));
  a.elements.forEach((e, i) => {
    r.selected[i] = on.has(i) ? 1 : 0;
    r.visible[i] = on.has(i) || !HIDDEN_BY_DEFAULT.has(e.t) ? 1 : 0;
  });
  r.xray = true;
  r.clip.on = false;
  updateSlideRange();
  const seen = new Set<string>();
  tags = [];
  for (const it of list) {
    const name = itemName(it);
    const b = a.bbox(meshesOf(it));
    if (!b || seen.has(name)) continue; // two of the same lie in one place
    seen.add(name);
    const node = el("button", { type: "button", class: "body-tag", title: name, onclick: () => pick([it.id]) }, el("span", { text: name }));
    tags.push({ node, at: [(b[0] + b[3]) / 2, b[4], (b[2] + b[5]) / 2] });
  }
  $("#bodyTags").replaceChildren(...tags.map((t) => t.node));
  if (frame) frameInBody();
  r.requestRender();
}

export function frameInBody(): void {
  const els = [...new Set(organsForBody().flatMap(meshesOf))];
  if (els.length) frameWithContext(els, 1.9);
}

const STEM = 16;
/** Where the names are now; one that would cover another stands higher. */
export function placeTags(): { text: string; x: number; y: number; stem: number }[] {
  const stage = $("#stage");
  const taken: { l: number; r: number; t: number; b: number }[] = [];
  const out: { text: string; x: number; y: number; stem: number }[] = [];
  const at = tags.map((t) => ({ t, p: state.renderer.project(t.at) })).sort((a, b) => (b.p?.[1] ?? 0) - (a.p?.[1] ?? 0));
  for (const { t, p } of at) {
    const text = t.node.textContent!;
    t.node.hidden = !p || p[0] < 0 || p[1] < 0 || p[0] > stage.clientWidth || p[1] > stage.clientHeight;
    if (t.node.hidden) continue;
    const [x, y] = p!;
    const w = t.node.offsetWidth / 2 + 3;
    let stem = STEM;
    const box = (): (typeof taken)[0] => ({ l: x - w, r: x + w, t: y - stem - 27, b: y - stem });
    const hit = (b: (typeof taken)[0]): boolean => taken.some((o) => o.l < b.r && b.l < o.r && o.t < b.b && b.t < o.b);
    while (stem < 260 && hit(box())) stem += 9;
    taken.push(box());
    t.node.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
    t.node.style.setProperty("--stem", `${stem}px`);
    t.node.style.zIndex = String(Math.max(0, Math.round(y - stem))); // a line passes behind the names below its own
    out.push({ text, x, y, stem });
  }
  return out;
}

/** Called with every picture. */
export function syncInBody(): void {
  if (board.inBody) placeTags();
}

/** The names on a saved picture; `k`: its pixels for one on screen. */
export function paintTags(ctx: CanvasRenderingContext2D, k: number, face: string, ink: string, ground: string): void {
  if (!board.inBody) return;
  ctx.save();
  ctx.fillStyle = ctx.strokeStyle = ink;
  ctx.lineWidth = k;
  ctx.font = `600 ${Math.round(13 * k)}px ${face}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const at = placeTags();
  for (const { x, y, stem } of at) {
    ctx.beginPath();
    ctx.moveTo(x * k, y * k);
    ctx.lineTo(x * k, (y - stem) * k);
    ctx.stroke();
  }
  ctx.strokeStyle = ground; // the lines stop short of the letters
  ctx.lineWidth = 4 * k;
  ctx.lineJoin = "round";
  for (const { text, x, y, stem } of at) {
    ctx.strokeText(text, x * k, (y - stem - 12) * k);
    ctx.fillText(text, x * k, (y - stem - 12) * k);
  }
  ctx.restore();
}

// ---- the switch over the stage ----

/** On the board, or in the body: there as soon as something lies on the board. */
export function syncBodyBar(): void {
  const bar = $("#bodyBar");
  const list = board.data && (board.on || board.inBody) ? organsForBody() : [];
  bar.hidden = !list.length;
  const { inBody } = board;
  const name = !inBody ? "" : list.length === 1 ? itemName(list[0]) : tr("board.picked", { n: list.length });
  const key = `${state.locale} ${inBody} ${name}`;
  if (bar.dataset.of === key) return;
  bar.dataset.of = key;
  const b = (on: boolean, text: string, run: () => void, title = text): HTMLElement => el("button", { type: "button", class: on ? "on" : "", "aria-pressed": String(on), title, text, onclick: run });
  bar.replaceChildren(
    ...(name ? [el("b", { title: name, text: name })] : []),
    el("div", { class: "seg", role: "group", "aria-label": tr("body.where") }, [
      b(!inBody, tr("body.onBoard"), backToBoard),
      b(inBody, tr("bp.inBody"), showInBody, `${tr("bp.inBody")} (B)`),
    ]),
  );
}

// ---- the picture in the right panel ----

const W = 640;
const H = 400;
const SIDE = 170; // for the whole body, beside the place itself
const pictures = new Map<string, HTMLCanvasElement>();
let pale: { atlas: unknown; skin: Shape; bones: Shape } | null = null;

/** Where these lie, from the front: the place itself, and the whole body beside it. */
function draw(list: readonly OrganItem[], to: HTMLCanvasElement): boolean {
  const a = state.atlas!;
  const geo = state.loaded!.geometry;
  if (pale?.atlas !== a) {
    const of = (...layers: string[]): Shape => outline(a, geo, a.elements.flatMap((e, i) => (layers.includes(e.t) ? [i] : [])));
    pale = { atlas: a, skin: of("skin"), bones: of("bone", "cartilage") };
  }
  const { skin, bones } = pale;
  const own = outline(a, geo, [...new Set(list.flatMap(meshesOf))]);
  const all = a.index.bbox;
  const half = (all[4] - all[1]) / 2;
  const dark = state.renderer.background[0] < 0.5;
  const ctx = to.getContext("2d")!;
  const paint = (w: number, x: number, center: readonly number[], r: number, blue: boolean): boolean => {
    const scale = H / (2 * r);
    const view = { x: center[0] * scale, y: -center[1] * scale, zoom: 1 };
    const place = (s: Shape): { mvp: Float32Array; eye: number[] } => drawnAt(s, { x: s.center[0] * scale, y: -s.center[1] * scale, roll: 0, scale, yaw: 0, pitch: 0 }, view, w, H);
    const data = state.renderer.snapshot(
      [
        { els: bones.els, ...place(bones), alpha: 1, ghost: dark ? 0.3 : 0.5, color: null, tints: new Map() },
        { els: skin.els, ...place(skin), alpha: 1, ghost: dark ? 0.14 : 0.24, color: [0.85, 0.74, 0.63], tints: new Map() },
        { els: own.els, ...place(own), alpha: 1, color: blue ? [0, 0.48, 1] : null, tints: tints() },
      ],
      w,
      H,
      state.renderer.background,
    );
    if (data) ctx.putImageData(data, x, 0);
    return data !== null;
  };
  const middle = [(all[0] + all[3]) / 2, (all[1] + all[4]) / 2];
  const r = Math.max(own.reach * 1.35, half * 0.17);
  const whole = r > half * 0.75; // too large for a closer look
  if (whole) return paint(W, 0, middle, half * 1.05, false);
  return paint(W - SIDE, 0, own.center, r, false) && paint(SIDE, W - SIDE, middle, half * 1.06, true);
}

/** The picture, drawn when the panel is there; a press shows it large. */
export function bodyPicture(): HTMLElement | null {
  const list = organsForBody();
  if (!list.length || !state.loaded) return null;
  const key = JSON.stringify([state.loaded.source.id, state.renderer.background, list.map((i) => [i.concept, i.meshes, i.off])]);
  let canvas = pictures.get(key);
  if (!canvas) {
    const fresh = el("canvas", { width: String(W), height: String(H), "aria-hidden": "true" });
    canvas = fresh;
    requestAnimationFrame(() => {
      if (!fresh.isConnected || !state.atlas || !draw(list, fresh)) return;
      pictures.set(key, fresh);
      if (pictures.size > 24) pictures.delete(pictures.keys().next().value!);
    });
  }
  const b = el("button", { type: "button", class: "body-pic", title: `${tr("body.see")} (B)`, "aria-label": tr("body.see"), onclick: showInBody }, canvas);
  b.appendChild(el("i", { html: icon("inBody") }));
  return b;
}
