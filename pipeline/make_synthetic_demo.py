#!/usr/bin/env python3
"""Generate the synthetic Level-C demo study under public/patient-studies/demo.

The demo is clearly labelled synthetic: body-frame organ ellipsoids are mapped
through a non-trivial known rigid transform into a patient LPS voxel grid, noisy
landmarks are generated, and the normal landmark rigid registration + quality
gate are exercised end to end.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

import numpy as np

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from xmirro_patient.manifest import (  # noqa: E402
    GENERATED_BY,
    assert_valid_manifest,
    build_organ_entry,
    utc_now_iso,
)
from xmirro_patient.mesh import extract_surface, write_glb  # noqa: E402
from xmirro_patient.nifti import compute_mask_measurements  # noqa: E402
from xmirro_patient.organs import ORGAN_ORDER, ORGAN_SYSTEM_BY_ID  # noqa: E402
from xmirro_patient.registration import (  # noqa: E402
    apply_transform,
    compute_registration,
    fit_rigid_transform,
    invert_rigid_transform,
)

STUDY_ID = "SYNTHETIC_DEMO_001"
SEG_MODEL = "synthetic-volume"
SEG_VERSION = "synthetic-demo-1"
DEFAULT_THRESHOLD_MM = 15.0

# Canonical body landmarks (chest_local_mm: +x subject left, +y up, +z anterior).
FIT_LANDMARKS_BODY: tuple[tuple[str, tuple[float, float, float]], ...] = (
    ("left_shoulder", (190.0, 0.0, 0.0)),
    ("right_shoulder", (-190.0, 0.0, 0.0)),
    ("left_hip", (100.0, -500.0, 0.0)),
    ("right_hip", (-100.0, -500.0, 0.0)),
)
CHECK_LANDMARKS_BODY: tuple[tuple[str, tuple[float, float, float]], ...] = (
    ("sternum", (0.0, -150.0, 110.0)),
    ("lumbar_spine", (0.0, -380.0, -80.0)),
)

# Organ ellipsoids defined in body chest-local mm (center, radii).
ORGAN_ELLIPSOIDS: tuple[tuple[str, tuple[float, float, float], tuple[float, float, float]], ...] = (
    ("lung_left", (85.0, -150.0, 0.0), (55.0, 90.0, 42.0)),
    ("lung_right", (-85.0, -150.0, 0.0), (55.0, 90.0, 42.0)),
    ("heart", (20.0, -135.0, 25.0), (50.0, 52.0, 38.0)),
    ("liver", (-70.0, -255.0, -5.0), (85.0, 65.0, 65.0)),
    ("stomach", (55.0, -260.0, 10.0), (50.0, 42.0, 35.0)),
    ("spleen", (155.0, -265.0, -30.0), (28.0, 40.0, 24.0)),
    ("kidney_left", (68.0, -330.0, -35.0), (28.0, 42.0, 26.0)),
    ("kidney_right", (-68.0, -330.0, -35.0), (28.0, 42.0, 26.0)),
    ("bladder", (0.0, -465.0, 30.0), (40.0, 32.0, 35.0)),
)


def _rotation_x(deg: float) -> np.ndarray:
    rad = np.deg2rad(deg)
    c, s = np.cos(rad), np.sin(rad)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]], dtype=np.float64)


def _rotation_y(deg: float) -> np.ndarray:
    rad = np.deg2rad(deg)
    c, s = np.cos(rad), np.sin(rad)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]], dtype=np.float64)


def _rotation_z(deg: float) -> np.ndarray:
    rad = np.deg2rad(deg)
    c, s = np.cos(rad), np.sin(rad)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]], dtype=np.float64)


def true_patient_to_body_transform() -> np.ndarray:
    """Non-trivial true rigid transform: patient LPS mm -> body chest_local_mm.

    Includes the natural LPS->body axis change (body x=patient x, body y=patient z,
    body z=-patient y) composed with a small extra rotation and translation.
    """
    # Natural axes: body_x = lps_x, body_y = lps_z, body_z = -lps_y.
    axes = np.array([[1.0, 0.0, 0.0], [0.0, 0.0, 1.0], [0.0, -1.0, 0.0]])
    small = _rotation_z(7.0) @ _rotation_y(-4.0) @ _rotation_x(5.0)
    rotation = small @ axes
    translation = np.array([15.0, -12.0, 9.0], dtype=np.float64)
    matrix = np.eye(4, dtype=np.float64)
    matrix[:3, :3] = rotation
    matrix[:3, 3] = translation
    return matrix


def build_synthetic_volume(
    true_transform: np.ndarray,
    spacing_mm: float,
) -> tuple[dict[str, np.ndarray], np.ndarray, np.ndarray]:
    """Rasterize ellipsoids into patient-LPS masks; returns (masks, affine_lps, origin)."""
    rotation = true_transform[:3, :3]
    translation = true_transform[:3, 3]
    inv_rotation = rotation.T

    # Patient-space bounding sphere for every organ (body center mapped via inverse).
    mins = np.full(3, np.inf)
    maxs = np.full(3, -np.inf)
    for _, center, radii in ORGAN_ELLIPSOIDS:
        center_body = np.asarray(center, dtype=np.float64)
        center_patient = inv_rotation @ (center_body - translation)
        radius_bound = float(max(radii))
        mins = np.minimum(mins, center_patient - radius_bound)
        maxs = np.maximum(maxs, center_patient + radius_bound)

    spacing = np.array([spacing_mm, spacing_mm, spacing_mm], dtype=np.float64)
    lower = mins - 1.5 * spacing
    upper = maxs + 1.5 * spacing
    origin = np.floor(lower / spacing) * spacing
    dims = tuple(int(v) for v in (np.ceil((upper - origin) / spacing) + 1))

    axes_coords = [
        origin[axis] + spacing[axis] * np.arange(dims[axis], dtype=np.float64)
        for axis in range(3)
    ]
    grid_x, grid_y, grid_z = np.meshgrid(*axes_coords, indexing="ij")
    patient = np.stack([grid_x, grid_y, grid_z], axis=-1)  # (nx, ny, nz, 3)
    body = patient @ rotation.T + translation
    del patient, grid_x, grid_y, grid_z

    affine_lps = np.eye(4, dtype=np.float64)
    affine_lps[:3, :3] = np.diag(spacing)
    affine_lps[:3, 3] = origin

    masks: dict[str, np.ndarray] = {}
    for organ_id, center, radii in ORGAN_ELLIPSOIDS:
        center_array = np.asarray(center, dtype=np.float64)
        radii_array = np.asarray(radii, dtype=np.float64)
        normalized = (body - center_array) / radii_array
        masks[organ_id] = np.einsum("...i,...i->...", normalized, normalized) <= 1.0
    return masks, affine_lps, origin


def build_synthetic_landmarks(
    true_transform: np.ndarray, *, seed: int
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], np.ndarray]:
    inverse = invert_rigid_transform(true_transform)
    rng = np.random.default_rng(seed)

    def make_points(
        specs: tuple[tuple[str, tuple[float, float, float]], ...], sigma_mm: float
    ) -> list[dict[str, Any]]:
        points: list[dict[str, Any]] = []
        for name, body in specs:
            body_array = np.asarray(body, dtype=np.float64)
            ideal_scan = apply_transform(inverse, body_array)[0]
            noisy_scan = ideal_scan + rng.normal(0.0, sigma_mm, size=3)
            points.append(
                {
                    "name": name,
                    "scan_mm": [round(float(v), 4) for v in noisy_scan],
                    "body_mm": [float(v) for v in body_array],
                }
            )
        return points

    fit = make_points(FIT_LANDMARKS_BODY, sigma_mm=1.0)
    check = make_points(CHECK_LANDMARKS_BODY, sigma_mm=1.2)
    return fit, check, inverse


def generate_demo(
    out_dir: str | Path,
    *,
    spacing_mm: float = 8.0,
    max_triangles: int = 60_000,
    threshold_mm: float = DEFAULT_THRESHOLD_MM,
    seed: int = 20261220,
    verbose: bool = True,
) -> dict[str, Any]:
    out_path = Path(out_dir)
    meshes_dir = out_path / "meshes"
    meshes_dir.mkdir(parents=True, exist_ok=True)
    for stale in meshes_dir.glob("*.glb"):
        stale.unlink()

    true_transform = true_patient_to_body_transform()
    masks, affine_lps, _ = build_synthetic_volume(true_transform, spacing_mm)
    fit, check, _ = build_synthetic_landmarks(true_transform, seed=seed)

    registration = compute_registration(
        fit,
        check,
        threshold_mm=float(threshold_mm),
        transform=None,
    )
    gate = registration["quality_gate"]
    if not gate["passed"]:
        raise RuntimeError(f"Synthetic demo failed its own quality gate: {gate['reason']}")

    organ_order = [organ_id for organ_id in ORGAN_ORDER if organ_id in masks]
    # Include any extra synthetic ids not in canonical order (defensive).
    organ_order += [organ_id for organ_id in masks if organ_id not in ORGAN_ORDER]

    organs: list[dict[str, Any]] = []
    for organ_id in organ_order:
        mask = masks[organ_id]
        if not mask.any():
            raise RuntimeError(f"synthetic mask for {organ_id} is empty")
        measurements = compute_mask_measurements(mask, affine_lps)
        mesh = extract_surface(
            mask,
            affine_lps,
            max_triangles=int(max_triangles),
        )
        if mesh is None:
            raise RuntimeError(f"surface extraction failed for synthetic {organ_id}")
        write_glb(
            meshes_dir / f"{organ_id}.glb",
            mesh["vertices"],
            mesh["faces"],
            mesh["normals"],
            name=organ_id,
        )
        organs.append(
            build_organ_entry(
                organ_id,
                mesh_uri=f"meshes/{organ_id}.glb",
                mask_uri=None,
                measurements=measurements,
                segmentation_label=organ_id,
                provenance={
                    "model": SEG_MODEL,
                    "version": SEG_VERSION,
                    "task": "provided_masks",
                },
            )
        )

    source: dict[str, Any] = {
        "modality": "synthetic",
        "coordinate_system": "DICOM_LPS",
        "geometry_validated": True,
        "spacing_mm": [float(spacing_mm), float(spacing_mm), float(spacing_mm)],
        "orientation": "LPS",
        "synthetic": True,
    }
    manifest: dict[str, Any] = {
        "schema_version": 1,
        "study_id": STUDY_ID,
        "anatomy_mode": "patient_specific",
        "subject": {
            "id": STUDY_ID,
            "note": "Synthetic demo volume - not a real patient",
        },
        "source": source,
        "segmentation": {
            "model": SEG_MODEL,
            "task": "provided_masks",
            "version": SEG_VERSION,
            "status": "synthetic_demo",
            "review_status": "synthetic_demo",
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
            "inputs": {
                "generator": "make_synthetic_demo.py",
                "seed": int(seed),
                "spacing_mm": float(spacing_mm),
                "max_triangles": int(max_triangles),
                "threshold_mm": float(threshold_mm),
                "organ_systems": sorted({ORGAN_SYSTEM_BY_ID.get(o["id"], "") for o in organs}),
                "true_patient_to_body_mm": [
                    float(round(v, 8)) for v in true_transform.reshape(-1)
                ],
                "synthetic": True,
            },
        },
    }

    assert_valid_manifest(manifest, base_dir=out_path)
    manifest_path = out_path / "manifest.json"
    with manifest_path.open("w", encoding="utf-8") as handle:
        json.dump(manifest, handle, indent=2, ensure_ascii=False, allow_nan=False)
        handle.write("\n")

    if verbose:
        fitted_matrix = fit_rigid_transform(
            [item["scan_mm"] for item in fit], [item["body_mm"] for item in fit]
        )
        rot_error = fitted_matrix[:3, :3].T @ true_transform[:3, :3]
        angle_deg = float(
            np.rad2deg(np.arccos(np.clip((np.trace(rot_error) - 1.0) / 2.0, -1.0, 1.0)))
        )
        trans_error = float(
            np.linalg.norm(fitted_matrix[:3, 3] - true_transform[:3, 3])
        )
        mesh_sizes = {
            organ["id"]: (out_path / organ["mesh_uri"]).stat().st_size
            for organ in organs
        }
        total_mesh = sum(mesh_sizes.values())
        print(f"Synthetic demo study: {STUDY_ID} (generated {manifest['provenance']['generated_at']})")
        print(f"Manifest: {manifest_path} ({manifest_path.stat().st_size} bytes)")
        print(f"Grid: spacing={spacing_mm} mm, shape={next(iter(masks.values())).shape}")
        print(f"Organs ({len(organs)}):")
        for organ in organs:
            print(
                f"  - {organ['id']:15s} {organ['system']:14s} "
                f"volume={organ['measurements']['volume_ml']:8.2f} ml  "
                f"glb={mesh_sizes[organ['id']]:7d} bytes"
            )
        print(f"Total GLB size: {total_mesh} bytes")
        print(
            f"Registration: status={registration['status']}, "
            f"fit_rms_mm={registration['fit_rms_mm']}, "
            f"tre_mm={registration['tre_mm']}, tre_max_mm={registration['tre_max_mm']}, "
            f"threshold_mm={registration['threshold_mm']}"
        )
        print(
            f"True-transform recovery: rotation_error={angle_deg:.3f} deg, "
            f"translation_error={trans_error:.3f} mm"
        )
        print(
            f"Quality gate: passed={gate['passed']}, "
            f"overlay_allowed={manifest['display']['overlay_allowed']} "
            f"({gate['reason']})"
        )
        print("Manifest contract validation: OK")
    return manifest


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    default_out = SCRIPT_DIR.parent / "public" / "patient-studies" / "demo"
    parser.add_argument("--out", default=str(default_out), help="output directory")
    parser.add_argument("--spacing", type=float, default=8.0, help="isotropic synthetic spacing in mm")
    parser.add_argument("--max-triangles", type=int, default=60_000)
    parser.add_argument("--threshold-mm", type=float, default=DEFAULT_THRESHOLD_MM)
    parser.add_argument("--seed", type=int, default=20261220)
    args = parser.parse_args(argv)
    if args.spacing <= 0:
        parser.error("--spacing must be positive")
    if args.max_triangles <= 0:
        parser.error("--max-triangles must be positive")
    generate_demo(
        args.out,
        spacing_mm=args.spacing,
        max_triangles=args.max_triangles,
        threshold_mm=args.threshold_mm,
        seed=args.seed,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
