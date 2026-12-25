/** The tracking readout. */

import type { TrackingMetrics } from "@/types/common.types";
import { dataEl } from "../app/dom";
import { state } from "../app/state";
import { type MessageKey, t } from "../i18n";
import { recordTelemetry } from "../session/telemetryBridge";
import { organDisplayName, updatePointerState } from "./organPointer";

export function renderReadout(m: TrackingMetrics): void {
  state.lastMetrics = m;
  recordTelemetry(m);
  updatePointerState(m);
  if (!state.settings.showdata) return;
  const pad = (key: string) => (key + "                  ").slice(0, 18);
  const rows: [string, string][] = [];
  if (m.faceFound) {
    rows.push(
      [t(state.locale, "readout.face"), t(state.locale, "readout.tracked", { n: m.facePointCount })],
      [t(state.locale, "readout.distance"), t(state.locale, "readout.distanceValue", { cm: m.distanceCm })],
      [
        t(state.locale, "readout.angles"),
        t(state.locale, "readout.anglesValue", { yaw: `${m.yawDeg}°`, pitch: `${m.pitchDeg}°`, roll: `${m.rollDeg}°` }),
      ],
      [t(state.locale, "readout.jaw"), m.jawOpen.toFixed(2)],
      [
        t(state.locale, "readout.screenFit"),
        t(state.locale, "readout.screenFitValue", {
          s: m.fitScale.toFixed(3),
          x: m.fitX.toFixed(3),
          y: m.fitY.toFixed(3),
        }),
      ],
    );
  } else {
    rows.push([t(state.locale, "readout.face"), t(state.locale, "readout.notFound")]);
  }
  rows.push([
    t(state.locale, "readout.hands"),
    m.hands.length
      ? m.hands.map((side) => t(state.locale, side === "left" ? "readout.left" : "readout.right")).join(" + ")
      : t(state.locale, "readout.none"),
  ]);
  const b = m.body;
  rows.push([
    t(state.locale, "readout.body"),
    b.found
      ? t(state.locale, "readout.bodyValue", {
          coverage: t(state.locale, `readout.coverage.${b.coverage}` as MessageKey),
          n: b.visibleJoints,
          vis: b.visibilityMean.toFixed(2),
        })
      : t(state.locale, "readout.coverage.none"),
  ]);
  if (b.found) {
    const deg = (v: number | null) => (v === null ? "—" : `${v}°`);
    rows.push([t(state.locale, "readout.posture"), `${deg(b.shoulderTiltDeg)} / ${deg(b.torsoLeanDeg)} / ${deg(b.turnDeg)}`]);
    rows.push([t(state.locale, "readout.joints"), [...b.elbowDeg, ...b.kneeDeg].map(deg).join("  ")]);
    rows.push([
      t(state.locale, "readout.detection"),
      t(state.locale, "readout.detectionValue", {
        score: Math.round(b.detectionScore * 100),
        vis: b.detection.visibility.toFixed(2),
        reproj: b.detection.reprojection === null ? "—" : b.detection.reprojection.toFixed(2),
        anat: b.detection.anatomical.toFixed(2),
      }),
    ]);
    if (b.torsoWidthCm !== null || b.waistWidthCm !== null) {
      rows.push([
        t(state.locale, "readout.torsoWidth"),
        t(state.locale, "readout.torsoWidthValue", {
          chest: b.torsoWidthCm === null ? "—" : b.torsoWidthCm.toFixed(1),
          waist: b.waistWidthCm === null ? "—" : b.waistWidthCm.toFixed(1),
          source: b.torsoWidthSource,
        }),
      ]);
    }
  }
  if (state.vlmCalibration) {
    rows.push([
      t(state.locale, "readout.vlm"),
      t(state.locale, "readout.vlmValue", {
        score: Math.round(state.vlmCalibration.overlayAlignmentScore * 100),
        type: t(state.locale, `ai.habitus.${state.vlmCalibration.bodyType}` as MessageKey),
        x: state.vlmCalibration.torsoScaleAdjustment.scaleX.toFixed(2),
        y: state.vlmCalibration.torsoScaleAdjustment.scaleY.toFixed(2),
        z: state.vlmCalibration.torsoScaleAdjustment.scaleZ.toFixed(2),
      }),
    ]);
  }
  if (m.pointerOrgan) rows.push([t(state.locale, "readout.pointer"), organDisplayName(m.pointerOrgan)]);
  rows.push([t(state.locale, "readout.skullFrom"), t(state.locale, `readout.skull.${b.headSource}` as MessageKey)]);
  if (m.indexTip) {
    rows.push([t(state.locale, "readout.indexTip"), `${m.indexTip[0].toFixed(2)}, ${m.indexTip[1].toFixed(2)}`]);
  }
  rows.push([
    t(state.locale, "readout.layers"),
    m.layers.map((key) => t(state.locale, `layer.${key}` as MessageKey)).join(", ") || t(state.locale, "readout.none"),
  ]);
  rows.push([t(state.locale, "readout.speed"), t(state.locale, "readout.fpsValue", { fps: m.fps })]);
  dataEl.textContent = rows.map(([key, value]) => pad(key) + value).join("\n");
}
