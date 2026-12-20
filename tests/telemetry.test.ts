import { describe, expect, it } from "vitest";
import type { MaskLike } from "../src/core/detection";
import {
  TelemetryBuffer,
  containmentRate,
  exportFramesCsv,
  exportSessionJson,
  exportSummaryMarkdown,
  gradeMetric,
  organConfidence,
  overallAccuracy,
  percentile,
  summarizeFrames,
  torsoMaskIoU,
  type FrameMetrics,
} from "../src/core/telemetry";

function frame(i: number, overrides: Partial<FrameMetrics> = {}): FrameMetrics {
  return {
    timestamp: 1000 + i * 100,
    fps: 30,
    latencyMs: { inference: 12, render: 6, total: 18 + i },
    pose: { detectionScore: 0.95, avgVisibility: 0.92, reprojectionErrorPx: 4, jitterPx: 0.8 },
    anatomy: { torsoContainmentRate: 99, torsoIoU: 0.9, vlmAlignmentScore: 80 },
    organScores: {
      heart: { confidence: 0.9, isOccluded: false, inBounds: true, containment: 100 },
      liver: { confidence: 0.8, isOccluded: false, inBounds: true, containment: 95 },
    },
    ...overrides,
  };
}

describe("telemetry buffer & grading", () => {
  it("keeps only the newest N frames in order", () => {
    const buf = new TelemetryBuffer<number>(3);
    for (let i = 1; i <= 5; i++) buf.push(i);
    expect(buf.length).toBe(3);
    expect(buf.toArray()).toEqual([3, 4, 5]);
    expect(buf.latest()).toBe(5);
    buf.clear();
    expect(buf.length).toBe(0);
    expect(buf.latest()).toBeUndefined();
  });

  it("grades all seven metrics with the published threshold table", () => {
    expect(gradeMetric("detectionScore", 90)).toBe("pass");
    expect(gradeMetric("detectionScore", 80)).toBe("warn");
    expect(gradeMetric("detectionScore", 74.9)).toBe("fail");
    expect(gradeMetric("containmentRate", 98)).toBe("pass");
    expect(gradeMetric("containmentRate", 95)).toBe("warn");
    expect(gradeMetric("containmentRate", 91)).toBe("fail");
    expect(gradeMetric("torsoIoU", 0.86)).toBe("pass");
    expect(gradeMetric("torsoIoU", 0.72)).toBe("warn");
    expect(gradeMetric("torsoIoU", 0.69)).toBe("fail");
    expect(gradeMetric("reprojectionErrorPx", 8)).toBe("pass");
    expect(gradeMetric("reprojectionErrorPx", 12)).toBe("warn");
    expect(gradeMetric("reprojectionErrorPx", 19)).toBe("fail");
    expect(gradeMetric("jitterPx", 1.5)).toBe("pass");
    expect(gradeMetric("jitterPx", 2.5)).toBe("warn");
    expect(gradeMetric("jitterPx", 3.6)).toBe("fail");
    expect(gradeMetric("latencyTotalMs", 33)).toBe("pass");
    expect(gradeMetric("latencyTotalMs", 40)).toBe("warn");
    expect(gradeMetric("latencyTotalMs", 56)).toBe("fail");
    expect(gradeMetric("fps", 30)).toBe("pass");
    expect(gradeMetric("fps", 24)).toBe("warn");
    expect(gradeMetric("fps", 19)).toBe("fail");
    expect(gradeMetric("fps", null)).toBe("none");
  });

  it("combines organ confidence with normalized weights", () => {
    expect(organConfidence(1, 1, 1)).toBeCloseTo(1, 6);
    expect(organConfidence(0, 0, 0)).toBe(0);
    // Weights renormalize when reprojection has no mask value.
    expect(organConfidence(1, null, 0)).toBeCloseTo(0.4 / 0.7, 6);
  });

  it("computes a bounded overall accuracy score", () => {
    const good = overallAccuracy({
      detectionScore: 0.95,
      containmentRate: 99,
      torsoIoU: 0.9,
      jitterPx: 0.8,
      latencyTotalMs: 18,
      fps: 30,
    }, 4);
    const poor = overallAccuracy({
      detectionScore: 0.5,
      containmentRate: 70,
      torsoIoU: 0.4,
      jitterPx: 6,
      latencyTotalMs: 80,
      fps: 10,
    }, 30);
    expect(good).toBeGreaterThan(85);
    expect(poor).toBeLessThan(50);
    expect(good).toBeGreaterThan(poor);
  });
});

describe("mask containment & torso IoU", () => {
  // Left half of the mask is occupied.
  const data = new Float32Array(40 * 20);
  for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) data[y * 40 + x] = 0.9;
  const mask: MaskLike = { data, width: 40, height: 20 };

  it("measures the percentage of samples inside the person mask", () => {
    expect(containmentRate([{ x: 0.2, y: 0.5 }, { x: 0.4, y: 0.5 }, { x: 0.6, y: 0.5 }], mask)).toBeCloseTo(66.666, 1);
    expect(containmentRate([], mask)).toBeNull();
    expect(containmentRate([{ x: 0.2, y: 0.5 }], null)).toBeNull();
  });

  it("computes IoU between the torso polygon and the mask grid", () => {
    // A polygon occupying exactly the left half of the stage should overlap the mask perfectly.
    const half = [{ x: 0, y: 0 }, { x: 0.5, y: 0 }, { x: 0.5, y: 1 }, { x: 0, y: 1 }];
    expect(torsoMaskIoU(half, mask)).toBeCloseTo(1, 2);
    // A polygon on the empty right half has zero intersection and union > 0.
    const other = [{ x: 0.6, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0.6, y: 1 }];
    expect(torsoMaskIoU(other, mask)).toBeCloseTo(0, 5);
    expect(torsoMaskIoU(half.slice(0, 2), mask)).toBeNull();
  });
});

describe("session summary & exports", () => {
  it("aggregates averages, p95 latency and occlusion events", () => {
    const frames = [
      frame(0),
      frame(1, { organScores: { heart: { confidence: 0.8, isOccluded: true, inBounds: true, containment: 80 } } }),
      frame(2, { organScores: { heart: { confidence: 0.85, isOccluded: false, inBounds: true, containment: 95 } } }),
    ];
    expect(percentile([10, 20, 30, 40, 50], 95)).toBe(50);
    const summary = summarizeFrames(frames, { sessionId: "test", modelVersion: "v-test" });
    expect(summary).not.toBeNull();
    expect(summary!.durationSec).toBeCloseTo(0.2, 5);
    expect(summary!.totalFrames).toBe(3);
    expect(summary!.averages.latencyTotalMs).toBeCloseTo(19, 5);
    expect(summary!.p95LatencyMs).toBeCloseTo(20, 5);
    expect(summary!.occlusionEventsCount).toBe(1);
    expect(summary!.averages.detectionScore).toBeCloseTo(0.95, 5);
    expect(summary!.organAverages!.heart.confidence).toBeCloseTo((0.9 + 0.8 + 0.85) / 3, 5);
    expect(summary!.organAverages!.heart.occludedFraction).toBeCloseTo(1 / 3, 5);
  });

  it("exports CSV, JSON and Markdown reports", () => {
    const frames = [frame(0), frame(1)];
    const csv = exportFramesCsv(frames);
    expect(csv.split("\n")[0]).toContain("detection_score");
    expect(csv.split("\n")[0]).toContain("organ.heart.confidence");
    expect(csv.split("\n").length).toBe(3);
    const summary = summarizeFrames(frames, { sessionId: "s1", modelVersion: "v-test" })!;
    const json = JSON.parse(exportSessionJson(summary, frames)) as { summary: { sessionId: string }; frames: FrameMetrics[] };
    expect(json.summary.sessionId).toBe("s1");
    expect(json.frames).toHaveLength(2);
    const md = exportSummaryMarkdown(summary, frames, "vi");
    expect(md).toContain("X-Ray Cam Analytics (s1)");
    expect(md).toContain("Detection Score");
    expect(md).toContain("Tim");
  });
});
