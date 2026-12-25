/** What works around the model while a file is open: toolbar, keys, right-click menu, sharing, presenting. */

import { $, $$, el } from "../app/dom";
import { state, tr } from "../app/state";
import { type MenuAt, openMenu } from "../ui/menu";
import { nameOf } from "../ui/names";
import { toggleSideMini, isSideMini } from "../ui/sidebar";
import { toast } from "../ui/toast";
import { hideSelection, isolateSelection } from "../viewer/isolation";
import { saveImage } from "../viewer/saveImage";
import { focusSelection, select } from "../viewer/selection";
import { planOf, toggleSplit } from "../viewer/splitMode";
import { backToStart } from "../viewer/startView";
import { resetAll } from "../viewer/viewStyle";
import { zoomTo, zoomToFit } from "../viewer/zoom";
import { createFromView, goHome, presenting, redo, setPresenting, turnPage, undo } from "./controller";
import { download } from "./disk";
import { bindHome, homeKey } from "./home";
import { icon, type IconName } from "./icons";
import { closeNote, deleteMark, labelStructure, noteOpen, selectedMark, selectMark } from "./marks";
import { activePage } from "./model";
import { documentMenu, renameOpenFile } from "./panel";
import { currentLook, setLook } from "./props";
import { holdHand, setTool, tool } from "./tools";

const LOOKS = [["basic", "body", "vm.basic"], ["xray", "xray", "tool.xray"], ["film", "film", "tool.film"]] as const;

/** The bar under the model, in the interface language. */
export function renderToolbar(): void {
  const bar = $("#fileTools");
  bar.textContent = "";
  bar.setAttribute("aria-label", tr("practice.tools"));
  const button = (ic: IconName, title: string, attrs: Record<string, string>, run: (b: HTMLElement) => void): HTMLElement => {
    const b = el("button", { type: "button", title, "aria-label": title, html: icon(ic), ...attrs });
    b.addEventListener("click", () => run(b));
    return b;
  };
  const drop = (title: string, open: (b: HTMLElement) => void): HTMLElement => button("caret", title, { class: "tool-drop", "aria-haspopup": "menu" }, open);
  const pressed = (t: "label" | "note"): void => setTool(tool === t ? "select" : t);
  const looks = el("div", { class: "tool-seg", role: "group", "aria-label": tr("vm.title") });
  for (const [look, ic, key] of LOOKS) looks.appendChild(button(ic, tr(key), { "data-look": look }, () => setLook(look)));
  bar.append(
    el("div", { class: "tool-pair" }, [
      button("select", `${tr("practice.toolSelect")} (V)`, { id: "toolMove", "data-tool-set": "select" }, () => setTool("select")),
      drop(tr("practice.toolSelect"), (b) =>
        openMenu(b, [
          { label: tr("practice.toolSelect"), keys: "V", checked: tool === "select", run: () => setTool("select") },
          { label: tr("practice.toolHand"), keys: tr("practice.space"), checked: tool === "hand", run: () => setTool("hand") },
        ]),
      ),
    ]),
    button("label", `${tr("practice.toolLabel")} (T)`, { "data-tool-set": "label" }, () => pressed("label")),
    button("note", `${tr("practice.toolNote")} (C)`, { "data-tool-set": "note" }, () => pressed("note")),
    el("hr"),
    button("isolate", tr("insp.isolateTitle"), { id: "toolIsolate" }, () => (state.selection < 0 && !state.isolateSnap ? toast(tr("practice.pickFirst")) : isolateSelection())),
    button("eyeOff", tr("insp.hideTitle"), { id: "toolHide" }, () => (state.selection < 0 ? toast(tr("practice.pickFirst")) : hideSelection())),
    el("div", { class: "tool-pair" }, [
      button("view", tr("nav3d.fit"), {}, zoomToFit),
      drop(tr("view.group"), (b) =>
        openMenu(b, [
          ...(["front", "back", "left", "right"] as const).map((v, i) => ({ label: tr(`view.${v}Title`).replace(/ \(\d\)$/, ""), keys: String(i + 1), run: () => state.renderer.view(v) })),
          "-",
          { label: tr("help.reset"), keys: "A", run: resetAll },
        ]),
      ),
    ]),
    button("reset", `${tr("view.start")} (0)`, { id: "toolStart" }, backToStart),
    el("hr"),
    looks,
  );
  setTool(tool);
  syncToolbar();
}

export function syncToolbar(): void {
  const look = currentLook();
  for (const b of $$("#fileTools [data-look]")) {
    b.classList.toggle("on", b.dataset.look === look);
    b.setAttribute("aria-pressed", String(b.dataset.look === look));
  }
  $("#toolIsolate")?.classList.toggle("on", state.isolateSnap !== null);
}

// ---- right click on the model ----

/** What can be done with the structure under the pointer, or with the view. */
export function stageMenu(mesh: number, at: { x: number; y: number }): void {
  if (!state.atlas || state.mode !== "explore" || presenting) return;
  if (mesh < 0) {
    openMenu(at, [
      { label: tr("zoom.fit"), keys: "Shift+1", run: zoomToFit },
      { label: tr("help.reset"), keys: "A", run: resetAll },
      "-",
      { label: tr("practice.toggleUi"), keys: "Ctrl+\\", run: toggleUi },
      !state.file && { label: tr("practice.keepTitle"), run: createFromView },
      { label: tr("tool.shot"), run: saveImage },
    ]);
    return;
  }
  const ci = state.atlas.conceptOf(mesh);
  if (!state.split.open && !(state.selection >= 0 && state.atlas.concepts[state.selection].el.includes(mesh))) select(ci);
  const subject = state.selection >= 0 ? state.selection : ci;
  openMenu(at, [
    { label: tr("zoom.selection"), keys: "Shift+2", run: focusSelection },
    { label: tr(state.isolateSnap ? "insp.showAll" : "insp.isolate"), keys: "I", run: isolateSelection },
    planOf(subject) !== null && { label: tr(state.split.open ? "split.join" : "split.open"), keys: "L", run: toggleSplit },
    { label: tr("insp.hide"), keys: "H", run: hideSelection },
    "-",
    Boolean(state.file) && { label: tr("practice.labelIt", { name: nameOf(subject) }), run: () => labelStructure(subject) },
    Boolean(state.file) && { label: tr("practice.toolNote"), keys: "C", run: () => setTool("note") },
    "-",
    { label: tr("practice.copyLink"), run: () => copyLink(subject) },
  ]);
}

function copyLink(ci: number): void {
  const p = new URLSearchParams();
  if (state.loaded!.source.id !== "bp3d43-lite") p.set("atlas", state.loaded!.source.id);
  p.set("s", state.atlas!.concepts[ci].id);
  void navigator.clipboard.writeText(`${location.origin}${location.pathname}#${p}`).then(
    () => toast(tr("practice.linkCopied")),
    () => toast(tr("practice.linkFailed")),
  );
}

function shareMenu(at: MenuAt): void {
  const f = state.file;
  if (!f) {
    createFromView();
    return;
  }
  openMenu(
    at,
    [
      { label: tr("set.shotCard"), run: saveImage },
      { label: tr("practice.download"), run: () => download([f], f.name) },
      { label: tr("practice.copyLink"), disabled: state.selection < 0, run: () => copyLink(state.selection) },
    ],
    true,
  );
}

// ---- showing only the model ----

export function toggleUi(): void {
  const on = $("#app").classList.toggle("ui-hidden");
  if (!on && isSideMini()) toggleSideMini();
}

function present(on: boolean): void {
  if (on === presenting || (on && !state.file)) return;
  if (on && state.mode !== "explore") $("#modeExplore").click();
  setPresenting(on);
  $("#app").classList.toggle("presenting", on);
  $("#presentBar").hidden = !on;
  if (on) {
    void document.documentElement.requestFullscreen?.().catch(() => undefined);
    showPresented();
    $("#viewport").focus({ preventScroll: true });
  } else if (document.fullscreenElement) void document.exitFullscreen();
}

function showPresented(): void {
  const f = state.file;
  if (!f) return;
  const p = activePage(f);
  const n = f.pages.indexOf(p);
  $("#presentName").textContent = p.name;
  $("#presentCount").textContent = `${n + 1} / ${f.pages.length}`;
  $<HTMLButtonElement>("#presentPrev").disabled = n === 0;
  $<HTMLButtonElement>("#presentNext").disabled = n === f.pages.length - 1;
}

function turn(by: 1 | -1): void {
  if (turnPage(by, true)) showPresented();
}

// ---- keys ----

/** Keys of the files, before those of the atlas. True when the key was one of them. */
export function practiceKey(e: KeyboardEvent): boolean {
  if (state.mode === "home") return homeKey(e);
  const ctrl = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  if (presenting) {
    if (ctrl || e.altKey) return false;
    if (["ArrowRight", "ArrowDown", "PageDown", "Enter", " "].includes(e.key)) turn(1);
    else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(e.key)) turn(-1);
    else if (e.key === "Escape") present(false);
    else if (!["+", "-", "=", "_", "0", "1", "2", "3", "4"].includes(e.key)) return true; // the rest would change the page
    else return false;
    return true;
  }
  if (e.altKey) return false;
  if (ctrl) {
    if (e.code === "Backslash") toggleUi();
    else if (k === "0" && state.mode === "explore") zoomTo(100);
    else if (!state.file) return false;
    else if (k === "z") (e.shiftKey ? redo : undo)();
    else if (k === "y") redo();
    else if (k === "s") toast(tr("practice.autosaved"));
    else return false;
    return true;
  }
  if (state.mode !== "explore") return false;
  if (e.shiftKey && e.code === "Digit1") zoomToFit();
  else if (e.shiftKey && e.code === "Digit2") focusSelection();
  else if (!state.file) return false;
  else if (e.key === " ") {
    const at = document.activeElement;
    if (at && at !== document.body && at.id !== "viewport") return false; // space presses the button in focus
    holdHand(true);
  } else if (k === "v") setTool("select");
  else if (k === "t") setTool("label");
  else if (k === "c") setTool("note");
  else if (e.key === "Escape" && tool !== "select") setTool("select");
  else if (e.key === "Escape" && noteOpen()) closeNote();
  else if (e.key === "Escape" && selectedMark()) selectMark(null);
  else if ((e.key === "Delete" || e.key === "Backspace") && selectedMark()) deleteMark(selectedMark()!);
  else if (e.key === "PageDown") turnPage(1);
  else if (e.key === "PageUp") turnPage(-1);
  else if (e.key === "F2") renameOpenFile();
  else return false;
  return true;
}

export function bindPractice(): void {
  bindHome();
  renderToolbar();
  document.addEventListener("keyup", (e) => e.key === " " && holdHand(false));
  window.addEventListener("blur", () => holdHand(false));
  $(".brand").addEventListener("click", (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    goHome();
  });
  $("#docMenu").addEventListener("click", () => documentMenu($("#docMenu")));
  $("#docName").addEventListener("dblclick", renameOpenFile);
  $("#btnShare").addEventListener("click", () => shareMenu($("#btnShare")));
  $("#btnPresent").addEventListener("click", () => present(true));
  $("#chipShow").addEventListener("click", () => ($("#app").classList.contains("ui-hidden") ? toggleUi() : toggleSideMini()));
  $("#presentPrev").addEventListener("click", () => turn(-1));
  $("#presentNext").addEventListener("click", () => turn(1));
  $("#presentEnd").addEventListener("click", () => present(false));
  document.addEventListener("fullscreenchange", () => !document.fullscreenElement && present(false));
}
