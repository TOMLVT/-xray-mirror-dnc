"""Landmark rigid registration (Kabsch/SVD) and manifest quality gate."""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Sequence

import numpy as np


@dataclass
class LandmarkSet:
    fit: list[dict[str, Any]]
    check: list[dict[str, Any]]
    transform: np.ndarray | None = None


def _finite_point(value: Any, label: str) -> list[float]:
    if not isinstance(value, (list, tuple, np.ndarray)) or len(value) != 3:
        raise ValueError(f"{label} must be a 3-element [x, y, z] array")
    out: list[float] = []
    for axis, raw in enumerate(value):
        if isinstance(raw, bool) or not isinstance(raw, (int, float, np.integer, np.floating)):
            raise ValueError(f"{label}[{axis}] must be a number")
        number = float(raw)
        if not math.isfinite(number):
            raise ValueError(f"{label}[{axis}] must be finite")
        out.append(number)
    return out


def _parse_landmark(item: Any, default_role: str, context: str) -> dict[str, Any]:
    if not isinstance(item, dict):
        raise ValueError(f"{context}: landmark must be an object")
    name = item.get("name")
    if not isinstance(name, str) or not name.strip():
        raise ValueError(f"{context}: landmark name must be a non-empty string")
    role = item.get("role", default_role)
    if role not in ("fit", "check"):
        raise ValueError(f"{context}: landmark {name!r} has invalid role {role!r}")
    if "scan_mm" not in item or "body_mm" not in item:
        raise ValueError(f"{context}: landmark {name!r} needs scan_mm and body_mm")
    return {
        "name": name.strip(),
        "scan_mm": _finite_point(item["scan_mm"], f"{context}: {name}.scan_mm"),
        "body_mm": _finite_point(item["body_mm"], f"{context}: {name}.body_mm"),
        "role": role,
    }


def _parse_transform_override(raw: Any) -> np.ndarray | None:
    if raw is None:
        return None
    if isinstance(raw, dict):
        raw = raw.get("patient_to_body_mm", raw.get("transform", raw.get("matrix")))
    if isinstance(raw, dict):
        raw = raw.get("patient_to_body_mm")
    if isinstance(raw, (list, tuple)) and len(raw) == 4 and all(
        isinstance(row, (list, tuple)) and len(row) == 4 for row in raw
    ):
        flat = [cell for row in raw for cell in row]
    elif isinstance(raw, (list, tuple)) and len(raw) == 16:
        flat = list(raw)
    else:
        raise ValueError("transform must be a 4x4 matrix or 16 row-major numbers")
    values = []
    for value in flat:
        if isinstance(value, bool) or not isinstance(value, (int, float, np.integer, np.floating)):
            raise ValueError("transform entries must be numbers")
        number = float(value)
        if not math.isfinite(number):
            raise ValueError("transform entries must be finite")
        values.append(number)
    return np.asarray(values, dtype=np.float64).reshape(4, 4)


def _validate_unique_and_disjoint(fit: list[dict[str, Any]], check: list[dict[str, Any]]) -> None:
    fit_names = [item["name"] for item in fit]
    check_names = [item["name"] for item in check]
    if len(set(fit_names)) != len(fit_names):
        raise ValueError("fit landmark names must be unique")
    if len(set(check_names)) != len(check_names):
        raise ValueError("check landmark names must be unique")
    overlap = sorted(set(fit_names) & set(check_names))
    if overlap:
        raise ValueError(f"check landmark names must be disjoint from fit names: {overlap}")


def parse_landmarks_data(data: Any) -> LandmarkSet:
    """Parse either ``{"fit": [...], "check": [...]}`` or a flat landmark list."""
    transform = None
    if isinstance(data, dict):
        transform = _parse_transform_override(
            data.get("transform", data.get("patient_to_body_mm"))
        )
        raw_fit = data.get("fit", [])
        raw_check = data.get("check", [])
        if not isinstance(raw_fit, list) or not isinstance(raw_check, list):
            raise ValueError("landmarks JSON 'fit' and 'check' must be lists")
        fit = [_parse_landmark(item, "fit", "fit") for item in raw_fit]
        check = [_parse_landmark(item, "check", "check") for item in raw_check]
    elif isinstance(data, list):
        fit = []
        check = []
        for index, item in enumerate(data):
            landmark = _parse_landmark(item, "fit", f"landmarks[{index}]")
            (fit if landmark["role"] == "fit" else check).append(landmark)
    else:
        raise ValueError("landmarks JSON must be an object or a list")
    _validate_unique_and_disjoint(fit, check)
    return LandmarkSet(fit=fit, check=check, transform=transform)


def load_landmarks(path: str | Path) -> LandmarkSet:
    with Path(path).open("r", encoding="utf-8") as handle:
        data = json.load(handle)
    return parse_landmarks_data(data)


def fit_rigid_transform(scan_points: Sequence[Sequence[float]], body_points: Sequence[Sequence[float]]) -> np.ndarray:
    """Fit a proper rigid transform (rotation + translation, no reflection).

    Maps scan (patient LPS mm) points to body (``chest_local_mm``) points:
    ``body = R @ scan + t``. Returns the 4x4 row-major matrix.
    """
    scan = np.asarray(scan_points, dtype=np.float64)
    body = np.asarray(body_points, dtype=np.float64)
    if scan.ndim != 2 or scan.shape[1] != 3 or body.ndim != 2 or body.shape[1] != 3:
        raise ValueError("scan/body points must be N x 3 arrays")
    if scan.shape[0] != body.shape[0]:
        raise ValueError("scan/body point counts must match")
    if scan.shape[0] < 3:
        raise ValueError("at least 3 fit landmark pairs are required")
    if not (np.isfinite(scan).all() and np.isfinite(body).all()):
        raise ValueError("landmark coordinates must be finite")

    scan_centroid = scan.mean(axis=0)
    body_centroid = body.mean(axis=0)
    p = scan - scan_centroid
    q = body - body_centroid

    # Row-vector convention: find R maximizing ||q - p R^T||, H = p^T q = U S V^T.
    h = p.T @ q
    u, _, vt = np.linalg.svd(h)
    v = vt.T
    d = np.sign(np.linalg.det(v @ u.T))
    if d == 0:
        d = 1.0
    correction = np.diag([1.0, 1.0, d])
    rotation = v @ correction @ u.T
    translation = body_centroid - rotation @ scan_centroid

    matrix = np.eye(4, dtype=np.float64)
    matrix[:3, :3] = rotation
    matrix[:3, 3] = translation
    return matrix


def apply_transform(transform: np.ndarray, points: Sequence[Sequence[float]]) -> np.ndarray:
    matrix = np.asarray(transform, dtype=np.float64)
    pts = np.asarray(points, dtype=np.float64)
    if pts.size == 0:
        return np.zeros((0, 3), dtype=np.float64)
    if pts.ndim == 1:
        pts = pts.reshape(1, 3)
    return pts @ matrix[:3, :3].T + matrix[:3, 3]


def invert_rigid_transform(transform: np.ndarray) -> np.ndarray:
    matrix = np.asarray(transform, dtype=np.float64)
    rotation = matrix[:3, :3]
    translation = matrix[:3, 3]
    inv = np.eye(4, dtype=np.float64)
    inv[:3, :3] = rotation.T
    inv[:3, 3] = -rotation.T @ translation
    return inv


def _rms_distance(points: np.ndarray) -> float | None:
    if points.size == 0:
        return None
    return float(np.sqrt(np.mean(np.sum(points * points, axis=1))))


def _flat_list(matrix: np.ndarray) -> list[float]:
    return [float(round(value, 8)) for value in matrix.reshape(-1)]


def compute_registration(
    fit_landmarks: Sequence[dict[str, Any]],
    check_landmarks: Sequence[dict[str, Any]] = (),
    *,
    threshold_mm: float = 15.0,
    transform: np.ndarray | Sequence[Sequence[float]] | None = None,
) -> dict[str, Any]:
    """Compute the manifest registration block, fitting the transform if missing."""
    if not math.isfinite(float(threshold_mm)) or threshold_mm <= 0:
        raise ValueError("threshold_mm must be a positive finite number")

    fit = [
        {
            "name": str(item["name"]),
            "scan_mm": _finite_point(item["scan_mm"], f"{item['name']}.scan_mm"),
            "body_mm": _finite_point(item["body_mm"], f"{item['name']}.body_mm"),
            "role": "fit",
        }
        for item in fit_landmarks
    ]
    check = [
        {
            "name": str(item["name"]),
            "scan_mm": _finite_point(item["scan_mm"], f"{item['name']}.scan_mm"),
            "body_mm": _finite_point(item["body_mm"], f"{item['name']}.body_mm"),
            "role": "check",
        }
        for item in check_landmarks
    ]
    _validate_unique_and_disjoint(fit, check)

    matrix: np.ndarray | None
    if transform is not None:
        matrix = np.asarray(transform, dtype=np.float64)
        if matrix.shape != (4, 4) or not np.isfinite(matrix).all():
            raise ValueError("transform must be a finite 4x4 matrix")
    elif len(fit) >= 3:
        matrix = fit_rigid_transform(
            [item["scan_mm"] for item in fit],
            [item["body_mm"] for item in fit],
        )
    else:
        matrix = None

    fit_rms: float | None = None
    tre: float | None = None
    tre_max: float | None = None
    independent_check = False

    if matrix is not None:
        if fit:
            fitted = apply_transform(matrix, [item["scan_mm"] for item in fit])
            residual = fitted - np.asarray([item["body_mm"] for item in fit], dtype=np.float64)
            fit_rms = _rms_distance(residual)
        if check:
            expected = np.asarray([item["body_mm"] for item in check], dtype=np.float64)
            checked = apply_transform(matrix, [item["scan_mm"] for item in check])
            errors = checked - expected
            distances = np.linalg.norm(errors, axis=1)
            tre = float(np.sqrt(np.mean(distances * distances)))
            tre_max = float(np.max(distances))
            independent_check = True
        status = "registered" if independent_check else "registered_unverified"
    else:
        status = "not_registered"

    passed = bool(status == "registered" and tre is not None and tre <= float(threshold_mm))
    if status == "not_registered":
        reason = (
            f"No rigid transform: need at least 3 fit landmark pairs (got {len(fit)}) "
            "or an explicit transform."
        )
    elif status == "registered_unverified":
        reason = (
            "Transform available but no independent check landmarks; "
            "registration is unverified and overlay is disabled."
        )
    elif passed:
        reason = (
            f"Independent check TRE {tre:.2f} mm <= threshold {float(threshold_mm):.1f} mm "
            f"(fit RMS {fit_rms:.2f} mm, {len(check)} check landmarks)."
            if fit_rms is not None
            else f"Independent check TRE {tre:.2f} mm <= threshold {float(threshold_mm):.1f} mm."
        )
    else:
        reason = (
            f"Independent check TRE {tre:.2f} mm exceeds threshold {float(threshold_mm):.1f} mm "
            f"(max {tre_max:.2f} mm)."
        )

    return {
        "status": status,
        "method": "landmark_rigid",
        "coordinate_system": "patient_LPS_to_body_mm",
        "threshold_mm": float(threshold_mm),
        "transform": (
            {"patient_to_body_mm": _flat_list(matrix)} if matrix is not None else None
        ),
        "fit_landmarks": fit,
        "check_landmarks": check,
        "fit_rms_mm": None if fit_rms is None else float(round(fit_rms, 6)),
        "tre_mm": None if tre is None else float(round(tre, 6)),
        "tre_max_mm": None if tre_max is None else float(round(tre_max, 6)),
        "independent_check": independent_check,
        "quality_gate": {
            "passed": passed,
            "threshold_mm": float(threshold_mm),
            "reason": reason,
        },
    }


def matrix_from_registration(registration: dict[str, Any]) -> np.ndarray | None:
    transform = registration.get("transform")
    if not transform:
        return None
    raw = transform.get("patient_to_body_mm") if isinstance(transform, dict) else transform
    if raw is None:
        return None
    return np.asarray(raw, dtype=np.float64).reshape(4, 4)
