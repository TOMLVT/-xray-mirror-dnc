"""End-to-end patient CT/MR -> organ meshes + manifest pipeline."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from .manifest import (
    GENERATED_BY,
    assert_valid_manifest,
    build_organ_entry,
    utc_now_iso,
)
from .mesh import extract_surface, write_glb
from .nifti import compute_mask_measurements, load_volume, write_mask_nifti
from .registration import compute_registration, load_landmarks
from .segmentation import (
    collect_organ_masks,
    run_totalsegmentator,
    totalsegmentator_version,
)


def _derive_study_id(input_path: Path) -> str:
    name = input_path.name
    for suffix in (".nii.gz", ".nii"):
        if name.endswith(suffix):
            name = name[: -len(suffix)]
            break
    cleaned = "".join(ch if ch.isalnum() or ch in "._-" else "_" for ch in name).strip("_")
    return cleaned or "patient_study"


def run_pipeline(
    input_path: str | Path,
    out_dir: str | Path,
    *,
    task: str = "total",
    modality: str = "CT",
    model_version: str | None = None,
    landmarks_path: str | Path | None = None,
    threshold_mm: float = 15.0,
    max_triangles: int = 60_000,
    skip_segment: bool = False,
    masks_dir: str | Path | None = None,
    label_map: str | Path | None = None,
    device: str = "cpu",
    study_id: str | None = None,
    subject_id: str | None = None,
    extra_seg_args: list[str] | None = None,
    generate_masks: bool = True,
    verbose: bool = True,
) -> dict[str, Any]:
    """Run segmentation/ingestion, surface extraction, registration, manifest."""
    input_path = Path(input_path)
    out_path = Path(out_dir)
    if modality not in ("CT", "MR"):
        raise ValueError("modality must be 'CT' or 'MR'")
    if not task:
        raise ValueError("task must be a non-empty string")
    if int(max_triangles) <= 0:
        raise ValueError("max_triangles must be positive")

    volume = load_volume(input_path)
    scan_shape = tuple(int(v) for v in volume.data.shape)
    out_path.mkdir(parents=True, exist_ok=True)
    meshes_dir = out_path / "meshes"
    masks_out_dir = out_path / "masks"
    meshes_dir.mkdir(parents=True, exist_ok=True)
    if generate_masks:
        masks_out_dir.mkdir(parents=True, exist_ok=True)

    supplied_masks = bool(skip_segment or masks_dir is not None)
    if not supplied_masks:
        seg_dir = out_path / "raw_seg"
        if verbose:
            print(f"[xmirro_patient] running TotalSegmentator (task={task}, device={device}) -> {seg_dir}")
        run_totalsegmentator(
            input_path,
            seg_dir,
            task=task,
            device=device,
            extra_args=extra_seg_args,
        )
        seg_model = "TotalSegmentator"
        seg_version = str(model_version or totalsegmentator_version("unknown"))
        seg_status = "completed"
    else:
        seg_dir = Path(masks_dir) if masks_dir is not None else (out_path / "raw_seg")
        if not seg_dir.exists():
            raise FileNotFoundError(
                f"mask directory not found: {seg_dir} (pass --masks-dir or omit --skip-segment)"
            )
        seg_model = "provided_masks"
        seg_version = str(model_version or "provided")
        seg_status = "provided_masks"
    review_status = "unreviewed"

    organ_masks, source_labels = collect_organ_masks(
        seg_dir,
        scan_shape=scan_shape,
        scan_affine_lps=volume.affine_lps,
        task=task,
        label_map_path=label_map,
        verbose=verbose,
    )

    organs: list[dict[str, Any]] = []
    for organ_id, mask in organ_masks.items():
        measurements = compute_mask_measurements(mask, volume.affine_lps)
        mesh_path = meshes_dir / f"{organ_id}.glb"
        mesh = extract_surface(
            mask,
            volume.affine_lps,
            max_triangles=max_triangles,
        )
        if mesh is None:
            raise RuntimeError(f"surface extraction produced no triangles for {organ_id}")
        write_glb(mesh_path, mesh["vertices"], mesh["faces"], mesh["normals"], name=organ_id)

        mask_uri = None
        if generate_masks:
            mask_path = masks_out_dir / f"{organ_id}.nii.gz"
            write_mask_nifti(mask_path, mask, volume.affine_lps)
            mask_uri = f"masks/{organ_id}.nii.gz"

        labels = source_labels.get(organ_id) or [organ_id]
        organs.append(
            build_organ_entry(
                organ_id,
                mesh_uri=f"meshes/{organ_id}.glb",
                mask_uri=mask_uri,
                measurements=measurements,
                segmentation_label="+".join(labels),
                provenance={
                    "model": seg_model,
                    "version": seg_version,
                    "task": task,
                },
            )
        )

    fit_landmarks: list[dict[str, Any]] = []
    check_landmarks: list[dict[str, Any]] = []
    transform_override = None
    if landmarks_path is not None:
        landmark_set = load_landmarks(landmarks_path)
        fit_landmarks = landmark_set.fit
        check_landmarks = landmark_set.check
        transform_override = landmark_set.transform

    registration = compute_registration(
        fit_landmarks,
        check_landmarks,
        threshold_mm=float(threshold_mm),
        transform=transform_override,
    )
    gate = registration["quality_gate"]
    resolved_study_id = study_id or _derive_study_id(input_path)
    resolved_subject_id = subject_id or resolved_study_id

    source: dict[str, Any] = {
        "modality": modality,
        "input_file": str(input_path),
        "coordinate_system": "DICOM_LPS",
        "geometry_validated": True,
        "spacing_mm": [round(float(v), 6) for v in volume.spacing_mm],
        "orientation": volume.orientation,
        "synthetic": False,
    }

    inputs: dict[str, Any] = {
        "input": str(input_path),
        "task": task,
        "modality": modality,
        "max_triangles": int(max_triangles),
        "threshold_mm": float(threshold_mm),
    }
    if landmarks_path is not None:
        inputs["landmarks_file"] = str(landmarks_path)
    if label_map is not None:
        inputs["label_map_file"] = str(label_map)

    manifest: dict[str, Any] = {
        "schema_version": 1,
        "study_id": resolved_study_id,
        "anatomy_mode": "patient_specific",
        "subject": {"id": resolved_subject_id},
        "source": source,
        "segmentation": {
            "model": seg_model,
            "task": task,
            "version": seg_version,
            "status": seg_status,
            "review_status": review_status,
        },
        "registration": registration,
        "display": {
            "overlay_allowed": bool(gate["passed"]),
            "frame": "chest_local_mm",
            "reason": gate["reason"],
        },
        "organs": organs,
        "provenance": {
            "generated_by": GENERATED_BY,
            "generated_at": utc_now_iso(),
            "inputs": inputs,
        },
    }

    assert_valid_manifest(manifest, base_dir=out_path)
    manifest_path = out_path / "manifest.json"
    with manifest_path.open("w", encoding="utf-8") as handle:
        json.dump(manifest, handle, indent=2, ensure_ascii=False, allow_nan=False)
        handle.write("\n")

    if verbose:
        _print_summary(manifest, manifest_path, out_path)
    return manifest


def _print_summary(manifest: dict[str, Any], manifest_path: Path, out_dir: Path) -> None:
    registration = manifest["registration"]
    gate = registration["quality_gate"]
    mesh_bytes = sum(
        (out_dir / organ["mesh_uri"]).stat().st_size for organ in manifest["organs"]
    )
    print(f"[xmirro_patient] study: {manifest['study_id']}")
    print(f"[xmirro_patient] manifest: {manifest_path} ({manifest_path.stat().st_size} bytes)")
    print(f"[xmirro_patient] organs: {len(manifest['organs'])}")
    for organ in manifest["organs"]:
        volume = organ["measurements"].get("volume_ml")
        size = (out_dir / organ["mesh_uri"]).stat().st_size
        print(
            f"  - {organ['id']}: volume={volume} ml, mesh={organ['mesh_uri']} ({size} bytes)"
        )
    print(f"[xmirro_patient] mesh GLB total: {mesh_bytes} bytes")
    print(
        "[xmirro_patient] registration: "
        f"status={registration['status']}, fit_rms_mm={registration['fit_rms_mm']}, "
        f"tre_mm={registration['tre_mm']}, tre_max_mm={registration['tre_max_mm']}, "
        f"threshold_mm={registration['threshold_mm']}"
    )
    print(
        f"[xmirro_patient] quality_gate: passed={gate['passed']}, "
        f"overlay_allowed={manifest['display']['overlay_allowed']} ({gate['reason']})"
    )
