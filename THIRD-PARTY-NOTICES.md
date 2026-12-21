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

## Anatomy Atlas 3D (`atlas.html`)

- `public/atlas/bp3d43-lite/index.json`, `meshes.bin` — derived from **BodyParts3D 4.3**,
  © The Database Center for Life Science, licensed under Creative Commons Attribution 4.0
  International (https://creativecommons.org/licenses/by/4.0/). Source: https://lifesciencedb.jp/bp3d/ ,
  as packaged by Open Anatomy Atlas. Changes: meshes simplified with meshoptimizer to about 23% of
  the triangles, positions quantised to 16 bits and normals to 8 bits; names, FMA IDs and hierarchy unchanged.
- `public/atlas/bp3d43-lite/glossary.json` — Latin names and definitions from the **Z-Anatomy** glossary,
  CC BY-SA 4.0; definition texts come from Wikipedia (CC BY-SA) and link to their source articles.
- The full-resolution BodyParts3D 4.3 (CC BY 4.0) and Z-Anatomy (CC BY-SA 4.0, commercial-safe build)
  atlases are not bundled; they are streamed on request from https://cognitionlabsnuc.github.io/open-anatomy-atlas/ .
- Descriptions shown in the inspector are fetched live from Wikipedia (CC BY-SA) and link to their article.
- The atlas renderer, data model and UI (`src/atlas/`) are adapted from **Open Anatomy Atlas** —
  MIT License, Copyright (c) 2026 Cognition Lab, Shiv Nadar University Chennai, and Open Anatomy Atlas
  contributors — https://github.com/CognitionLabSNUC/open-anatomy-atlas

## Tracking models

- `public/models/face_landmarker.task`, `hand_landmarker.task`, `pose_landmarker_full.task` —
  Google MediaPipe models, Apache License 2.0 —
  https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker
- `public/models/selfie_segmenter.tflite` — Google MediaPipe Image Segmenter model,
  Apache License 2.0 —
  https://ai.google.dev/edge/mediapipe/solutions/vision/image_segmenter

## Typefaces

Bundled in `public/assets/fonts/` as WOFF2, trimmed to Latin and Vietnamese characters and to the weight axis.
All three are licensed under the SIL Open Font License 1.1 — https://openfontlicense.org

- **Momo Trust Sans** — Copyright 2024 The Momo Trust Project Authors — https://github.com/typeassociates/MomoTrustSans
- **Google Sans** — Copyright 2025 The Google Sans Project Authors — https://github.com/googlefonts/googlesans
- **Roboto** — Copyright 2011 The Roboto Project Authors — https://github.com/googlefonts/roboto-classic

## Software libraries

- Three.js — MIT License — https://threejs.org
- MediaPipe Tasks Vision — Apache License 2.0 — https://developers.google.com/mediapipe
- meshoptimizer — MIT License — https://github.com/zeux/meshoptimizer (mesh simplification and the meshopt codec)
- Vite — MIT License — https://vitejs.dev
- Vitest — MIT License — https://vitest.dev
