# Third-party notices

## Anatomy data

BodyParts3D — © The Database Center for Life Science (DBCLS), licensed under
Creative Commons Attribution-Share Alike 2.1 Japan.

- Source: https://dbarchive.biosciencedbc.jp/en/bodyparts3d/desc.html
- Changes: meshes simplified and re-aligned (inherited from the reference X-Ray Mirror dataset).
- The files in `public/assets/anatomy/` (and the descriptions in `src/core/anatomy.ts`)
  are derived from that dataset and are distributed under the same CC BY-SA 2.1 Japan license.
- The body skeleton below the head (`src/engine/bodyGeometry.ts`) is procedural and written for
  this project from textbook adult proportions; it is not derived from BodyParts3D.

## Tracking models

- `public/models/face_landmarker.task`, `hand_landmarker.task`, `pose_landmarker_full.task` —
  Google MediaPipe models, Apache License 2.0 —
  https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker
- `public/models/selfie_segmenter.tflite` — Google MediaPipe Image Segmenter model,
  Apache License 2.0 —
  https://ai.google.dev/edge/mediapipe/solutions/vision/image_segmenter

## Software libraries

- Three.js — MIT License — https://threejs.org
- MediaPipe Tasks Vision — Apache License 2.0 — https://developers.google.com/mediapipe
- Vite — MIT License — https://vitejs.dev
- Vitest — MIT License — https://vitest.dev
