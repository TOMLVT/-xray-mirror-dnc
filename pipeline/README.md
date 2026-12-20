# X-Ray Mirror patient-specific anatomy pipeline (Level C)

Turns a patient CT/MR scan into per-organ GLB meshes and a strictly validated
`manifest.json` in **DICOM LPS millimetres** (`+x` patient left, `+y` posterior,
`+z` superior). Meshes keep patient LPS coordinates; registration to the viewer
body frame (`chest_local_mm`: midway between shoulders, `+x` subject left, `+y`
up, `+z` anterior) is stored in the manifest.

## Install

```bash
python -m venv .venv
. .venv/bin/activate
pip install -r pipeline/requirements.txt
# only for automatic segmentation:
pip install TotalSegmentator
# optional DICOM directory input:
pip install SimpleITK
```

`nibabel` is used for NIfTI I/O when installed; a minimal pure-numpy NIfTI-1
reader/writer is included as a fallback. `scikit-image` is preferred for smooth
marching-cubes surfaces; without it extraction falls back to a pure-numpy
exposed-voxel-face mesher. `TotalSegmentator` is only needed when masks are not
supplied.

## Real CT/MR study

```bash
python pipeline/run_patient_pipeline.py \
  --input scan.nii.gz \
  --out out/patient-001 \
  --task total \
  --modality CT \
  --landmarks landmarks.json \
  --threshold-mm 15 \
  --max-triangles 60000
```

Input: `.nii`/`.nii.gz` (NIfTI RAS+ affine converted to LPS with
`diag([-1,-1,1,1]) @ affine_ras`) or a DICOM directory if `SimpleITK` is
installed. Output: `out/patient-001/manifest.json`, `meshes/<organ>.glb`,
`masks/<organ>.nii.gz` (uint8 labels, LPS-compatible NIfTI), `raw_seg/` when
TotalSegmentator ran.

TotalSegmentator is invoked as:

```bash
TotalSegmentator -i <input> -o <out>/raw_seg --task <task> --device cpu
```

Use `--device gpu` or pass extra flags with repeated `--seg-arg`. To reuse masks
without running TotalSegmentator pass `--masks-dir DIR` (or `--skip-segment`,
which reads `<out>/raw_seg`). `--label-map labels.json` supplies a label map
for single multi-label `*_seg.nii.gz` files; without it the pipeline tries
TotalSegmentator's bundled `class_map` for the task. Accepted label maps:
`{"1": "liver", ...}` or `{"liver": 1, ...}` (optionally wrapped in
`{"labels": ...}` / `{"class_map": ...}`).

### Structure mapping

Both per-structure NIfTI files (e.g. `liver.nii.gz`, `lung_upper_lobe_left.nii.gz`)
and a single multi-label `_seg.nii.gz` are handled. Multiple structures mapped
to one organ id are merged with logical OR, as are missing structures omitted:

| Viewer organ id | TotalSegmentator / alias examples |
| --- | --- |
| `lung_left`, `lung_right` | `lung_left`, `lung_right`, upper/middle/lower lobes merged per side |
| `trachea` | `trachea`, `trachea_and_bronchi` |
| `heart`, `aorta` | `heart`, `aorta`, `aorta_ascending`/`aorta_descending` |
| `vena_cava` | `inferior_vena_cava`, `superior_vena_cava`, `vena_cava` |
| `liver`, `gallbladder`, `stomach`, `spleen`, `pancreas` | same names (`gall_bladder` accepted) |
| `colon`, `small_intestine` | `colon`/`large_intestine`/`large_bowel`; `small_bowel`/`small_intestine` |
| `kidney_left`, `kidney_right` | same names (`left_kidney`/`right_kidney` accepted) |
| `adrenals` | `adrenal_gland_left` + `adrenal_gland_right` merged |
| `bladder` | `urinary_bladder`, `bladder` |

Measurements (`volume_ml`, `bbox_mm`, `bbox_size_mm`) are computed from the
full-resolution label mask, never from the display mesh. Meshes above
`--max-triangles` are display-only vertex-cluster decimated.

### Landmarks and quality gate

`landmarks.json` is either grouped:

```json
{
  "fit":   [{"name": "left_shoulder", "scan_mm": [..], "body_mm": [190, 0, 0]}],
  "check": [{"name": "sternum", "scan_mm": [..], "body_mm": [0, -150, 110]}]
}
```

or a flat list of `{name, scan_mm, body_mm, role?}` items (`role` defaults to
`fit`). Fit and check landmark names must be unique and disjoint. At least 3 fit
pairs are required to fit the rigid transform (Kabsch/SVD, proper rotation only).
The optional top-level `"transform": {"patient_to_body_mm": [16 row-major]}` (or
16-number list) overrides fitting.

`status`: `registered` (transform + independent check landmarks),
`registered_unverified` (transform, no checks), `not_registered` (no transform).
`tre_mm`/`tre_max_mm` are the RMS/max 3D errors of the check landmarks after
registration; `quality_gate.passed = status == "registered" and tre_mm <=
threshold_mm`; `display.overlay_allowed` equals that gate.

## Synthetic demo

```bash
python pipeline/make_synthetic_demo.py
```

Writes `public/patient-studies/demo/manifest.json` + `meshes/*.glb` for
`SYNTHETIC_DEMO_001` (9 organs across all 4 systems, 8 mm voxel grid, 4 noisy fit
landmarks + 2 independent checks, non-trivial true rigid transform). Clearly
labelled `"modality": "synthetic"`, `"synthetic": true`, `"review_status":
"synthetic_demo"`; it is **not** a real patient.

## Tests

```bash
python pipeline/tests/test_pipeline.py
```

Pure-numpy fallbacks let the tests run without `nibabel`/`scikit-image`, but
both are exercised when installed (test the same code with and without them).
