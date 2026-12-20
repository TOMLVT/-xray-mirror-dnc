#!/usr/bin/env python3
"""Lightweight tests for the X-Ray Mirror patient anatomy pipeline.

Run from anywhere with::

    python pipeline/tests/test_pipeline.py

Tests use pure-numpy fallbacks when nibabel/scikit-image are missing, and also
exercise the nibabel/marching-cubes paths when they are installed.
"""

from __future__ import annotations

import json
import math
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np

TESTS_DIR = Path(__file__).resolve().parent
PIPELINE_DIR = TESTS_DIR.parent
REPO_ROOT = PIPELINE_DIR.parent
for _path in (str(PIPELINE_DIR),):
    if _path not in sys.path:
        sys.path.insert(0, _path)

from make_synthetic_demo import (  # noqa: E402
    generate_demo,
    true_patient_to_body_transform,
)
from xmirro_patient.manifest import (  # noqa: E402
    GENERATED_BY,
    build_organ_entry,
    utc_now_iso,
    validate_manifest,
)
from xmirro_patient.mesh import (  # noqa: E402
    cluster_decimate,
    extract_surface,
    read_glb,
    signed_volume,
    write_glb,
)
from xmirro_patient.nifti import (  # noqa: E402
    compute_mask_measurements,
    load_volume,
    read_nifti,
    read_nifti_fallback,
    to_lps_affine,
    write_mask_nifti,
    write_nifti_fallback,
)
from xmirro_patient.organs import (  # noqa: E402
    ORGAN_LABEL_BY_ID,
    ORGAN_SYSTEM_BY_ID,
    organ_for_structure,
)
from xmirro_patient.pipeline import run_pipeline  # noqa: E402
from xmirro_patient.registration import (  # noqa: E402
    apply_transform,
    compute_registration,
    fit_rigid_transform,
    matrix_from_registration,
    parse_landmarks_data,
)
from xmirro_patient.segmentation import collect_organ_masks  # noqa: E402


def rotation_z(deg: float) -> np.ndarray:
    rad = math.radians(deg)
    c, s = math.cos(rad), math.sin(rad)
    return np.array([[c, -s, 0.0], [s, c, 0.0], [0.0, 0.0, 1.0]])


def rigid_matrix(rotation: np.ndarray, translation: np.ndarray) -> np.ndarray:
    matrix = np.eye(4)
    matrix[:3, :3] = rotation
    matrix[:3, 3] = translation
    return matrix


def base_manifest(registration: dict) -> dict:
    organ = build_organ_entry(
        "heart",
        mesh_uri="meshes/heart.glb",
        mask_uri=None,
        measurements={
            "volume_ml": 300.0,
            "bbox_mm": {"min": [0.0, -180.0, -20.0], "max": [100.0, -80.0, 40.0]},
            "bbox_size_mm": [100.0, 100.0, 60.0],
        },
        segmentation_label="heart",
        provenance={"model": "synthetic-volume", "version": "test-1"},
    )
    return {
        "schema_version": 1,
        "study_id": "UNIT_TEST",
        "anatomy_mode": "patient_specific",
        "subject": {"id": "UNIT_TEST"},
        "source": {
            "modality": "synthetic",
            "coordinate_system": "DICOM_LPS",
            "geometry_validated": True,
            "spacing_mm": [8.0, 8.0, 8.0],
            "synthetic": True,
        },
        "segmentation": {
            "model": "synthetic-volume",
            "task": "provided_masks",
            "version": "test-1",
            "status": "synthetic_demo",
            "review_status": "synthetic_demo",
        },
        "registration": registration,
        "display": {
            "overlay_allowed": registration["quality_gate"]["passed"],
            "frame": "chest_local_mm",
            "reason": registration["quality_gate"]["reason"],
        },
        "organs": [organ],
        "provenance": {
            "generated_by": GENERATED_BY,
            "generated_at": utc_now_iso(),
        },
    }


class RegistrationTests(unittest.TestCase):
    def test_kabsch_recovers_known_rigid_transform(self):
        rotation = rotation_z(23.0) @ np.array(
            [[1.0, 0.0, 0.0], [0.0, math.cos(0.2), -math.sin(0.2)], [0.0, math.sin(0.2), math.cos(0.2)]]
        )
        translation = np.array([18.0, -14.0, 9.0])
        true_matrix = rigid_matrix(rotation, translation)
        rng = np.random.default_rng(7)
        scan = rng.normal(size=(8, 3)) * 100.0
        body = apply_transform(true_matrix, scan)

        fitted = fit_rigid_transform(scan[:5], body[:5])
        self.assertAlmostEqual(float(np.linalg.det(fitted[:3, :3])), 1.0, places=8)
        np.testing.assert_allclose(fitted[:3, :3], true_matrix[:3, :3], atol=1e-7)
        np.testing.assert_allclose(fitted[:3, 3], true_matrix[:3, 3], atol=1e-6)

        check_scan = scan[5:]
        check_body = body[5:]
        fit_points = [
            {"name": f"fit_{i}", "scan_mm": scan[i].tolist(), "body_mm": body[i].tolist(), "role": "fit"}
            for i in range(5)
        ]
        check_points = [
            {"name": f"check_{i}", "scan_mm": check_scan[i].tolist(), "body_mm": check_body[i].tolist(), "role": "check"}
            for i in range(3)
        ]
        registration = compute_registration(
            fit_points, check_points, threshold_mm=5.0
        )
        self.assertEqual(registration["status"], "registered")
        self.assertTrue(registration["independent_check"])
        self.assertAlmostEqual(registration["fit_rms_mm"], 0.0, places=4)
        self.assertAlmostEqual(registration["tre_mm"], 0.0, places=4)
        self.assertTrue(registration["quality_gate"]["passed"])
        matrix = matrix_from_registration(registration)
        self.assertEqual(matrix.shape, (4, 4))
        np.testing.assert_allclose(matrix, true_matrix, atol=1e-5)

    def test_quality_gate_failures(self):
        rotation = rotation_z(8.0)
        true_matrix = rigid_matrix(rotation, np.array([5.0, -3.0, 2.0]))
        scan = np.array(
            [
                [100.0, 0.0, 0.0],
                [-100.0, 0.0, 0.0],
                [40.0, -200.0, 20.0],
                [-40.0, -200.0, 20.0],
            ]
        )
        body = apply_transform(true_matrix, scan)
        fit = [
            {"name": f"f{i}", "scan_mm": scan[i].tolist(), "body_mm": body[i].tolist()}
            for i in range(4)
        ]

        # Bad independent check: 30 mm away.
        bad_body = body[0] + np.array([30.0, 0.0, 0.0])
        bad_check = [{"name": "bad_check", "scan_mm": scan[0].tolist(), "body_mm": bad_body.tolist()}]
        bad = compute_registration(fit, bad_check, threshold_mm=15.0)
        self.assertEqual(bad["status"], "registered")
        self.assertAlmostEqual(bad["tre_mm"], 30.0, places=3)
        self.assertAlmostEqual(bad["tre_max_mm"], 30.0, places=3)
        self.assertFalse(bad["quality_gate"]["passed"])
        self.assertIn("exceeds", bad["quality_gate"]["reason"])
        bad_manifest = base_manifest(bad)
        self.assertEqual(validate_manifest(bad_manifest), [])

        # No independent checks -> registered_unverified, overlay disabled.
        unverified = compute_registration(fit, [], threshold_mm=15.0)
        self.assertEqual(unverified["status"], "registered_unverified")
        self.assertFalse(unverified["independent_check"])
        self.assertIsNone(unverified["tre_mm"])
        self.assertFalse(unverified["quality_gate"]["passed"])
        self.assertIn("unverified", unverified["quality_gate"]["reason"])
        self.assertEqual(validate_manifest(base_manifest(unverified)), [])

        # Too few fit pairs and no transform -> not_registered.
        missing = compute_registration(fit[:2], bad_check, threshold_mm=15.0)
        self.assertEqual(missing["status"], "not_registered")
        self.assertIsNone(missing["transform"])
        self.assertFalse(missing["quality_gate"]["passed"])
        self.assertEqual(validate_manifest(base_manifest(missing)), [])

        # Explicit transform override with independent check.
        explicit = compute_registration(
            fit, bad_check, threshold_mm=15.0, transform=true_matrix
        )
        self.assertEqual(explicit["status"], "registered")
        self.assertTrue(explicit["independent_check"])

    def test_landmark_parsing_and_disjoint_validation(self):
        data = {
            "fit": [
                {"name": "a", "scan_mm": [0, 0, 0], "body_mm": [1, 2, 3]},
                {"name": "b", "scan_mm": [1, 0, 0], "body_mm": [2, 2, 3]},
                {"name": "c", "scan_mm": [0, 1, 0], "body_mm": [1, 3, 3]},
            ],
            "check": [{"name": "d", "scan_mm": [0, 0, 1], "body_mm": [1, 2, 4]}],
        }
        parsed = parse_landmarks_data(data)
        self.assertEqual(len(parsed.fit), 3)
        self.assertEqual(len(parsed.check), 1)
        self.assertTrue(all(item["role"] == "fit" for item in parsed.fit))

        flat = parse_landmarks_data(
            [
                {"name": "a", "scan_mm": [0, 0, 0], "body_mm": [0, 0, 0]},
                {"name": "b", "scan_mm": [1, 0, 0], "body_mm": [1, 0, 0], "role": "check"},
            ]
        )
        self.assertEqual(len(flat.fit), 1)
        self.assertEqual(len(flat.check), 1)

        with self.assertRaises(ValueError):
            parse_landmarks_data(
                [
                    {"name": "same", "scan_mm": [0, 0, 0], "body_mm": [0, 0, 0], "role": "fit"},
                    {"name": "same", "scan_mm": [1, 0, 0], "body_mm": [1, 0, 0], "role": "check"},
                ]
            )
        with self.assertRaises(ValueError):
            parse_landmarks_data(
                [{"name": "bad", "scan_mm": [0, float("nan"), 0], "body_mm": [0, 0, 0]}]
            )


class NiftiAndMeasurementTests(unittest.TestCase):
    def test_voxel_to_lps_geometry_volume_bbox_and_roundtrip(self):
        # NIfTI RAS affine (negative x/y spacing, non-trivial origins).
        affine_ras = np.array(
            [
                [-2.0, 0.0, 0.0, 100.0],
                [0.0, -3.0, 0.0, 250.0],
                [0.0, 0.0, 4.0, 20.0],
                [0.0, 0.0, 0.0, 1.0],
            ]
        )
        affine_lps = to_lps_affine(affine_ras)
        np.testing.assert_allclose(
            affine_lps,
            np.array([[2.0, 0.0, 0.0, -100.0], [0.0, 3.0, 0.0, -250.0], [0.0, 0.0, 4.0, 20.0], [0, 0, 0, 1]]),
        )
        data = np.zeros((12, 14, 16), dtype=np.uint8)
        data[2:4, 5:8, 1:5] = 7
        expected_occupied = 2 * 3 * 4
        expected_volume_ml = expected_occupied * (2.0 * 3.0 * 4.0) / 1000.0

        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            nii_path = tmp_path / "scan.nii.gz"
            write_nifti_fallback(nii_path, data, affine_ras)
            fb_data, fb_affine = read_nifti_fallback(nii_path)
            np.testing.assert_array_equal(fb_data, data)
            np.testing.assert_allclose(fb_affine, affine_ras, atol=1e-5)

            # Public path (nibabel when available, otherwise fallback).
            read_data, read_affine_ras, _ = read_nifti(nii_path)
            np.testing.assert_array_equal(read_data, data)
            np.testing.assert_allclose(read_affine_ras, affine_ras, atol=1e-4)
            volume = load_volume(nii_path)
            np.testing.assert_allclose(volume.affine_lps, affine_lps, atol=1e-4)
            self.assertEqual(volume.orientation, "LPS")
            self.assertEqual(tuple(round(v, 4) for v in volume.spacing_mm), (2.0, 3.0, 4.0))

            mask_path = tmp_path / "mask.nii.gz"
            write_mask_nifti(mask_path, data != 0, affine_lps)
            mask_data, mask_affine_ras, _ = read_nifti(mask_path)
            np.testing.assert_array_equal(mask_data.astype(bool), data != 0)
            np.testing.assert_allclose(to_lps_affine(mask_affine_ras), affine_lps, atol=1e-4)

        measurements = compute_mask_measurements(data != 0, affine_lps)
        self.assertAlmostEqual(measurements["volume_ml"], expected_volume_ml, places=6)
        expected_min = affine_lps[:3, :3] @ np.array([2.0, 5.0, 1.0]) + affine_lps[:3, 3] - 0.5 * np.array([2.0, 3.0, 4.0])
        expected_max = affine_lps[:3, :3] @ np.array([3.0, 7.0, 4.0]) + affine_lps[:3, 3] + 0.5 * np.array([2.0, 3.0, 4.0])
        np.testing.assert_allclose(measurements["bbox_mm"]["min"], expected_min, atol=1e-4)
        np.testing.assert_allclose(measurements["bbox_mm"]["max"], expected_max, atol=1e-4)
        np.testing.assert_allclose(measurements["bbox_size_mm"], expected_max - expected_min, atol=1e-4)

    def test_bbox_with_rotated_affine(self):
        linear = np.array(
            [
                [0.0, -3.0, 0.0],
                [2.0, 0.0, 0.0],
                [0.0, 0.0, 4.0],
            ]
        )
        affine_lps = np.eye(4)
        affine_lps[:3, :3] = linear
        affine_lps[:3, 3] = np.array([12.0, -30.0, 5.0])
        mask = np.zeros((6, 7, 8), dtype=bool)
        mask[1, 2, 3] = True
        mask[4, 5, 6] = True
        mask[2:4, 2:5, 4:7] = True

        measurements = compute_mask_measurements(mask, affine_lps)
        ijk = np.argwhere(mask).astype(np.float64)
        centers = ijk @ linear.T + affine_lps[:3, 3]
        half = 0.5 * np.abs(linear).sum(axis=1)
        expected_min = centers.min(axis=0) - half
        expected_max = centers.max(axis=0) + half
        np.testing.assert_allclose(measurements["bbox_mm"]["min"], expected_min, atol=1e-4)
        np.testing.assert_allclose(measurements["bbox_mm"]["max"], expected_max, atol=1e-4)
        self.assertAlmostEqual(
            measurements["volume_ml"], int(mask.sum()) * abs(np.linalg.det(linear)) / 1000.0, places=6
        )


class SegmentationMappingTests(unittest.TestCase):
    def test_aliases_map_to_canonical_organs(self):
        cases = {
            "lung_left": "lung_left",
            "lung_upper_lobe_left.nii.gz": "lung_left",
            "lung_lower_lobe_left": "lung_left",
            "lung_middle_lobe_right": "lung_right",
            "adrenal_gland_left": "adrenals",
            "adrenal_gland_right": "adrenals",
            "inferior_vena_cava": "vena_cava",
            "small_bowel": "small_intestine",
            "urinary_bladder": "bladder",
            "large_bowel": "colon",
            "heart": "heart",
            "aorta": "aorta",
            "liver": "liver",
            "gall_bladder": "gallbladder",
            "stomach": "stomach",
            "spleen": "spleen",
            "pancreas": "pancreas",
            "kidney_left": "kidney_left",
            "kidney_right": "kidney_right",
            "trachea": "trachea",
            "1_heart": "heart",
        }
        for structure, expected in cases.items():
            with self.subTest(structure=structure):
                self.assertEqual(organ_for_structure(structure), expected)
        self.assertIsNone(organ_for_structure("not_an_organ"))
        for organ_id, label in ORGAN_LABEL_BY_ID.items():
            self.assertIn(organ_id, ORGAN_SYSTEM_BY_ID)
            self.assertEqual(organ_for_structure(label), organ_id)

    def test_collect_masks_per_file_and_multilabel(self):
        shape = (10, 10, 10)
        affine_lps = np.eye(4)
        affine_lps[:3, :3] = np.diag([5.0, 5.0, 5.0])
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            per_dir = tmp_path / "per_file"
            per_dir.mkdir()
            upper = np.zeros(shape, dtype=np.uint8)
            upper[1:3, 1:3, 1:3] = 1
            lower = np.zeros(shape, dtype=np.uint8)
            lower[3:5, 1:3, 1:3] = 1
            adrenal_l = np.zeros(shape, dtype=np.uint8)
            adrenal_l[5:7, 5:7, 5:7] = 1
            adrenal_r = np.zeros(shape, dtype=np.uint8)
            adrenal_r[7:9, 5:7, 5:7] = 1
            bladder = np.zeros(shape, dtype=np.uint8)
            bladder[0:2, 0:2, 0:2] = 1
            write_mask_nifti(per_dir / "lung_upper_lobe_left.nii.gz", upper, affine_lps)
            write_mask_nifti(per_dir / "lung_lower_lobe_left.nii.gz", lower, affine_lps)
            write_mask_nifti(per_dir / "adrenal_gland_left.nii.gz", adrenal_l, affine_lps)
            write_mask_nifti(per_dir / "adrenal_gland_right.nii.gz", adrenal_r, affine_lps)
            write_mask_nifti(per_dir / "urinary_bladder.nii.gz", bladder, affine_lps)
            write_mask_nifti(per_dir / "unknown_structure.nii.gz", bladder, affine_lps)

            masks, sources = collect_organ_masks(
                per_dir,
                scan_shape=shape,
                scan_affine_lps=affine_lps,
                verbose=False,
            )
            self.assertEqual(list(masks.keys()), ["lung_left", "adrenals", "bladder"])
            self.assertEqual(int(masks["lung_left"].sum()), int(upper.sum() + lower.sum()))
            self.assertEqual(int(masks["adrenals"].sum()), int(adrenal_l.sum() + adrenal_r.sum()))
            self.assertEqual(
                set(sources["lung_left"]), {"lung_upper_lobe_left", "lung_lower_lobe_left"}
            )
            self.assertEqual(
                set(sources["adrenals"]), {"adrenal_gland_left", "adrenal_gland_right"}
            )

            # Multi-label _seg.nii.gz with external label map.
            multi_dir = tmp_path / "multi"
            multi_dir.mkdir()
            labelmap = np.zeros(shape, dtype=np.uint8)
            labelmap[2:4, 2:4, 2:4] = 1  # liver
            labelmap[6:8, 6:8, 6:8] = 2  # kidney_right
            labelmap[1, 1, 1] = 9  # unmapped label
            write_mask_nifti(multi_dir / "total_seg.nii.gz", labelmap, affine_lps)
            label_map_path = tmp_path / "labels.json"
            label_map_path.write_text(
                json.dumps({"1": "liver", "2": "kidney_right", "9": "unknown"}),
                encoding="utf-8",
            )
            masks2, sources2 = collect_organ_masks(
                multi_dir,
                scan_shape=shape,
                scan_affine_lps=affine_lps,
                label_map_path=label_map_path,
                verbose=False,
            )
            self.assertEqual(list(masks2.keys()), ["liver", "kidney_right"])
            self.assertEqual(int(masks2["liver"].sum()), 8)
            self.assertEqual(int(masks2["kidney_right"].sum()), 8)
            self.assertEqual(sources2["kidney_right"], ["kidney_right"])

            # Single multi-label file without a _seg suffix is still recognized.
            multi_dir2 = tmp_path / "multi2"
            multi_dir2.mkdir()
            write_mask_nifti(multi_dir2 / "total.nii.gz", labelmap, affine_lps)
            masks3, _ = collect_organ_masks(
                multi_dir2,
                scan_shape=shape,
                scan_affine_lps=affine_lps,
                label_map_path=label_map_path,
                verbose=False,
            )
            self.assertEqual(list(masks3.keys()), ["liver", "kidney_right"])

            # Shape mismatch is rejected.
            bad_dir = tmp_path / "bad"
            bad_dir.mkdir()
            write_mask_nifti(bad_dir / "heart.nii.gz", np.zeros((4, 4, 4), dtype=np.uint8), affine_lps)
            with self.assertRaises(ValueError):
                collect_organ_masks(
                    bad_dir, scan_shape=shape, scan_affine_lps=affine_lps, verbose=False
                )


class MeshAndGlbTests(unittest.TestCase):
    def test_fallback_voxel_surface_and_glb_roundtrip(self):
        mask = np.zeros((5, 5, 5), dtype=bool)
        mask[2, 2, 2] = True
        affine_lps = np.eye(4)
        affine_lps[:3, :3] = np.diag([2.0, 3.0, 4.0])
        mesh = extract_surface(mask, affine_lps, max_triangles=1000, prefer_skimage=False)
        self.assertIsNotNone(mesh)
        self.assertEqual(mesh["backend"], "voxel_faces")
        self.assertEqual(len(mesh["faces"]), 12)
        self.assertEqual(len(mesh["vertices"]), 8)
        self.assertAlmostEqual(signed_volume(mesh["vertices"], mesh["faces"]), 24.0, places=5)
        normals = mesh["normals"]
        lengths = np.linalg.norm(normals, axis=1)
        np.testing.assert_allclose(lengths, 1.0, atol=1e-5)

        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "cube.glb"
            write_glb(path, mesh["vertices"], mesh["faces"], mesh["normals"], name="cube")
            self.assertEqual(path.read_bytes()[:4], b"glTF")
            loaded = read_glb(path)
            np.testing.assert_allclose(loaded["vertices"], mesh["vertices"], atol=1e-5)
            np.testing.assert_array_equal(loaded["faces"], mesh["faces"])
            self.assertIsNotNone(loaded["normals"])
            self.assertEqual(len(loaded["document"]["meshes"]), 1)
            primitive = loaded["document"]["meshes"][0]["primitives"][0]
            self.assertIn("POSITION", primitive["attributes"])
            self.assertIn("indices", primitive)
            accessor = loaded["document"]["accessors"][primitive["attributes"]["POSITION"]]
            np.testing.assert_allclose(accessor["min"], mesh["vertices"].min(axis=0), atol=1e-5)
            np.testing.assert_allclose(accessor["max"], mesh["vertices"].max(axis=0), atol=1e-5)

    def test_decimation_keeps_budget_and_orientation(self):
        mask = np.zeros((8, 8, 8), dtype=bool)
        mask[1:7, 1:7, 1:7] = True
        affine_lps = np.eye(4)
        affine_lps[:3, :3] = np.diag([1.0, 1.0, 1.0])
        mesh = extract_surface(mask, affine_lps, max_triangles=80, prefer_skimage=False)
        self.assertLessEqual(len(mesh["faces"]), 80)
        self.assertGreater(len(mesh["faces"]), 0)
        self.assertGreater(signed_volume(mesh["vertices"], mesh["faces"]), 0.0)
        dec_v, dec_f = cluster_decimate(mesh["vertices"], mesh["faces"], 40)
        self.assertLessEqual(len(dec_f), 40)
        self.assertGreater(signed_volume(dec_v, dec_f), 0.0)


class PipelineIntegrationTests(unittest.TestCase):
    def _write_masks_and_landmarks(self, tmp_path: Path):
        scan_shape = (10, 10, 10)
        affine_lps = np.eye(4)
        affine_lps[:3, :3] = np.diag([8.0, 8.0, 8.0])
        affine_lps[:3, 3] = np.array([-40.0, -40.0, -40.0])
        scan_data = np.zeros(scan_shape, dtype=np.uint8)
        scan_data[2:8, 2:8, 2:8] = 100
        scan_path = tmp_path / "scan.nii.gz"
        write_mask_nifti(scan_path, scan_data, affine_lps)

        masks_dir = tmp_path / "masks_in"
        masks_dir.mkdir()
        heart = np.zeros(scan_shape, dtype=np.uint8)
        heart[3:5, 3:5, 3:5] = 1
        liver = np.zeros(scan_shape, dtype=np.uint8)
        liver[1:3, 1:3, 1:3] = 1
        lung_upper = np.zeros(scan_shape, dtype=np.uint8)
        lung_upper[6:8, 2:4, 2:4] = 1
        lung_lower = np.zeros(scan_shape, dtype=np.uint8)
        lung_lower[4:6, 2:4, 2:4] = 1
        write_mask_nifti(masks_dir / "heart.nii.gz", heart, affine_lps)
        write_mask_nifti(masks_dir / "liver.nii.gz", liver, affine_lps)
        write_mask_nifti(masks_dir / "lung_upper_lobe_left.nii.gz", lung_upper, affine_lps)
        write_mask_nifti(masks_dir / "lung_lower_lobe_left.nii.gz", lung_lower, affine_lps)

        true_matrix = rigid_matrix(rotation_z(12.0), np.array([12.0, -18.0, 7.0]))
        fit_scan = np.array(
            [
                [0.0, 0.0, 0.0],
                [80.0, 0.0, 0.0],
                [0.0, 80.0, 0.0],
                [0.0, 0.0, 80.0],
            ]
        )
        check_scan = np.array([[24.0, 32.0, 40.0], [-16.0, 8.0, 72.0]])
        landmarks = {
            "fit": [
                {
                    "name": f"fit_{i}",
                    "scan_mm": fit_scan[i].tolist(),
                    "body_mm": apply_transform(true_matrix, fit_scan[i])[0].tolist(),
                }
                for i in range(len(fit_scan))
            ],
            "check": [
                {
                    "name": f"check_{i}",
                    "scan_mm": check_scan[i].tolist(),
                    "body_mm": apply_transform(true_matrix, check_scan[i])[0].tolist(),
                }
                for i in range(len(check_scan))
            ],
        }
        landmarks_path = tmp_path / "landmarks.json"
        landmarks_path.write_text(json.dumps(landmarks), encoding="utf-8")
        return scan_path, masks_dir, landmarks_path

    def test_pipeline_with_precomputed_masks(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            scan_path, masks_dir, landmarks_path = self._write_masks_and_landmarks(tmp_path)
            out_dir = tmp_path / "out"
            manifest = run_pipeline(
                scan_path,
                out_dir,
                task="total",
                modality="CT",
                landmarks_path=landmarks_path,
                threshold_mm=15.0,
                max_triangles=2000,
                skip_segment=True,
                masks_dir=masks_dir,
                study_id="TEST_STUDY",
                verbose=False,
            )
            self.assertTrue((out_dir / "manifest.json").is_file())
            self.assertEqual(validate_manifest(manifest, base_dir=out_dir), [])
            self.assertEqual(manifest["study_id"], "TEST_STUDY")
            self.assertEqual(manifest["segmentation"]["status"], "provided_masks")
            self.assertEqual(manifest["registration"]["status"], "registered")
            self.assertTrue(manifest["registration"]["quality_gate"]["passed"])
            self.assertTrue(manifest["display"]["overlay_allowed"])
            self.assertLess(manifest["registration"]["tre_mm"], 1e-3)
            self.assertEqual(manifest["source"]["coordinate_system"], "DICOM_LPS")
            self.assertTrue(manifest["source"]["geometry_validated"])
            self.assertFalse(manifest["source"]["synthetic"])
            np.testing.assert_allclose(
                manifest["source"]["spacing_mm"], [8.0, 8.0, 8.0], atol=1e-5
            )

            org_ids = [organ["id"] for organ in manifest["organs"]]
            self.assertEqual(org_ids, ["lung_left", "heart", "liver"])
            by_id = {organ["id"]: organ for organ in manifest["organs"]}
            # 2x2x2 voxels at 8 mm => 512 mm^3 each => 4.096 ml; lung_left merged = 16 voxels.
            self.assertAlmostEqual(by_id["heart"]["measurements"]["volume_ml"], 4.096, places=3)
            self.assertAlmostEqual(by_id["liver"]["measurements"]["volume_ml"], 4.096, places=3)
            self.assertAlmostEqual(by_id["lung_left"]["measurements"]["volume_ml"], 8.192, places=3)
            self.assertIn("lung_upper_lobe_left", by_id["lung_left"]["segmentation_label"])
            self.assertIn("lung_lower_lobe_left", by_id["lung_left"]["segmentation_label"])
            for organ in manifest["organs"]:
                mesh_path = out_dir / organ["mesh_uri"]
                mask_path = out_dir / organ["mask_uri"]
                self.assertTrue(mesh_path.is_file(), mesh_path)
                self.assertTrue(mask_path.is_file(), mask_path)
                loaded = read_glb(mesh_path)
                self.assertGreater(len(loaded["faces"]), 0)
                self.assertGreater(len(loaded["vertices"]), 0)
                self.assertGreater(signed_volume(loaded["vertices"], loaded["faces"]), 0.0)
                self.assertEqual(organ["coordinate_system"], "DICOM_LPS")

    def test_synthetic_generator_and_manifest_contract(self):
        with tempfile.TemporaryDirectory() as tmp:
            out_dir = Path(tmp) / "demo"
            manifest = generate_demo(
                out_dir,
                spacing_mm=12.0,
                max_triangles=1500,
                seed=20261220,
                verbose=False,
            )
            self.assertTrue((out_dir / "manifest.json").is_file())
            self.assertEqual(validate_manifest(manifest, base_dir=out_dir), [])
            self.assertEqual(manifest["study_id"], "SYNTHETIC_DEMO_001")
            self.assertEqual(manifest["anatomy_mode"], "patient_specific")
            self.assertEqual(manifest["source"]["modality"], "synthetic")
            self.assertTrue(manifest["source"]["synthetic"])
            self.assertEqual(manifest["segmentation"]["status"], "synthetic_demo")
            self.assertEqual(manifest["segmentation"]["review_status"], "synthetic_demo")
            self.assertGreaterEqual(len(manifest["organs"]), 8)
            systems = {organ["system"] for organ in manifest["organs"]}
            self.assertEqual(systems, {"respiratory", "cardiovascular", "digestive", "urinary"})
            self.assertEqual(manifest["registration"]["status"], "registered")
            self.assertTrue(manifest["registration"]["independent_check"])
            self.assertTrue(manifest["registration"]["quality_gate"]["passed"])
            self.assertTrue(manifest["display"]["overlay_allowed"])
            self.assertLess(manifest["registration"]["tre_mm"], 15.0)
            fit_names = {item["name"] for item in manifest["registration"]["fit_landmarks"]}
            check_names = {item["name"] for item in manifest["registration"]["check_landmarks"]}
            self.assertTrue(fit_names.isdisjoint(check_names))
            self.assertEqual(manifest["registration"]["fit_landmarks"][0]["role"], "fit")
            self.assertEqual(manifest["registration"]["check_landmarks"][0]["role"], "check")

            fitted = matrix_from_registration(manifest["registration"])
            true_matrix = true_patient_to_body_transform()
            self.assertLess(np.linalg.norm(fitted[:3, 3] - true_matrix[:3, 3]), 5.0)
            relative = fitted[:3, :3].T @ true_matrix[:3, :3]
            angle = math.degrees(
                math.acos(max(-1.0, min(1.0, (np.trace(relative) - 1.0) / 2.0)))
            )
            self.assertLess(angle, 2.0)

            for organ in manifest["organs"]:
                self.assertIsNone(organ["mask_uri"])
                mesh_path = out_dir / organ["mesh_uri"]
                self.assertTrue(mesh_path.is_file())
                loaded = read_glb(mesh_path)
                self.assertGreater(len(loaded["faces"]), 0)
                self.assertGreater(signed_volume(loaded["vertices"], loaded["faces"]), 0.0)
                self.assertGreater(organ["measurements"]["volume_ml"], 0.0)
                self.assertIsNotNone(organ["measurements"]["bbox_mm"])
                self.assertTrue(all(v > 0 for v in organ["measurements"]["bbox_size_mm"]))


if __name__ == "__main__":
    unittest.main(verbosity=2)
