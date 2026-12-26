/** What works around the model while a file is open: toolbar, keys, right-click menu, sharing, presenting. */

import { $, $$, el } from "../app/dom";
import { state, tr } from "../app/state";
import { type MenuAt, openMenu } from "../ui/menu";
import { nameOf } from "../ui/names";
import { toggleSideMini, isSideMini } from "../ui/sidebar";
import { toast, toastDone } from "../ui/toast";
import { hideSelection, isolateSelection } from "../viewer/isolation";
import { saveImage } from "../viewer/saveImage";
import {
  canPasteClone,
  clearAllClones,
  clearCloneSelection,
  cloneAt,
  cloneName,
  copiedStructureName,
  copyStructure,
  duplicateStructure,
  focusClone,
  inspectClone,
  pasteStructure,
  resetCloneRotation,
  resetCloneScale,
  scaleClone,
  selectClone,
  selectedCloneId,
  selectClones,
  stageClones,
} from "../viewer/clones";
import {
  anyPicked, canPasteSet, collapseStageSplitFrame, copySet, duplicateSet, focusFrame, focusPicked, groupPicked, pasteSet, removeFrame, removePicked, renameFrame, selectFrame, splitCard,
  splitParts, stageSplitFrameOf, stageSplitParts, takeOut, tidyFrame, ungroupFrame, ungroupPicked,
} from "../viewer/frames";
import { editStageFlowLabel, selectedStageFlowId } from "../viewer/stageFlows";
import { frameById, membersOf, picked } from "../viewer/stagePage";
import { focusSelection, select } from "../viewer/selection";
import { planOf, toggleSplit } from "../viewer/splitMode";
import { backToStart } from "../viewer/startView";
import { board, copyPicked, duplicatePicked, faceTo, fitBoard, fitPicked, hideItems, items, itemById, lockItems, nudge, orderPicked, paste, pick, pickAll, pickedItems, pickFlow, pickNext, removeFlow, removeItems, setTurning, setView, alignPicked } from "../board/board";
import { editBoardFlowLabel } from "../board/flows";
import { backToBoard, frameInBody, showInBody, syncBodyBar, toggleInBody } from "../board/inBody";
import { showNames } from "../board/menu";
import { canUnframe, fitFrame, frameThePicked, unframePicked } from "../board/frames";
import { editText, inspectItem } from "../board/overlay";
import { addOrganHere, syncShelf } from "../board/shelf";
import { openLibrary } from "../ui/sidebar";
import { resetAll } from "../viewer/viewStyle";
import { zoomStep, zoomTo, zoomToFit } from "../viewer/zoom";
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

/** The bar above the model, in the interface language. */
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
  const pressed = (t: "label" | "note" | "frame" | "flow"): void => setTool(tool === t ? "select" : t);
  const looks = el("div", { class: "tool-seg", role: "group", "aria-label": tr("vm.title") });
  for (const [look, ic, key] of LOOKS) looks.appendChild(button(ic, tr(key), { "data-look": look }, () => setLook(look)));
  const hand = el("div", { class: "tool-pair" }, [
      button("select", `${tr("practice.toolSelect")} (V)`, { id: "toolMove", "data-tool-set": "select" }, () => setTool("select")),
      drop(tr("practice.toolSelect"), (b) =>
        openMenu(b, [
          { label: tr("practice.toolSelect"), keys: "V", checked: tool === "select", run: () => setTool("select") },
          { label: tr("practice.toolHand"), keys: tr("practice.space"), checked: tool === "hand", run: () => setTool("hand") },
          { label: tr("frame.tool"), keys: "Shift+F", checked: tool === "frame", run: () => setTool("frame") },
          { label: tr("flow.tool"), keys: board.data ? "L" : "Shift+L", checked: tool === "flow", run: () => setTool("flow") },
          "-",
          ...(board.data
            ? [
                { label: tr("board.pickAll"), keys: "Ctrl+A", disabled: !items().length, run: pickAll },
                { label: tr("frame.group"), keys: "Ctrl+G", disabled: !board.picked.size, run: frameThePicked },
                { label: tr("frame.ungroup"), keys: "Ctrl+Shift+G", disabled: !canUnframe(), run: unframePicked },
              ]
            : [
                { label: tr("frame.pickAll"), keys: "Ctrl+A", disabled: !stageClones().length, run: pickAllCards },
                { label: tr("frame.group"), keys: "Ctrl+G", disabled: !picked.clones.size, run: groupPicked },
                { label: tr("frame.ungroup"), keys: "Ctrl+Shift+G", disabled: !canUngroup(), run: ungroupPicked },
              ]),
        ]),
      ),
    ]);
  const frame = button("frame", `${tr("frame.tool")} (Shift+F)\n${tr("frame.straight")}`, { "data-tool-set": "frame" }, () => pressed("frame"));
  const flow = button("flow", `${tr("flow.tool")} (${board.data ? "L" : "Shift+L"})\n${tr("flow.toolHint")}`, { "data-tool-set": "flow" }, () => pressed("flow"));
  if (board.data) {
    const where = el("div", { class: "tool-seg", role: "group", "aria-label": tr("body.where") }, [
      button("grid", tr("body.onBoard"), { "data-where": "board" }, backToBoard),
    ]);
    bar.append(
      hand,
      frame,
      flow,
      button("text", `${tr("board.toolText")} (T)`, { "data-tool-set": "label" }, () => pressed("label")),
      el("hr"),
      where,
      el("hr"),
      button("names", `${tr("board.names")} (N)`, { id: "toolNames" }, () => showNames()),
      button("view", `${tr("zoom.fit")} (Shift+1)`, {}, zoomToFit),
      el("hr"),
      looks,
    );
    setTool(tool);
    syncToolbar();
    return;
  }
  bar.append(
    hand,
    frame,
    flow,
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

const pickAllCards = (): void => selectClones(stageClones().map((c) => c.id));
const canUngroup = (): boolean => picked.frame !== null || stageClones().some((c) => c.frame && picked.clones.has(c.id));

/** How far down the bar reaches over the model; 0 while it is away, or below a structure in layers. */
function toolbarReach(): number {
  const bar = $("#fileTools");
  return bar.offsetHeight && bar.offsetTop < bar.offsetHeight ? bar.offsetTop + bar.offsetHeight + 8 : 0;
}

export function syncToolbar(): void {
  syncShelf();
  if (Boolean(board.data) !== Boolean(document.querySelector("#toolNames"))) {
    renderToolbar(); // a page of the other kind
    return;
  }
  const look = currentLook();
  for (const b of $$("#fileTools [data-look]")) {
    b.classList.toggle("on", b.dataset.look === look);
    b.setAttribute("aria-pressed", String(b.dataset.look === look));
  }
  document.querySelector("#toolIsolate")?.classList.toggle("on", state.isolateSnap !== null);
  const names = document.querySelector("#toolNames");
  names?.classList.toggle("on", board.data?.names === true);
  names?.setAttribute("aria-pressed", String(board.data?.names === true));
  syncBodyBar();
}

// ---- right click on the model ----

/** What can be done with the structure (or pasted clone) under the pointer, or with the empty view. */
export function stageMenu(
  hit: { kind: "body"; mesh: number } | { kind: "extra"; index: number } | { kind: "clone"; id: string } | { kind: "frame"; id: string } | null,
  at: { x: number; y: number },
): void {
  if (!state.atlas || state.mode !== "explore" || presenting || board.inBody) return;
  if (!hit) {
    const set = canPasteSet();
    const pasted = !set && canPasteClone();
    const clones = stageClones();
    openMenu(at, [
      pasted && { label: tr("clone.pasteHere", { name: copiedStructureName() }), keys: "Ctrl+V", run: () => pasteStructure(at) },
      set && { label: tr("frame.pasteHere"), keys: "Ctrl+V", run: () => pasteSet(at) },
      (pasted || set) && "-",
      { label: tr("zoom.fit"), keys: "Shift+1", run: zoomToFit },
      { label: tr("help.reset"), keys: "A", run: resetAll },
      clones.length > 0 && "-",
      clones.length > 0 && { label: tr("clone.clearAll", { n: clones.length }), danger: true, run: clearAllClones },
      "-",
      { label: tr("practice.toggleUi"), keys: "Ctrl+\\", run: toggleUi },
      !state.file && { label: tr("practice.keepTitle"), run: createFromView },
      { label: tr("tool.shot"), run: saveImage },
    ]);
    return;
  }
  if (hit.kind === "frame") {
    const { id } = hit;
    const frame = frameById(id);
    const cards = membersOf(id);
    const isSplit = Boolean(frame?.split);
    const splitOriginName = frame?.split ? cloneName(frame.split.clone) : "";
    selectFrame(id);
    openMenu(at, [
      isSplit && { label: tr("board.collapseTo", { name: splitOriginName }), run: () => collapseStageSplitFrame(id) },
      isSplit && "-",
      canPasteSet() ? { label: tr("frame.pasteHere"), keys: "Ctrl+V", run: () => pasteSet(at) } : canPasteClone() && { label: tr("clone.pasteHere", { name: copiedStructureName() }), keys: "Ctrl+V", run: () => pasteStructure(at) },
      (canPasteSet() || canPasteClone()) && "-",
      { label: tr("frame.focus"), keys: "Shift+2", run: () => focusFrame(id) },
      Boolean(state.file) && { label: tr("flow.connectFrom"), keys: "Shift+L", run: () => setTool("flow") },
      { label: tr("frame.rename"), run: () => renameFrame(id) },
      { label: tr("frame.tidy"), disabled: !cards.length, run: () => tidyFrame(id) },
      { label: tr("frame.pickCards"), disabled: !cards.length, run: () => selectClones(cards.map((c) => c.id)) },
      "-",
      { label: tr("frame.copy"), keys: "Ctrl+C", run: () => void copySet() },
      { label: tr("clone.duplicate"), keys: "Ctrl+D", run: () => void duplicateSet() },
      { label: tr("frame.ungroup"), keys: "Ctrl+Shift+G", run: () => ungroupFrame(id) },
      "-",
      { label: tr("frame.delete"), keys: "Del", danger: true, run: () => removeFrame(id) },
    ]);
    return;
  }
  if (hit.kind === "extra" || hit.kind === "clone") {
    const clone = hit.kind === "extra" ? cloneAt(hit.index) : stageClones().find((c) => c.id === hit.id) ?? null;
    if (!clone) return;
    const several = picked.clones.size > 1 && picked.clones.has(clone.id);
    if (several) {
      const cards = stageClones().filter((c) => picked.clones.has(c.id));
      openMenu(at, [
        { label: tr("frame.group"), keys: "Ctrl+G", run: groupPicked },
        cards.some((c) => c.frame) && { label: tr("frame.takeOut"), run: () => takeOut(cards) },
        "-",
        { label: tr("frame.copyCards", { n: cards.length }), keys: "Ctrl+C", run: () => void copySet() },
        { label: tr("clone.duplicate"), keys: "Ctrl+D", run: () => void duplicateSet() },
        "-",
        { label: tr("frame.deleteCards", { n: cards.length }), keys: "Del", danger: true, run: removePicked },
      ]);
      return;
    }
    selectClone(clone.id);
    const enclosingSplit = stageSplitFrameOf(clone);
    openMenu(at, [
      stageSplitParts(clone).length > 1 && { label: tr("board.takeApart"), run: () => splitCard(clone) },
      enclosingSplit && { label: tr("board.collapseTo", { name: cloneName(enclosingSplit.split!.clone) }), run: () => collapseStageSplitFrame(enclosingSplit.id) },
      { label: tr("clone.inspect"), run: () => inspectClone(clone.id) },
      { label: tr("clone.focus"), keys: "Shift+2", run: () => focusClone(clone.id) },
      Boolean(state.file) && { label: tr("flow.connectFrom"), keys: "Shift+L", run: () => setTool("flow") },
      { label: tr("clone.copy"), keys: "Ctrl+C", run: () => copyStructure(clone.concept, clone) },
      { label: tr("clone.duplicate"), keys: "Ctrl+D", run: () => duplicateStructure(clone.concept, clone) },
      "-",
      { label: tr("frame.group"), keys: "Ctrl+G", run: groupPicked },
      Boolean(clone.frame) && { label: tr("frame.takeOut"), run: () => takeOut([clone]) },
      "-",
      { label: tr("clone.scaleUp"), run: () => scaleClone(clone.id, 1.25) },
      { label: tr("clone.scaleDown"), run: () => scaleClone(clone.id, 0.8) },
      (clone.scale !== 1 || Boolean(clone.cardSize)) && { label: tr("clone.scaleReset"), run: () => resetCloneScale(clone.id) },
      (clone.yaw !== 0 || clone.pitch !== 0 || Boolean(clone.roll)) && { label: tr("clone.rotateReset"), run: () => resetCloneRotation(clone.id) },
      "-",
      Boolean(state.file) && { label: tr("board.send"), run: () => addOrganHere(clone.concept) },
      { label: tr("clone.delete"), keys: "Del", danger: true, run: removePicked },
    ]);
    return;
  }
  const mesh = hit.mesh;
  const ci = state.atlas.conceptOf(mesh);
  if (!state.split.open && !(state.selection >= 0 && state.atlas.concepts[state.selection].el.includes(mesh))) select(ci);
  const subject = state.selection >= 0 ? state.selection : ci;
  const conceptId = state.atlas.concepts[subject].id;
  openMenu(at, [
    { label: tr("zoom.selection"), keys: "Shift+2", run: focusSelection },
    { label: tr(state.isolateSnap ? "insp.showAll" : "insp.isolate"), keys: "I", run: isolateSelection },
    (planOf(subject) !== null || (Boolean(state.file) && splitParts(conceptId).length > 1)) && {
      label: tr(state.split.open ? "split.join" : "split.open"),
      keys: "L",
      run: toggleSplit,
    },
    { label: tr("insp.hide"), keys: "H", run: hideSelection },
    "-",
    { label: tr("clone.copy"), keys: "Ctrl+C", run: () => copyStructure(conceptId) },
    { label: tr("clone.duplicateOut"), keys: "Ctrl+D", run: () => duplicateStructure(conceptId) },
    "-",
    Boolean(state.file) && { label: tr("practice.labelIt", { name: nameOf(subject) }), run: () => labelStructure(subject) },
    Boolean(state.file) && { label: tr("practice.toolNote"), keys: "C", run: () => setTool("note") },
    Boolean(state.file) && { label: tr("board.send"), run: () => addOrganHere(conceptId) },
    "-",
    { label: tr("practice.copyLink"), run: () => copyLink(subject) },
  ]);
}

function copyLink(ci: number): void {
  const p = new URLSearchParams();
  if (state.loaded!.source.id !== "bp3d43-lite") p.set("atlas", state.loaded!.source.id);
  p.set("s", state.atlas!.concepts[ci].id);
  void navigator.clipboard.writeText(`${location.origin}${location.pathname}#${p}`).then(
    () => toastDone(tr("practice.linkCopied")),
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
    $(board.on ? "#boardLayer" : "#viewport").focus({ preventScroll: true });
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
    else if (k === "b" && board.data) toggleInBody();
    else if (e.key === "Escape") board.inBody ? backToBoard() : present(false);
    else if (!["+", "-", "=", "_", "0", "1", "2", "3", "4"].includes(e.key)) return true; // the rest would change the page
    else if (board.on) {
      if (e.key === "0") fitBoard();
      else if ("+=".includes(e.key)) zoomStep(1.25);
      else if ("-_".includes(e.key)) zoomStep(0.8);
      return true;
    }
    else return false;
    return true;
  }
  if (board.on && e.altKey && !ctrl) {
    const to = ({ KeyA: "left", KeyH: "center", KeyD: "right", KeyW: "top", KeyV: "middle", KeyS: "bottom" } as const)[e.code];
    if (to) alignPicked(to);
    return Boolean(to);
  }
  if (e.altKey) return false;
  if (ctrl) {
    if (board.on && boardCtrlKey(e)) return true;
    if (state.mode === "explore" && !board.on && !board.inBody && !state.split.open && k === "g") {
      if (e.shiftKey) ungroupPicked();
      else groupPicked();
      return true;
    }
    if (state.mode === "explore" && !board.on && !board.inBody && !state.split.open && !e.shiftKey) {
      if (k === "a" && stageClones().length) {
        pickAllCards();
        return true;
      }
      if (k === "c" && !window.getSelection()?.toString() && copySet()) return true;
      if (k === "v" && canPasteSet()) {
        pasteSet();
        return true;
      }
      if (k === "d" && duplicateSet()) return true;
      if (k === "c" && !window.getSelection()?.toString() && (selectedCloneId() || state.selection >= 0)) {
        return copyStructure();
      }
      if (k === "v" && canPasteClone()) {
        pasteStructure();
        return true;
      }
      if (k === "d" && (selectedCloneId() || state.selection >= 0)) {
        duplicateStructure();
        return true;
      }
    }
    if (e.code === "Backslash") toggleUi();
    else if (k === "0" && state.mode === "explore") zoomTo(100);
    else if (!state.file) return false;
    else if (k === "z") (e.shiftKey ? redo : undo)();
    else if (k === "y") redo();
    else if (k === "s") toastDone(tr("practice.autosaved"));
    else return false;
    return true;
  }
  if (state.mode !== "explore") return false;
  if (state.file && e.shiftKey && k === "i") {
    openLibrary();
    return true;
  }
  if (board.on) return boardKey(e);
  if (board.inBody) return bodyKey(e);
  if (e.shiftKey && e.code === "Digit1") zoomToFit();
  else if (e.shiftKey && e.code === "Digit2") {
    if (anyPicked()) focusPicked();
    else focusSelection();
  } else if ((e.key === "Delete" || e.key === "Backspace") && anyPicked()) removePicked();
  else if (e.key === "Enter" && selectedStageFlowId()) editStageFlowLabel(selectedStageFlowId()!);
  else if (e.key === "Escape" && anyPicked() && tool !== "frame" && tool !== "flow") clearCloneSelection();
  else if (!state.file) return false;
  else if (e.key === " ") {
    const at = document.activeElement;
    if (at && at !== document.body && at.id !== "viewport") return false; // space presses the button in focus
    holdHand(true);
  } else if (k === "v") setTool("select");
  else if (k === "f" && e.shiftKey) setTool("frame");
  else if (k === "l" && e.shiftKey) setTool("flow");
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

/** Keys with Ctrl on a board, before those of any file. */
function boardCtrlKey(e: KeyboardEvent): boolean {
  const k = e.key.toLowerCase();
  if (e.shiftKey && k === "h") hideItems(pickedItems());
  else if (e.shiftKey && k === "l") lockItems(pickedItems());
  else if (k === "g") (e.shiftKey ? unframePicked : frameThePicked)();
  else if (e.shiftKey) return false;
  else if (k === "a") pickAll();
  else if (k === "c") copyPicked();
  else if (k === "x") copyPicked(true);
  else if (k === "v") paste();
  else if (k === "d") duplicatePicked();
  else if (k === "]" || k === "[") orderPicked(k === "]" ? "forward" : "backward");
  else return false;
  return true;
}

/** Keys while the things of a board are shown in the body: those for looking are the ones of the atlas. */
function bodyKey(e: KeyboardEvent): boolean {
  const k = e.key.toLowerCase();
  if (e.key === "Escape") {
    if (!$("#scrim").hidden) return false;
    backToBoard();
  } else if (k === "b") backToBoard();
  else if (e.shiftKey && e.code === "Digit1") zoomToFit();
  else if (k === "0" || (e.shiftKey && e.code === "Digit2")) frameInBody();
  else if (k === "/") {
    openLibrary();
    $("#shelfSearch").focus();
  } else if (e.key === "PageDown") turnPage(1);
  else if (e.key === "PageUp") turnPage(-1);
  else return !(e.key.startsWith("Arrow") || ["1", "2", "3", "4", "+", "=", "-", "_", "?", "Tab", "Enter", " "].includes(e.key));
  return true;
}

/** Keys on a board. Those that would change the body behind it are kept from it. */
function boardKey(e: KeyboardEvent): boolean {
  const at = document.activeElement as HTMLElement | null;
  const onButton = Boolean(at?.closest("button, a, [role=option]"));
  const k = e.key.toLowerCase();
  const one = board.picked.size === 1 ? itemById([...board.picked][0]) : undefined;
  if (e.shiftKey && e.code === "Digit1") fitBoard();
  else if (e.shiftKey && e.code === "Digit2") fitPicked();
  else if (e.shiftKey && e.code === "Digit0") setView({ ...board.data!.view, zoom: 1 });
  else if (e.key === " ") {
    if (onButton) return false;
    holdHand(true);
  } else if (k === "v") setTool("select");
  else if (k === "f" && e.shiftKey) setTool("frame");
  else if (k === "l") setTool(tool === "flow" ? "select" : "flow");
  else if (k === "h") setTool("hand");
  else if (k === "t") setTool("label");
  else if (k === "c") setTool("note");
  else if (k === "n") showNames();
  else if (k === "b") {
    const sel = pickedItems();
    if (board.on && !board.inBody && sel.length === 1 && sel[0].kind === "organ") inspectItem(sel[0], { inBody: true });
    else showInBody();
  }
  else if (e.key === "Escape") {
    if (!$("#scrim").hidden) return false;
    if (tool !== "select") setTool("select");
    else if (noteOpen()) closeNote();
    else if (selectedMark()) selectMark(null);
    else if (board.turning) setTurning(null);
    else if (board.pickedFlow) pickFlow(null);
    else pick([]);
  } else if (e.key === "Delete" || e.key === "Backspace") {
    if (selectedMark()) deleteMark(selectedMark()!);
    else if (board.pickedFlow) removeFlow();
    else removeItems();
  } else if (e.key === "Enter") {
    if (onButton) return false;
    if (board.pickedFlow) editBoardFlowLabel(board.pickedFlow);
    else if (one?.kind === "text") editText(one.id);
    else if (one?.kind === "frame") fitFrame(one);
    else if (one?.kind === "organ" && one.card) inspectItem(one);
    else if (one) setTurning(board.turning ? null : one.id);
  } else if (e.key === "Tab") {
    if (at !== $("#boardLayer") || !items().length) return false;
    pickNext(e.shiftKey ? -1 : 1);
  } else if (k === "]" || k === "[") orderPicked(k === "]" ? "front" : "back");
  else if (e.key.startsWith("Arrow")) {
    const by = e.shiftKey ? 10 : 1;
    const [dx, dy] = ({ ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] } as Record<string, [number, number]>)[e.key];
    nudge(dx, dy);
  } else if (k === "0") faceTo("front");
  else if (k >= "1" && k <= "4" && k.length === 1) faceTo((["front", "back", "left", "right"] as const)[Number(k) - 1]);
  else if (k === "+" || k === "=") zoomStep(1.25);
  else if (k === "-" || k === "_") zoomStep(0.8);
  else if (k === "/") {
    openLibrary();
    $("#shelfSearch").focus();
  } else if (e.key === "PageDown") turnPage(1);
  else if (e.key === "PageUp") turnPage(-1);
  else if (e.key === "F2") renameOpenFile();
  else return !["x", "r", "?"].includes(k); // the looks and the help are the same everywhere
  return true;
}

export function bindPractice(): void {
  bindHome();
  renderToolbar();
  state.renderer.headroom = toolbarReach;
  document.addEventListener("keyup", (e) => e.key === " " && holdHand(false));
  window.addEventListener("blur", () => holdHand(false));
  $(".brand").addEventListener("click", (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    goHome();
  });
  $("#docBack").addEventListener("click", goHome);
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
