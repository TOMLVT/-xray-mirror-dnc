/** The panel on the right: a structure's names, description, picture and actions. */

import { mirrorEntry } from "@/utils/mirrorLink";
import { $, cssColor, el } from "../app/dom";
import { settleScroll } from "../app/sessionStore";
import { catName, fmt, state, tr } from "../app/state";
import { findReference, loadReference, moreText, referenceLinks, referenceText } from "../data/reference";
import { viName } from "../data/vi";
import type { AtlasKey } from "../i18n";
import { ImageViewer } from "../imageViewer/imageViewer";
import { ICONS as SPLIT_ICONS } from "../split/view";
import { select } from "../viewer/selection";
import { cardSubject, planOf, renderSplitCard, updateSplitHint } from "../viewer/splitMode";
import { resetAi } from "./aiExplain";
import { isCommentsOpen, renderCommentsPanel, syncInspectorForComments } from "./comments";
import { nameOf, otherName } from "./names";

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
  set("#actSplit", apart, apart ? SPLIT_ICONS.join : SPLIT_ICONS.split, apart ? "split.join" : "split.open", apart ? "split.joinTitle" : "split.openTitle");
  $("#actSplit").hidden = !planOf(cardSubject()); // some structures have no layers to show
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
  $("#pin span").textContent = name;
  resetAi();
  void loadWiki(ci).then(settleScroll);
  positionPin();
  if (isCommentsOpen()) renderCommentsPanel();
  syncInspectorForComments();
}

let wikiToken = 0;

/** Description, picture and sources of a structure, from the checked reference data. */
async function loadWiki(ci: number): Promise<void> {
  const tok = ++wikiToken;
  const a = state.atlas!;
  const text = $("#wikiText");
  const about = $("#wikiAbout");
  const links = $("#wikiLinks");
  const fig = $("#wikiFig");
  const src = $("#wikiSource");
  const more = $<HTMLDetailsElement>("#wikiMore");
  const reset = (msg: string): void => {
    about.hidden = true;
    fig.hidden = true;
    more.hidden = true;
    links.textContent = "";
    src.textContent = "";
    text.textContent = msg;
    text.lang = state.locale;
  };
  reset(tr("wiki.loading"));
  const data = await loadReference().catch(() => null);
  if (tok !== wikiToken) return;
  const hit = data && findReference(data, a.concepts[ci].name);
  // A definition of exactly this structure (Z-Anatomy glossary, English) beats one of something larger.
  const def = a.glossaryOf(ci)?.def?.text;
  if (!hit?.exact && def) {
    reset(def);
    text.lang = "en";
    src.textContent = tr("wiki.glossary");
    return;
  }
  if (!hit) {
    reset(tr(data ? "wiki.none" : "wiki.offline"));
    return;
  }
  const { article } = hit;
  const shown = referenceText(article, state.locale);
  text.textContent = shown.text;
  text.lang = shown.lang;
  const plain = (article.n ?? article.t).replace(/\s*\([^)]*\)/g, "");
  const vi = viName(plain.toLowerCase());
  const title = state.locale === "vi" && vi.complete ? vi.text : plain;
  if (!hit.exact) {
    about.textContent = tr("wiki.larger", { title });
    about.hidden = false;
  }
  src.textContent = tr((shown.lang === "vi" ? article.own : article.ownEn) ? "wiki.own" : shown.lang !== state.locale ? "wiki.fallbackEn" : "wiki.fromWikipedia");
  const extra = moreText(article, state.locale);
  if (extra) {
    $("#wikiMoreTitle").textContent = tr(extra.lang === "vi" ? "wiki.more" : "wiki.moreEn");
    const body = $("#wikiMoreText");
    body.textContent = extra.text;
    body.lang = extra.lang;
    // Vietnamese is read along with the text above; English is there for those who want it.
    more.open = extra.lang === "vi";
    more.hidden = false;
  }
  for (const l of referenceLinks(hit, state.locale)) {
    const label = l.kind === "wikipedia" ? tr("wiki.read", { title: l.title }) : tr(`wiki.${l.kind}`, { id: l.title });
    links.appendChild(el("li", {}, el("a", { href: l.url, target: "_blank", rel: "noopener", text: label })));
  }
  if (article.img) {
    const img = $<HTMLImageElement>("#wikiImg");
    img.onload = () => {
      if (tok !== wikiToken) return;
      fig.hidden = false;
      settleScroll();
    };
    img.alt = tr("wiki.imageAlt", { title: article.t });
    img.src = article.img.u;
    const credit = $<HTMLAnchorElement>("#wikiCredit");
    credit.href = article.img.p;
    credit.textContent = tr("wiki.credit", { by: article.img.by || "Wikimedia Commons", licence: article.img.l });
    const { u: src, p: page } = article.img;
    $("#wikiZoom").onclick = () => (state.viewer ??= new ImageViewer(tr)).open({ src, page, title, credit: credit.textContent! });
  }
}

export function positionPin(): void {
  const pin = $("#pin");
  if (!state.atlas || state.selection < 0 || state.mode !== "explore") {
    pin.hidden = true;
    return;
  }
  const els = state.atlas.concepts[state.selection].el.filter((e) => state.renderer.visible[e]);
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
