/** Loads the MediaPipe trackers once. */

import type { FaceLandmarker, HandLandmarker, ImageSegmenter, PoseLandmarker } from "@mediapipe/tasks-vision";
import { assetRoot } from "./engine";

export interface Trackers {
  face: FaceLandmarker;
  hand: HandLandmarker | null;
  pose: PoseLandmarker | null;
  segmenter: ImageSegmenter | null;
}
let trackersPromise: Promise<Trackers> | null = null;

export async function ensureTrackers(): Promise<Trackers> {
  if (!trackersPromise) {
    trackersPromise = (async () => {
      // Lazy on purpose: MediaPipe loads a multi-megabyte WASM bundle only when
      // live tracking is requested. Static import would pull it into first paint.
      const vision = await import("@mediapipe/tasks-vision");
      const root = assetRoot();
      const fileset = await vision.FilesetResolver.forVisionTasks(new URL("mediapipe/wasm", root).href);
      const faceModel = new URL("models/face_landmarker.task", root).href;
      const handModel = new URL("models/hand_landmarker.task", root).href;
      const poseModel = new URL("models/pose_landmarker_full.task", root).href;
      const segmenterModel = new URL("models/selfie_segmenter.tflite", root).href;

      const mkFace = (delegate: "GPU" | "CPU") =>
        vision.FaceLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: faceModel, delegate },
          runningMode: "VIDEO",
          numFaces: 1,
          outputFacialTransformationMatrixes: true,
          outputFaceBlendshapes: true,
        });
      const mkHand = (delegate: "GPU" | "CPU") =>
        vision.HandLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: handModel, delegate },
          runningMode: "VIDEO",
          numHands: 2,
        });

      const mkPose = (delegate: "GPU" | "CPU") =>
        vision.PoseLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: poseModel, delegate },
          runningMode: "VIDEO",
          numPoses: 1,
          minPoseDetectionConfidence: 0.5,
          minPosePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
          outputSegmentationMasks: true,
        });
      const mkSegmenter = (delegate: "GPU" | "CPU") =>
        vision.ImageSegmenter.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: segmenterModel, delegate },
          runningMode: "VIDEO",
          outputCategoryMask: false,
          outputConfidenceMasks: true,
        });

      let face: FaceLandmarker;
      try {
        face = await mkFace("GPU");
      } catch {
        face = await mkFace("CPU");
      }
      let hand: HandLandmarker | null = null;
      try {
        try {
          hand = await mkHand("GPU");
        } catch {
          hand = await mkHand("CPU");
        }
      } catch {
        hand = null; // the head view still works without hand tracking
      }
      let pose: PoseLandmarker | null = null;
      try {
        try {
          pose = await mkPose("GPU");
        } catch {
          pose = await mkPose("CPU");
        }
      } catch {
        pose = null; // head and hands still work without the body skeleton
      }
      let segmenter: ImageSegmenter | null = null;
      try {
        try {
          segmenter = await mkSegmenter("GPU");
        } catch {
          segmenter = await mkSegmenter("CPU");
        }
      } catch {
        segmenter = null; // pose segmentation remains the fallback torso mask
      }
      return { face, hand, pose, segmenter };
    })().catch((error) => {
      trackersPromise = null;
      throw error;
    });
  }
  return trackersPromise;
}
