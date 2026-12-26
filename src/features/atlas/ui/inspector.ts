/** The panel on the right: a structure's names, description, picture and actions. */

import { mirrorEntry } from "@/utils/mirrorLink";
import { $, cssColor, el } from "../app/dom";
import { settleScroll } from "../app/sessionStore";
import { catName, fmt, state, tr } from "../app/state";
import type { AtlasKey } from "../i18n";
import { board } from "../board/board";
import { ICONS as SPLIT_ICONS } from "../split/view";
import { cloneEls, cloneName, selectedClone } from "../viewer/clones";
import { splitParts, stageSplitParts } from "../viewer/frames";
import { frameById, picked } from "../viewer/stagePage";
import { select } from "../viewer/selection";
import { cardSubject, planOf, renderSplitCard, updateSplitHint } from "../viewer/splitMode";
import { aboutNodes, readAbout } from "./about";
import { resetAi } from "./aiExplain";
import { isCommentsOpen, renderCommentsPanel, syncInspectorForComments } from "./comments";
import { nameOf, otherName } from "./names";
import { syncInfoTab } from "./structureInfo";

const ICON = {
  focus: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  zoomOut: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/><path d="M9 12h6"/>',
  isolate: '<rect x="8" y="8" width="8" height="8" rx="1.5"/><path d="M3 7V3h4M21 7V3h-4M3 17v4h4M21 17v4h-4"/>',
  showAll: '<path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7z"/><circle cx="12" cy="12" r="3"/>',
};

/** Labels, icons and pressed state of the inspector's Focus / Isolate / Take apart buttons. */
export function updateActions(): void {
  const set = (id: string, on: boolean, icon: string, label: AtlasKey, title: AtlasKey): void => {
    const b = $(id);
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", String(on));
    b.querySelector("svg")!.innerHTML = icon;
    b.querySelector("span")!.textContent = tr(label);
    b.title = tr(title);
  };
  set("#actFocus", state.focused, state.focused ? ICON.zoomOut : ICON.focus, state.focused ? "insp.zoomOut" : "insp.focus", state.focused ? "insp.zoomOutTitle" : "insp.focusTitle");
  const iso = state.isolateSnap !== null;
  set("#actIsolate", iso, iso ? ICON.showAll : ICON.isolate, iso ? "insp.showAll" : "insp.isolate", iso ? "insp.showAllTitle" : "insp.isolateTitle");
  const apart = state.split.open;
  const onModelFile = Boolean(state.file) && !board.on && !board.inBody && !apart;
  const activeSplitFrame = onModelFile ? frameById(picked.frame)?.split : undefined;
  const activeClone = onModelFile ? selectedClone() : null;
  const splitOn = apart || Boolean(activeSplitFrame);
  set(
    "#actSplit",
    splitOn,
    splitOn ? SPLIT_ICONS.join : SPLIT_ICONS.split,
    apart ? "split.join" : activeSplitFrame ? "board.collapse" : "split.open",
    splitOn ? "split.joinTitle" : "split.openTitle",
  );
  const subj = cardSubject();
  const canSplit =
    Boolean(activeSplitFrame) ||
    (activeClone
      ? stageSplitParts(activeClone).length > 1
      : Boolean(planOf(subj)) || (onModelFile && state.atlas !== null && subj >= 0 && splitParts(state.atlas.concepts[subj].id).length > 1));
  $("#actSplit").hidden = !canSplit; // some structures have no layers to show
}

export function showInspector(): void {
  const quizOn = state.mode === "quiz";
  const filmOn = state.mode === "film";
  const catalogOn = state.mode === "catalog";
  $("#quiz").hidden = !quizOn;
  $("#catalogDetail").hidden = !catalogOn;
  $("#film").hidden = !filmOn;
  const has = Boolean(state.atlas) && state.mode === "explore" && state.selection >= 0;
  $("#inspectEmpty").hidden = quizOn || filmOn || catalogOn || has || state.file !== null;
  $("#fileProps").hidden = state.mode !== "explore" || has || state.file === null;
  if (!has) $("#inspector").scrollTop = 0;
  $("#tag").hidden = !has;
  $("#wiki").hidden = !has;
  $("#ai").hidden = !has;
  $("#pin").hidden = !has;
  $("#mirrorRef").hidden = true;
  if (!has) $("#splitCard").hidden = true;
  updateSplitHint();
  if (!has || !state.atlas) {
    if (isCommentsOpen()) renderCommentsPanel();
    syncInspectorForComments();
    syncInfoTab();
    return;
  }
  renderSplitCard();
  updateActions();

  const a = state.atlas;
  const ci = state.selection;
  const c = a.concepts[ci];
  const name = nameOf(ci);
  $("#tagName").textContent = name;
  const mirror = mirrorEntry(c.name);
  // In Vietnamese the English (FMA) name goes underneath, for looking it up elsewhere.
  const local = otherName(ci);
  $("#tagLocal").textContent = local;
  $("#tagLocal").hidden = !local;
  const fma = a.fmaId(ci);
  const uberon = fma ? null : a.uberonId(ci);
  $("#tagId").textContent = fma ? tr("insp.fma", { id: fma }) : uberon ? tr("insp.uberon", { id: uberon }) : "";
  $("#tagId").hidden = !fma && !uberon;
  const gl = a.glossaryOf(ci);
  $("#tagLatin").textContent = gl?.la ?? "";
  $("#tagLatin").hidden = !gl?.la;
  const note = c.from === "male" ? "male" : a.mirrorNote(ci);
  $("#tagNote").textContent =
    note === "male" ? tr("insp.fromMale") : note === "copy" ? tr("insp.mirrorCopy") : note === "source" ? tr("insp.mirrorSource") : "";
  $("#tagNote").hidden = !note;
  const cat = a.categoryOf(ci);
  $("#tagSwatch").style.background = cssColor(a.categories[cat]?.color ?? [0.8, 0.5, 0.52]);
  $("#tagCat").textContent = catName(cat);
  $("#tagCount").textContent = c.el.length > 1 ? tr("insp.parts", { n: fmt(c.el.length) }) : "";
  const path = $("#tagPath");
  path.textContent = "";
  for (const p of a.breadcrumb(ci, "partof")) {
    path.appendChild(el("li", {}, el("button", { type: "button", text: nameOf(p), onclick: () => select(p, { focus: true }) })));
  }
  if (mirror) {
    $("#mirrorRef").hidden = false;
    $("#mirrorRefText").textContent = `${mirror.name[state.locale]}: ${mirror.desc[state.locale]}`;
  }
  const activeClone = selectedClone();
  $("#pin span").textContent = activeClone && (activeClone.splitLayer || activeClone.label) ? cloneName(activeClone) : name;
  resetAi();
  void loadWiki(ci).then(settleScroll);
  positionPin();
  if (isCommentsOpen()) renderCommentsPanel();
  syncInspectorForComments();
  syncInfoTab();
}

let wikiToken = 0;

/** Description, picture and sources of a structure, from the checked reference data. */
async function loadWiki(ci: number): Promise<void> {
  const tok = ++wikiToken;
  const into = $("#wiki");
  into.replaceChildren(...aboutNodes(null, settleScroll));
  const about = await readAbout(ci);
  if (tok === wikiToken) into.replaceChildren(...aboutNodes(about, settleScroll));
}

export function positionPin(): void {
  const pin = $("#pin");
  if (!state.atlas || state.selection < 0 || state.mode !== "explore") {
    pin.hidden = true;
    return;
  }
  const activeClone = selectedClone();
  const rawEls = activeClone?.meshes?.length ? cloneEls(activeClone) : state.atlas.concepts[state.selection].el;
  const els = rawEls.filter((e) => state.renderer.visible[e]);
  const b = els.length ? state.atlas.bbox(els) : null;
  // With the layers laid out, only a part picked among them is pinned; the layers carry their own names.
  if (state.split.open && (state.split.active >= 0 || state.split.plan!.ci === state.selection)) {
    pin.hidden = true;
    return;
  }
  const d = els.length ? state.split.offsetOf(els[0]) : [0, 0, 0];
  const p = b && state.renderer.project([(b[0] + b[3]) / 2 + d[0], b[4] + d[1], (b[2] + b[5]) / 2 + d[2]]);
  const stage = $("#stage");
  if (!p || p[0] < 0 || p[1] < 0 || p[0] > stage.clientWidth || p[1] > stage.clientHeight) {
    pin.hidden = true;
    return;
  }
  pin.hidden = false;
  pin.style.left = `${p[0]}px`;
  pin.style.top = `${p[1]}px`;
}
