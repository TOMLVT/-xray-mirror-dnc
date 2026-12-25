/** The quiz. */

import { $, $$, el } from "../app/dom";
import { setMode } from "../app/modes";
import { state, tr } from "../app/state";
import { BEST_KEY, store } from "../app/storage";
import { shuffle } from "../data/model";
import type { SessionQuiz } from "../data/session";
import { frameWithContext, select } from "../viewer/selection";
import { nameOf, otherName } from "./names";

export const quiz = {
  type: "name" as "find" | "name",
  total: 0,
  i: 0,
  score: 0,
  pool: [] as number[],
  missed: [] as number[],
  cur: -1,
  answered: false,
  userXray: false,
  options: [] as number[],
};

export function quizXray(on: boolean): void {
  state.renderer.xray = on || quiz.userXray;
  state.renderer.requestRender();
}

function quizName(ci: number): string {
  const a = state.atlas!;
  const other = state.locale === "vi" ? otherName(ci) : "";
  return other ? `${nameOf(ci)} (${other})` : a.displayName(ci);
}
const lowerFirst = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);

function showBest(target: HTMLElement): void {
  const best = Number(store.get(BEST_KEY) ?? "");
  target.textContent = Number.isFinite(best) && store.get(BEST_KEY) !== null ? tr("quiz.best", { pct: best }) : "";
}

export function quizReset(): void {
  if (state.renderer.xray !== quiz.userXray) quizXray(false);
  $("#quizSetup").hidden = false;
  $("#quizRun").hidden = true;
  $("#quizDone").hidden = true;
  $("#quizSetupMsg").textContent = "";
  showBest($("#quizBest"));
  state.renderer.selected.fill(0);
  state.renderer.requestRender();
}

export function quizStart(): void {
  if (!state.atlas) return;
  const pool = state.atlas.quizPool(state.renderer.visible);
  if (pool.length < 4) {
    $("#quizSetupMsg").textContent = tr("quiz.needFour");
    return;
  }
  quiz.type = ($$<HTMLInputElement>('input[name="qtype"]').find((r) => r.checked)?.value as "find" | "name") ?? "name";
  quiz.pool = shuffle(pool);
  quiz.total = Math.min(Number($<HTMLSelectElement>("#qcount").value), pool.length);
  quiz.i = 0;
  quiz.score = 0;
  quiz.missed = [];
  $("#quizSetup").hidden = true;
  $("#quizRun").hidden = false;
  $("#quizDone").hidden = true;
  quizAsk();
}

export function quizState(): SessionQuiz {
  const { type, total, i, score, pool, missed, cur, answered, options } = quiz;
  const phase = !$("#quizRun").hidden ? "run" : !$("#quizDone").hidden ? "done" : "setup";
  const fb = $("#quizFeedback");
  return { phase, type, total, i, score, pool, missed, cur, answered, options, feedback: [fb.textContent ?? "", fb.className] };
}

/** Back to the same question, answered or not, or to the result. */
export function restoreQuiz(s: SessionQuiz): void {
  if (s.phase === "setup") return;
  const { type, total, i, score, pool, missed, cur, answered, options } = s;
  Object.assign(quiz, { type, total, i, score, pool, missed, cur, answered, options });
  $("#quizSetup").hidden = true;
  if (s.phase === "done") {
    quizFinish();
    return;
  }
  $("#quizRun").hidden = false;
  quizAsk(true);
  $("#quizFeedback").textContent = s.feedback[0];
  $("#quizFeedback").className = s.feedback[1];
  $("#quizNext").hidden = !answered;
  $("#quizSkip").hidden = answered;
  const show = answered || type === "name";
  if (show) for (const e of state.atlas!.concepts[cur].el) state.renderer.selected[e] = 1;
  quizXray(show);
}

function quizProgress(): void {
  $("#quizProgress").textContent = tr("quiz.progress", { i: quiz.i + 1, total: quiz.total, score: quiz.score });
  $("#quizMeter").style.width = `${((quiz.i + (quiz.answered ? 1 : 0)) / Math.max(1, quiz.total)) * 100}%`;
}

/** Ask the current question; `relabel` only re-renders texts after a language switch. */
export function quizAsk(relabel = false): void {
  const a = state.atlas!;
  if (!relabel) {
    quiz.cur = quiz.pool[quiz.i];
    quiz.answered = false;
    quiz.options = quiz.type === "name" ? shuffle([quiz.cur, ...a.quizDistractors(quiz.cur, quiz.pool)]) : [];
  }
  quizProgress();
  if (!relabel) {
    $("#quizFeedback").textContent = "";
    $("#quizFeedback").className = "quiz-feedback";
    $("#quizNext").hidden = true;
    $("#quizSkip").hidden = false;
    state.renderer.selected.fill(0);
  }
  const opts = $("#quizOptions");
  opts.textContent = "";
  if (quiz.type === "find") {
    $("#quizPrompt").textContent = tr("quiz.click", { name: lowerFirst(quizName(quiz.cur)) });
    if (!relabel) {
      quizXray(false);
      state.renderer.frame(a.index.bbox, true, true);
    }
  } else {
    $("#quizPrompt").textContent = tr("quiz.what");
    if (!relabel) {
      for (const e of a.concepts[quiz.cur].el) state.renderer.selected[e] = 1;
      quizXray(true);
      frameWithContext(a.concepts[quiz.cur].el, 2);
    }
    for (const c of quiz.options) {
      const b = el("button", { type: "button", text: quizName(c), "data-ci": String(c), onclick: (ev) => quizAnswerName(c, ev.currentTarget as HTMLButtonElement) });
      if (quiz.answered) {
        b.disabled = true;
        if (c === quiz.cur) b.classList.add("right");
      }
      opts.appendChild(b);
    }
  }
  $("#quizNext").textContent = tr(quiz.i + 1 >= quiz.total ? "quiz.results" : "quiz.next");
  state.renderer.requestRender();
}

function quizResolve(correct: boolean, wrongText: string): void {
  const a = state.atlas!;
  quiz.answered = true;
  const fb = $("#quizFeedback");
  if (correct) {
    quiz.score++;
    fb.textContent = tr("quiz.correct", { name: lowerFirst(quizName(quiz.cur)) });
    fb.className = "quiz-feedback right";
  } else {
    quiz.missed.push(quiz.cur);
    fb.textContent = wrongText;
    fb.className = "quiz-feedback wrong";
  }
  state.renderer.selected.fill(0);
  for (const e of a.concepts[quiz.cur].el) state.renderer.selected[e] = 1;
  quizXray(true);
  if (!correct) frameWithContext(a.concepts[quiz.cur].el, 2);
  state.renderer.requestRender();
  quizProgress();
  $("#quizNext").hidden = false;
  $("#quizSkip").hidden = true;
  $("#quizNext").textContent = tr(quiz.i + 1 >= quiz.total ? "quiz.results" : "quiz.next");
  $("#quizNext").focus();
}

export function quizPick(elIdx: number): void {
  if (quiz.answered || quiz.type !== "find" || $("#quizRun").hidden || !state.atlas) return;
  if (elIdx < 0) {
    $("#quizFeedback").textContent = tr("quiz.clickOn");
    return;
  }
  const correct = state.atlas.concepts[quiz.cur].el.includes(elIdx);
  const clicked = lowerFirst(quizName(state.atlas.conceptOf(elIdx)));
  quizResolve(correct, tr("quiz.wrongFind", { clicked, name: quizName(quiz.cur) }));
}

function quizAnswerName(ci: number, btn: HTMLButtonElement): void {
  if (quiz.answered) return;
  const correct = ci === quiz.cur;
  for (const b of $$<HTMLButtonElement>("#quizOptions button")) {
    b.disabled = true;
    if (Number(b.dataset.ci) === quiz.cur) b.classList.add("right");
  }
  if (!correct) btn.classList.add("wrong");
  quizResolve(correct, tr("quiz.wrongName", { name: lowerFirst(quizName(quiz.cur)) }));
}

export function quizNext(): void {
  quiz.i++;
  if (quiz.i >= quiz.total) {
    quizFinish();
    return;
  }
  quizAsk();
}

export function quizFinish(): void {
  const a = state.atlas!;
  $("#quizRun").hidden = true;
  $("#quizDone").hidden = false;
  const asked = Math.min(quiz.total, quiz.i + (quiz.answered && quiz.i < quiz.total ? 1 : 0));
  const pct = asked ? Math.round((quiz.score / asked) * 100) : 0;
  $("#quizScore").textContent = tr("quiz.score", { score: quiz.score, asked, pct });
  if (asked >= 5) {
    const prev = Number(store.get(BEST_KEY) ?? "-1");
    if (pct > prev) store.set(BEST_KEY, String(pct));
  }
  showBest($("#quizBestDone"));
  quizXray(false);
  const ul = $("#quizMissed");
  ul.textContent = "";
  if (!quiz.missed.length) ul.appendChild(el("li", { text: tr("quiz.perfect") }));
  for (const ci of [...new Set(quiz.missed)]) {
    ul.appendChild(
      el(
        "li",
        {},
        el("button", {
          type: "button",
          text: quizName(ci),
          onclick: () => {
            setMode("explore");
            select(ci, { focus: true });
          },
        }),
      ),
    );
  }
  state.renderer.selected.fill(0);
  state.renderer.requestRender();
  void a;
}
