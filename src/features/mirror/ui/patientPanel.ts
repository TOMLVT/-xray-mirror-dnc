/** Patient scan (CT/MRI) panel: loading a study and showing its data. */

import { structureName } from "@/constants/anatomy";
import { organSourceButtons, patientBadgeEl, patientBoxEl, patientInfoEl, patientStateEl, patientStatusEl } from "../app/dom";
import { persist, state } from "../app/state";
import { type MessageKey, t } from "../i18n";
import type { LoadedPatientStudy } from "../patient/patientLoader";
import { syncUI } from "./settingsPanel";

let patientError: string | null = null;

function fmtMm(value: number, digits = 1): string {
  return Number.isFinite(value) ? value.toFixed(digits) : "—";
}

function registrationStatusText(study: LoadedPatientStudy): string {
  const reg = study.registration;
  if (reg.status === "not_registered") return t(state.locale, "patient.reg.not_registered");
  if (!reg.independentCheck) return t(state.locale, "patient.reg.no_independent_check");
  if (reg.gatePassed && reg.treMm !== null) {
    return t(state.locale, "patient.reg.ok", { tre: fmtMm(reg.treMm), limit: fmtMm(reg.thresholdMm) });
  }
  return t(state.locale, "patient.reg.tre_exceeds_threshold", {
    tre: reg.treMm !== null ? fmtMm(reg.treMm) : "—",
    limit: fmtMm(reg.thresholdMm),
  });
}

function buildPatientInfo(study: LoadedPatientStudy): DocumentFragment {
  const m = study.manifest;
  const reg = study.registration;
  const frag = document.createDocumentFragment();
  const dl = document.createElement("dl");
  dl.className = "patient-dl";
  const addRow = (labelKey: MessageKey, value: string) => {
    const row = document.createElement("div");
    const dt = document.createElement("dt");
    const dd = document.createElement("dd");
    dt.textContent = t(state.locale, labelKey);
    dd.textContent = value;
    row.append(dt, dd);
    dl.append(row);
  };
  addRow("patient.field.study", m.study_id);
  const sourceKind = m.source.synthetic ? t(state.locale, "patient.syntheticTag") : t(state.locale, "patient.realTag");
  addRow(
    "patient.field.source",
    m.source.modality === "synthetic" ? sourceKind : `${m.source.modality} · ${sourceKind}`,
  );
  const segParts = [m.segmentation.model, m.segmentation.task, m.segmentation.version].filter(Boolean);
  addRow("patient.field.model", segParts.join(" · "));
  addRow("patient.field.review", t(state.locale, `patient.review.${m.segmentation.review_status}` as MessageKey));
  addRow("patient.field.organs", String(m.organs.length));
  addRow("patient.field.registration", registrationStatusText(study));
  const treText =
    reg.treMm !== null && reg.treMaxMm !== null
      ? t(state.locale, "patient.treValue", { rms: fmtMm(reg.treMm), max: fmtMm(reg.treMaxMm) })
      : t(state.locale, "patient.treNone");
  addRow("patient.field.tre", treText);
  addRow("patient.field.gate", t(state.locale, "patient.gateValue", { limit: fmtMm(reg.thresholdMm) }));
  const transformKind: MessageKey =
    reg.transformSource === "provided"
      ? "patient.transform.provided"
      : reg.transformSource === "fitted"
        ? "patient.transform.fitted"
        : "patient.transform.none";
  addRow("patient.field.transform", t(state.locale, transformKind));
  addRow(
    "patient.field.overlay",
    t(state.locale, study.overlayAllowed ? "patient.overlayAllowed" : "patient.overlayDisabled"),
  );
  frag.append(dl);
  const details = document.createElement("details");
  details.className = "patient-organs";
  const summary = document.createElement("summary");
  summary.textContent = t(state.locale, "patient.organList");
  const ul = document.createElement("ul");
  for (const organ of m.organs) {
    const li = document.createElement("li");
    const strong = document.createElement("strong");
    strong.textContent = structureName(organ.label, state.locale);
    const span = document.createElement("span");
    const volume =
      organ.measurements.volume_ml !== null
        ? t(state.locale, "patient.volumeValue", { v: organ.measurements.volume_ml.toFixed(1) })
        : t(state.locale, "patient.notMeasured");
    const bbox = organ.measurements.bbox_size_mm
      ? t(state.locale, "patient.bboxValue", {
          x: Math.round(organ.measurements.bbox_size_mm[0]),
          y: Math.round(organ.measurements.bbox_size_mm[1]),
          z: Math.round(organ.measurements.bbox_size_mm[2]),
        })
      : t(state.locale, "patient.notMeasured");
    span.textContent = `${t(state.locale, "patient.volume")}: ${volume} · ${t(state.locale, "patient.bbox")}: ${bbox}`;
    li.append(strong, span);
    ul.append(li);
  }
  details.append(summary, ul);
  frag.append(details);
  return frag;
}

export function renderPatientPanel(): void {
  for (const button of organSourceButtons) {
    const on = button.dataset.organSource === state.settings.organSource;
    button.classList.toggle("on", on);
    button.setAttribute("aria-pressed", String(on));
  }
  if (state.patientLoading) {
    patientStateEl.className = "patient-state small";
    patientStateEl.textContent = t(state.locale, "patient.loading");
  } else if (patientError) {
    patientStateEl.className = "patient-state small error";
    patientStateEl.textContent = t(state.locale, "patient.error", { msg: patientError });
  } else if (state.patientStudy) {
    patientStateEl.className = "patient-state small ok";
    patientStateEl.textContent = t(state.locale, "patient.loaded", {
      id: state.patientStudy.manifest.study_id,
      n: state.patientStudy.organs.length,
    });
  } else {
    patientStateEl.className = "patient-state small";
    patientStateEl.textContent = t(state.locale, "patient.idle");
  }

  patientInfoEl.textContent = "";
  patientInfoEl.hidden = !state.patientStudy;
  if (state.patientStudy) patientInfoEl.append(buildPatientInfo(state.patientStudy));

  const box = patientBoxEl;
  box.classList.remove("patient-box-pass", "patient-box-warn");
  if (!state.patientStudy) {
    patientBadgeEl.textContent = t(state.locale, "patient.badgeIdle");
    patientStatusEl.textContent = t(state.locale, "patient.statusIdle");
    return;
  }
  const m = state.patientStudy.manifest;
  box.classList.add(state.patientStudy.overlayAllowed ? "patient-box-pass" : "patient-box-warn");
  patientBadgeEl.textContent = t(
    state.locale,
    m.source.synthetic
      ? "patient.badgeSynthetic"
      : state.patientStudy.overlayAllowed
        ? "patient.badgePatient"
        : "patient.badgeGated",
  );
  const segStatus = t(state.locale, `patient.seg.${m.segmentation.status}` as MessageKey);
  const review = t(state.locale, `patient.review.${m.segmentation.review_status}` as MessageKey);
  const model = [m.segmentation.model, m.segmentation.task, m.segmentation.version].filter(Boolean).join(" ");
  const parts = [
    t(state.locale, "patient.statusLoaded", {
      model,
      segStatus,
      review,
      regStatus: registrationStatusText(state.patientStudy),
    }),
  ];
  if (m.source.synthetic) parts.push(t(state.locale, "patient.statusSynthetic"));
  if (state.settings.organSource === "reference") parts.push(t(state.locale, "patient.hintSwitch"));
  patientStatusEl.textContent = parts.join(" ");
}

export async function loadPatientDemo(): Promise<void> {
  if (state.patientLoading) return;
  if (!state.engine) {
    patientError = t(state.locale, "patient.noEngine");
    renderPatientPanel();
    return;
  }
  state.patientLoading = true;
  patientError = null;
  renderPatientPanel();
  try {
    const study = await state.engine.loadPatientStudy({ url: "./patient-studies/demo/manifest.json" });
    state.patientStudy = study;
    if (study.overlayAllowed) state.settings.organSource = "patient";
    persist();
    syncUI();
    state.engine?.refresh();
  } catch (error) {
    patientError = error instanceof Error ? error.message : String(error);
  } finally {
    state.patientLoading = false;
    renderPatientPanel();
  }
}

export async function loadPatientFiles(files: FileList | File[]): Promise<void> {
  const list = Array.from(files);
  if (!list.length || state.patientLoading) return;
  if (!state.engine) {
    patientError = t(state.locale, "patient.noEngine");
    renderPatientPanel();
    return;
  }
  state.patientLoading = true;
  patientError = null;
  renderPatientPanel();
  try {
    if (!list.some((file) => /\.json$/i.test(file.name))) throw new Error(t(state.locale, "patient.needManifest"));
    const study = await state.engine.loadPatientStudy({ files: list });
    state.patientStudy = study;
    if (study.overlayAllowed) state.settings.organSource = "patient";
    persist();
    syncUI();
    state.engine?.refresh();
  } catch (error) {
    patientError = error instanceof Error ? error.message : String(error);
  } finally {
    state.patientLoading = false;
    renderPatientPanel();
  }
}
