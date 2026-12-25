# Third-party notices

## Anatomy data

BodyParts3D — © The Database Center for Life Science (DBCLS), licensed under
Creative Commons Attribution-Share Alike 2.1 Japan.

- Source: https://dbarchive.biosciencedbc.jp/en/bodyparts3d/desc.html
- Changes: meshes simplified and re-aligned (inherited from the reference X-Ray Mirror dataset).
- The files in `public/assets/anatomy/` (and the descriptions in `src/constants/anatomy.ts`)
  are derived from that dataset and are distributed under the same CC BY-SA 2.1 Japan license.
- The body skeleton below the head (`src/features/mirror/engine/bodyGeometry.ts`) is procedural and written for
  this project from textbook adult proportions; it is not derived from BodyParts3D.

## Anatomy Atlas 3D (`atlas.html`)

- `public/atlas/bp3d43-lite/index.json`, `meshes.bin` — derived from **BodyParts3D 4.3**,
  © The Database Center for Life Science, licensed under Creative Commons Attribution 4.0
  International (https://creativecommons.org/licenses/by/4.0/). Source: https://lifesciencedb.jp/bp3d/ ,
  as packaged by Open Anatomy Atlas. Changes: meshes simplified with meshoptimizer to about 23% of
  the triangles, positions quantised to 16 bits and normals to 8 bits; names, FMA IDs and hierarchy unchanged.
- `public/atlas/bp3d-catalog/` — the catalogue of the **BodyParts3D/Anatomography** site (14 data versions, both trees),
  "BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International"
  (https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html ; the site's own pages still show CC BY-SA 2.1 Japan).
  Source: https://lifesciencedb.jp/bp3d/ , read with `tools/build-bp3d-catalog.mjs`. Names, ids, volumes, positions and
  densities are unchanged; Vietnamese names are added by the app. The names and definitions in it come from the
  **Foundational Model of Anatomy** (FMA), University of Washington. Pictures of the models are not bundled: the page
  loads them from the source site.
- The list of FMA ids with an STL file in `public/atlas/bp3d-catalog/index.json` is taken from
  https://github.com/Kevin-Mattheus-Moerman/BodyParts3D (BodyParts3D 3.0 as STL; data CC BY-SA 2.1 Japan, code MIT),
  which was also used to cross-check names. Its files are linked, not bundled.
- `public/atlas/bp3d43-lite/glossary.json` — Latin names and definitions from the **Z-Anatomy** glossary,
  CC BY-SA 4.0; definition texts come from Wikipedia (CC BY-SA) and link to their source articles.
- `public/atlas/hra-vhf-lite/index.json`, `meshes.bin` — derived from the **Human Reference Atlas (HRA)
  3D Reference Object Library**, Visible Human Female models (ccf-releases v2.0, `3d-vh-f-united.glb`) and the
  ASCT+B to 3D Reference Object Library crosswalk (v1.5), HuBMAP / Human Reference Atlas, licensed under Creative
  Commons Attribution 4.0 International (https://creativecommons.org/licenses/by/4.0/). Sources:
  https://humanatlas.io/3d-reference-library , https://github.com/hubmapconsortium/ccf-releases .
  The models are based on the Visible Human Project data of the U.S. National Library of Medicine.
  Changes: translated so the feet stand on y = 0 and the body is centred; coincident vertices welded; meshes
  simplified with meshoptimizer to about 19% of the triangles; positions quantised to 16 bits and normals to 8 bits;
  structure names and FMA / UBERON ids taken from the crosswalk, with a few labels corrected (e.g. veins labelled
  as their arteries) and side words added.
- The lower-limb muscles, foot bones and joint cartilages in `public/atlas/hra-vhf-lite/` are derived from
  **Andreassen TE, Hume DR, Hamilton LD, Walker KE, Higinbotham SE, Shelburne KB**, "Three-dimensional lower
  extremity musculoskeletal geometry of the Visible Human Female and Male", *Scientific Data* 10:34 (2023),
  https://doi.org/10.1038/s41597-022-01905-2 — Final 3D STL Models of the Visible Human Female, Center for
  Orthopaedic Biomechanics, University of Denver, https://doi.org/10.56902/COB.vh.2022.1 , licensed under Creative
  Commons Attribution 4.0 International. The data is provided "as is" without warranty. Changes: registered onto
  the Human Reference Atlas bones with piecewise similarity transforms (ICP), blended around the hip and knee, feet
  turned about the ankle to stand flat, vertices welded, simplified with meshoptimizer and quantised; bones and knee
  ligaments already in the HRA are omitted. Please also cite Andreassen et al., "An Automated Process for 2D and 3D
  Finite Element Overclosure and Gap Adjustment using Radial Basis Function Networks", arXiv:2209.06948 (2022).
- The skull, mandible, ribs, sternum, clavicles, scapulae, carpal and metacarpal bones and foot bones in
  `public/atlas/hra-vhf-lite/` are derived from **BoneHub Visible Human 3D Models**, Alavi H, Asseln M, University
  of Twente (2026), https://doi.org/10.57967/hf/10464 ,
  https://huggingface.co/datasets/BoneHub/visible-human-3d-models , licensed under Creative Commons Attribution 4.0
  International, segmented from the CT of the Visible Human Female (NLM). Changes: converted from DICOM LPS
  millimetres to atlas metres, registered onto the Human Reference Atlas bones by ICP, arm and hand bones turned at
  the shoulder, elbow and wrist into the HRA skin, shoulder girdles and feet nudged into the skin, simplified with
  meshoptimizer and quantised.
- The structures marked `from: "male"` (ids ending in `-m`) in `public/atlas/hra-vhf-lite/` are derived from
  **BodyParts3D 4.3**, © The Database Center for Life Science (DBCLS), licensed under Creative Commons Attribution
  4.0 International (https://lifesciencedb.jp/bp3d/), from the male atlas bundled in `public/atlas/bp3d43-lite/`.
  Changes: each bone fitted to its female counterpart by a similarity transform (ICP), soft tissue moved with a
  bone-driven blended warp, the abdominal wall widened to the female skin, long edges near the skin split and
  vertices kept inside the skin. They approximate female anatomy and are not measurements of the donor.
- The full-resolution BodyParts3D 4.3 (CC BY 4.0) and Z-Anatomy (CC BY-SA 4.0, commercial-safe build)
  atlases are not bundled; they are streamed on request from https://cognitionlabsnuc.github.io/open-anatomy-atlas/ .
- Descriptions in `public/atlas/reference.json` are shortened from English and Vietnamese Wikipedia articles
  (CC BY-SA 4.0) and link to their article; texts marked `own` (Vietnamese) or `ownEn` (English) were written for this project. Articles were
  matched through identifiers in Wikidata (CC0): FMA, UBERON, TA98 and MeSH.
  Some texts on small vessels and nerves are based on Henry Gray, *Anatomy of the Human Body*, 20th US edition, 1918
  (public domain; scan: https://archive.org/details/anatomyofhumanbo00grayrich ) and link to the page used.
- BodyParts3D labels changed by this project (`src/features/atlas/data/specific.mjs`): meshes the atlas index had filed under a general
  FMA class now go by their most specific FMA term, and meshes sorted into the wrong layer were moved.
- Pictures are loaded from Wikimedia Commons; each shows its author and licence and links to its file page.
- The clinical films (`src/features/atlas/film/`) contain text written for this project, based on and linking to: the MSD Manual
  Professional (procedure guides and disease chapters), StatPearls (NBK559090, NBK470572), the PUMA guideline (Chrimes
  et al., Anaesthesia 2022), the 2025 ACC/AHA/ACEP/NAEMSP/SCAI ACS guideline, Wilkinson-Stokes et al. (Emerg Med J 2023),
  PMC2700565, Sitzwohl et al. (BMJ 2010), the Difficult Airway Society guidelines (2015 text, 2025 Plan D chart),
  NPSA/2011/PSA002, the HSSIB nasogastric tube report, the ASA 2020 central venous access guideline (via a digest),
  Broadbent et al. (Anaesthesia 2000), Brame (CBE Life Sci Educ 2016) and Niekrenz & Spreckelsen (Med Educ Online
  2024). The list per step is in `src/features/atlas/film/sources.ts`. No text, pictures or recordings from them are included.
- The layers of a structure taken apart (`src/features/atlas/split/`): which parts form a layer, their order, their short notes
  and the arrows between them were written for this project, based on and linking to **OpenStax, Anatomy & Physiology 2e** (Betts et al., Rice
  University, CC BY 4.0, free at https://openstax.org/books/anatomy-and-physiology-2e/pages/1-introduction ) and two
  Wikipedia articles (CC BY-SA 4.0): https://en.wikipedia.org/wiki/Bronchopulmonary_segment and
  https://en.wikipedia.org/wiki/Liver_segment . The sections used are listed in `src/features/atlas/split/sources.ts`. No text or
  pictures from them are included.
- The right/left convention (side letters, viewpoint of each section, and its help page) follows DICOM PS3.3 C.7.6.1.1.1
  (NEMA), RadioGyan ("Axial vs Coronal vs Sagittal Plane"), Learning Neuroradiology (University of Wisconsin) and
  WikiLectures ("Orientation of the X-ray image"). The text and drawings were made for this project; none are copied.
- The atlas renderer, data model and UI (`src/features/atlas/`) are adapted from **Open Anatomy Atlas** —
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
