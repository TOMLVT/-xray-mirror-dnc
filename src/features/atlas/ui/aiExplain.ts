/** AI explanation of the selected structure. */

import { $, el } from "../app/dom";
import { state, tr } from "../app/state";
import { AI_KEY, tabStore } from "../app/storage";
import type { AtlasKey } from "../i18n";
import { select } from "../viewer/selection";

interface Explanation {
  name_local: string;
  summary: string;
  location: string;
  function: string;
  clinical: string;
  relations: { name: string; en: string }[];
  quiz: { question: string; answer: string }[];
}

/** Explanations already asked for; the tab keeps the latest ones across a reload. */
const aiCache = new Map<string, Explanation>(
  ((): [string, Explanation][] => {
    try {
      const v = JSON.parse(tabStore.get(AI_KEY) ?? "[]") as [string, Explanation][];
      return v.filter(([k, x]) => typeof k === "string" && Array.isArray(x.relations) && Array.isArray(x.quiz));
    } catch {
      return [];
    }
  })(),
);
let aiToken = 0;

export function resetAi(): void {
  aiToken++;
  const out = $("#aiOut");
  out.textContent = "";
  $<HTMLButtonElement>("#aiBtn").disabled = false;
  const key = state.selection >= 0 && state.atlas ? `${state.locale}:${state.atlas.concepts[state.selection].id}` : "";
  const cached = key ? aiCache.get(key) : undefined;
  if (cached) renderAi(cached);
}

function renderAi(x: Explanation): void {
  const out = $("#aiOut");
  out.textContent = "";
  if (x.name_local) out.appendChild(el("p", { class: "ai-name", text: x.name_local }));
  if (x.summary) out.appendChild(el("p", { text: x.summary }));
  const block = (key: AtlasKey, text: string): void => {
    if (text) out.appendChild(el("div", { class: "ai-block" }, [el("h4", { text: tr(key) }), el("p", { text })]));
  };
  block("ai.location", x.location);
  block("ai.function", x.function);
  block("ai.clinical", x.clinical);
  if (x.relations.length) {
    const ul = el("ul", { class: "ai-rel" });
    for (const r of x.relations) {
      const hit = r.en ? state.atlas?.search(r.en, 1)[0] : undefined;
      const label = r.en && r.en.toLowerCase() !== r.name.toLowerCase() ? `${r.name} · ${r.en}` : r.name;
      ul.appendChild(
        el("li", {}, hit !== undefined ? el("button", { type: "button", text: label, onclick: () => select(hit, { focus: true }) }) : el("span", { text: label })),
      );
    }
    out.appendChild(el("div", { class: "ai-block" }, [el("h4", { text: tr("ai.relations") }), ul]));
  }
  if (x.quiz.length) {
    const box = el("div", { class: "ai-block" }, [el("h4", { text: tr("ai.check") })]);
    for (const q of x.quiz) box.appendChild(el("details", {}, [el("summary", { text: q.question }), el("p", { text: q.answer })]));
    out.appendChild(box);
  }
  out.appendChild(el("p", { class: "note", text: tr("ai.disclaimer") }));
}

export async function explainWithAi(): Promise<void> {
  if (!state.atlas || state.selection < 0) return;
  const a = state.atlas;
  const ci = state.selection;
  const key = `${state.locale}:${a.concepts[ci].id}`;
  const tok = ++aiToken;
  const btn = $<HTMLButtonElement>("#aiBtn");
  const out = $("#aiOut");
  btn.disabled = true;
  out.textContent = "";
  out.appendChild(el("p", { class: "note pulse", text: tr("ai.loading") }));
  try {
    const res = await fetch("./api/ai/explain", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        locale: state.locale,
        name: a.displayName(ci),
        latin: a.glossaryOf(ci)?.la,
        fmaId: a.fmaId(ci) ?? undefined,
        category: a.categories[a.categoryOf(ci)]?.label,
        path: a.breadcrumb(ci, "partof").map((p) => a.displayName(p)),
      }),
    });
    const body = (await res.json().catch(() => null)) as { result?: Explanation; message?: string } | null;
    if (tok !== aiToken) return;
    if (!res.ok || !body?.result) throw new Error(body?.message ?? `HTTP ${res.status}`);
    aiCache.set(key, body.result);
    tabStore.set(AI_KEY, JSON.stringify([...aiCache].slice(-20)));
    renderAi(body.result);
  } catch (e) {
    if (tok !== aiToken) return;
    out.textContent = "";
    out.appendChild(el("p", { class: "note warn", text: tr("ai.error", { msg: e instanceof Error ? e.message : String(e) }) }));
  } finally {
    if (tok === aiToken) btn.disabled = false;
  }
}
