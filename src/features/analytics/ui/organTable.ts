/** Accuracy table per organ. */

import { ORGAN_BY_ID, ORGAN_SYSTEMS } from "@/constants/organs";
import { organDisplayName } from "@/services/telemetry";
import { $, badge, fmtTime } from "../dom";
import { t } from "../i18n";
import { latestFrame, state } from "../state";

export function meanOf(values: readonly (number | null)[]): number | null {
  const valid = values.filter((v): v is number => v !== null && Number.isFinite(v));
  return valid.length ? valid.reduce((a, b) => a + b, 0) / valid.length : null;
}

export function renderOrganTable(): void {
  const body = $("organBody");
  body.textContent = "";
  const latest = latestFrame();
  const scores = latest?.organScores ?? {};
  const ids = Object.keys(scores);
  const metaEl = $("tableMeta");
  metaEl.textContent = latest ? t("table.meta", { n: ids.length, t: fmtTime(latest.timestamp) }) : "";
  if (!ids.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 6;
    td.className = "small";
    td.textContent = t("table.empty");
    tr.append(td);
    body.append(tr);
    return;
  }
  ids.sort((a, b) => {
    const order = (id: string) => {
      const key = ORGAN_BY_ID[id]?.system ?? "";
      return key;
    };
    return order(a).localeCompare(order(b)) || organDisplayName(a, state.locale).localeCompare(organDisplayName(b, state.locale));
  });
  for (const id of ids) {
    const score = scores[id];
    const def = ORGAN_BY_ID[id];
    const tr = document.createElement("tr");

    const organTd = document.createElement("td");
    organTd.className = "organ";
    organTd.textContent = organDisplayName(id, state.locale);
    tr.append(organTd);

    const systemTd = document.createElement("td");
    const sys = document.createElement("span");
    sys.className = "an-system";
    const dot = document.createElement("i");
    const systemKey = def?.system ?? score.system;
    const info = systemKey ? ORGAN_SYSTEMS[systemKey] : undefined;
    dot.style.background = info?.color ?? "var(--dim)";
    sys.append(dot, document.createTextNode(info ? info.name[state.locale] : "—"));
    systemTd.append(sys);
    tr.append(systemTd);

    const confTd = document.createElement("td");
    const conf = document.createElement("div");
    conf.className = "an-conf";
    const bar = document.createElement("span");
    bar.className = "an-conf-bar";
    const fill = document.createElement("i");
    fill.style.width = `${Math.round(Math.max(0, Math.min(1, score.confidence)) * 100)}%`;
    fill.style.background =
      score.confidence >= 0.85 ? "var(--ok)" : score.confidence >= 0.65 ? "var(--warn-ink)" : "var(--bad)";
    bar.append(fill);
    const val = document.createElement("b");
    val.textContent = `${Math.round(score.confidence * 100)}%`;
    conf.append(bar, val);
    confTd.append(conf);
    tr.append(confTd);

    const occTd = document.createElement("td");
    occTd.append(badge(score.isOccluded ? "warn" : "pass"));
    occTd.lastElementChild!.textContent = score.isOccluded ? t("yes") : t("no");
    occTd.firstElementChild!.className = `badge ${score.isOccluded ? "warn" : "pass"}`;
    // Use explicit label instead of PASS/WARN text for yes/no columns.
    const occBadge = occTd.firstElementChild as HTMLElement;
    occBadge.textContent = score.isOccluded ? t("yes") : t("no");
    tr.append(occTd);

    const boundsTd = document.createElement("td");
    const boundsBadge = badge(score.inBounds ? "pass" : "fail");
    boundsBadge.textContent = score.inBounds ? t("yes") : t("no");
    boundsTd.append(boundsBadge);
    tr.append(boundsTd);

    const noteTd = document.createElement("td");
    noteTd.className = "small";
    noteTd.textContent =
      score.containment === null || score.containment === undefined
        ? t("table.noteNoMask")
        : t("table.noteMask", { v: score.containment.toFixed(0) });
    tr.append(noteTd);

    body.append(tr);
  }
}
