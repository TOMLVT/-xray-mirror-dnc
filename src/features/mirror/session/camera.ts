/** Live camera mode. */

import { BODY_RIG_LAYERS, bodyRigWanted } from "@/services/settings";
import { $, intro, stage, startBtn, video } from "../app/dom";
import { state } from "../app/state";
import type { MirrorEngine } from "../engine/MirrorEngine";
import { type BodyInput, type BodyMask, downsampleMask } from "../engine/mask";
import { type MessageKey, t } from "../i18n";
import { applyCoverToLandmarks, coverCrop } from "../tracking/cover";
import { loadPatientDemo } from "../ui/patientPanel";
import { setMode, setStatus } from "../ui/status";
import { ensureEngine } from "./engine";
import { ensureTrackers, type Trackers } from "./trackers";

export function stopLoop(): void {
  if (state.rafId) cancelAnimationFrame(state.rafId);
  state.rafId = 0;
}

export function stopCameraStream(): void {
  const stream = video.srcObject;
  if (stream instanceof MediaStream) {
    for (const track of stream.getTracks()) track.stop();
  }
  video.srcObject = null;
}

/** Visible source region for the cover-fitted camera video, in normalized source coordinates. */
function currentVideoCrop(eng: MirrorEngine) {
  return coverCrop(video.videoWidth, video.videoHeight, eng.width, eng.height);
}

function startLiveLoop(eng: MirrorEngine, trackers: Trackers): void {
  stopLoop();
  let lastTime = -1;
  let lostAt = 0;
  let maskBuf: BodyMask | undefined;
  let segBuf: BodyMask | undefined;

  const tick = () => {
    state.rafId = requestAnimationFrame(tick);
    if (video.readyState < 2 || video.currentTime === lastTime) return;
    lastTime = video.currentTime;
    const now = performance.now();

    let faceLms: readonly { x: number; y: number; z?: number }[] | null = null;
    let hands: readonly { x: number; y: number; z?: number }[][] = [];
    let sides: boolean[] = [];
    let body: BodyInput | null = null;
    const inferenceStart = performance.now();
    // On phones the stage fills the viewport while the camera stays 16:9; map
    // every normalized landmark into the portion CSS object-fit: cover shows.
    const crop = currentVideoCrop(eng);
    try {
      const faceResult = trackers.face.detectForVideo(video, now);
      faceLms = faceResult.faceLandmarks?.[0] ?? null;
      if (faceLms) applyCoverToLandmarks(faceLms, crop);
      const matrix = faceResult.facialTransformationMatrixes?.[0];
      if (faceLms && matrix) {
        let jaw = 0;
        const blendshapes = faceResult.faceBlendshapes?.[0];
        if (blendshapes) {
          for (const category of blendshapes.categories) {
            if (category.categoryName === "jawOpen") jaw = category.score ?? 0;
          }
        }
        eng.updateHead(matrix.data, faceLms, jaw);
        lostAt = 0;
      } else {
        faceLms = null;
        if (!lostAt) lostAt = now;
        if (now - lostAt > 250) eng.clearHead();
      }
      if (trackers.hand && (state.settings.hands || state.settings.reveal === "lens" || state.settings.showdata)) {
        const handResult = trackers.hand.detectForVideo(video, now);
        const detected = handResult.landmarks ?? [];
        const handedness = handResult.handedness ?? handResult.handednesses ?? [];
        // The tracker names hands as if the picture were mirrored; ours is not, so the names are swapped.
        sides = detected.map((_, i) => handedness[i]?.[0]?.categoryName === "Left");
        for (const hand of detected) applyCoverToLandmarks(hand, crop);
        hands = detected;
      }
      let torsoMask: BodyMask | null = null;
      if (trackers.segmenter && bodyRigWanted(state.settings)) {
        // Image Segmenter runs alongside the pose model and gives a person mask
        // used to measure the actual torso silhouette width (Layer 1 geometry).
        trackers.segmenter.segmentForVideo(video, now, (segResult) => {
          const masks = segResult.confidenceMasks;
          const person = masks && masks.length > 1 ? masks[masks.length - 1] : masks?.[0];
          if (person) {
            segBuf = downsampleMask(person.getAsFloat32Array(), person.width, person.height, 192, segBuf, crop);
            torsoMask = segBuf;
          }
        });
      }
      if (trackers.pose && bodyRigWanted(state.settings)) {
        // Masks only live inside the callback, so the veil copy is made here (downsampled, reused buffer).
        const wantMask = state.settings.real < 0.98;
        trackers.pose.detectForVideo(video, now, (poseResult) => {
          const lms = poseResult.landmarks?.[0] ?? null;
          let mask: BodyMask | null = null;
          const m = poseResult.segmentationMasks?.[0];
          if (lms && m && wantMask) {
            maskBuf = downsampleMask(m.getAsFloat32Array(), m.width, m.height, 192, maskBuf, crop);
            mask = maskBuf;
          }
          if (lms) applyCoverToLandmarks(lms, crop);
          body = { lms, mask: mask ?? torsoMask, torsoMask: torsoMask ?? mask };
        });
      }
    } catch (error) {
      setStatus("status.trackerError", "bad", { msg: error instanceof Error ? error.message : String(error) });
      return;
    }

    state.lastInferenceMs = performance.now() - inferenceStart;
    const renderStart = performance.now();
    eng.renderFrame(now, faceLms, hands, sides, body);
    state.lastRenderMs = performance.now() - renderStart;
    const coverage = eng.bodyCoverage;
    if (coverage === "full") {
      setStatus(eng.headMode === "pose" ? "status.bodyFar" : "status.bodyFull", "ok");
    } else if (coverage === "torso") {
      setStatus("status.bodyTorso", "ok");
    } else if (coverage === "upper") {
      setStatus("status.bodyUpper", "ok");
    } else if (eng.headFound) {
      setStatus(hands.length ? "status.trackingHeadHands" : "status.trackingHead", "ok");
    } else if (hands.length) {
      setStatus("status.handOnly", "ok");
    } else {
      setStatus("status.noFace", "bad");
    }
  };
  tick();
}

export async function startCamera(): Promise<void> {
  startBtn.disabled = true;
  stopLoop();
  let stageKey: "camera" | "engine" | "trackers" = "camera";
  let stream: MediaStream | null = null;
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error(t(state.locale, "error.noCamera"));
    setStatus("status.asking", "");
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
    video.srcObject = stream;
    await video.play();
    if (video.videoWidth && video.videoHeight) {
      stage.style.setProperty("--ar", (video.videoWidth / video.videoHeight).toFixed(4));
    }
    intro.hidden = true;
    stageKey = "engine";
    setStatus("status.loadingAnatomy", "");
    const eng = await ensureEngine();
    const rect = stage.getBoundingClientRect();
    eng.resize(rect.width, rect.height);
    stageKey = "trackers";
    setStatus("status.loadingTrackers", "");
    const trackers = await ensureTrackers();
    stage.dataset.segmenter = trackers.segmenter ? "on" : "off";
    if (!trackers.hand) $<HTMLInputElement>("L_hands").disabled = true;
    if (!trackers.pose) {
      for (const key of BODY_RIG_LAYERS) $<HTMLInputElement>("L_" + key).disabled = true;
    }
    setMode("live");
    startLiveLoop(eng, trackers);
    if (state.settings.organSource === "patient" && !state.patientStudy) void loadPatientDemo();
  } catch (error) {
    startBtn.disabled = false;
    intro.hidden = false;
    setMode("idle");
    if (stream) {
      for (const track of stream.getTracks()) track.stop();
      video.srcObject = null;
    }
    const name = (error as { name?: string } | null)?.name;
    const denied = name === "NotAllowedError" || name === "SecurityError";
    const msg = error instanceof Error ? error.message : String(error);
    if (denied) {
      setStatus("status.cameraBlocked", "bad");
    } else {
      setStatus("status.loadFailed", "bad", { stage: t(state.locale, `stage.${stageKey}` as MessageKey), msg });
    }
  }
}

/** Leave demo/camera mode and return to the start screen. */
export function stopSession(): void {
  stopLoop();
  stopCameraStream();
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  intro.hidden = false;
  startBtn.disabled = false;
  setMode("idle");
  setStatus("status.initial", "");
}
