"""Manifest construction and strict contract validation."""

from __future__ import annotations

import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .organs import ORGAN_BY_ID

GENERATED_BY = "xmirro_patient_pipeline"
MANIFEST_REQUIRED_TOP = (
    "schema_version",
    "study_id",
    "anatomy_mode",
    "subject",
    "source",
    "segmentation",
    "registration",
    "display",
    "organs",
    "provenance",
)


class ManifestValidationError(ValueError):
    pass


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def build_organ_entry(
    organ_id: str,
    *,
    mesh_uri: str,
    mask_uri: str | None,
    measurements: dict[str, Any],
    segmentation_label: str,
    provenance: dict[str, Any],
) -> dict[str, Any]:
    spec = ORGAN_BY_ID[organ_id]
    return {
        "id": spec.id,
        "label": spec.label,
        "system": spec.system,
        "mesh_uri": mesh_uri,
        "mask_uri": mask_uri,
        "coordinate_system": "DICOM_LPS",
        "measurements": measurements,
        "segmentation_label": segmentation_label,
        "provenance": provenance,
    }


def _is_number(value: Any) -> bool:
    return not isinstance(value, bool) and isinstance(value, (int, float)) and math.isfinite(float(value))


def _is_vec3(value: Any) -> bool:
    return isinstance(value, (list, tuple)) and len(value) == 3 and all(_is_number(v) for v in value)


def _check_landmark_list(
    errors: list[str], prefix: str, items: Any, expected_role: str
) -> set[str]:
    names: set[str] = set()
    if not isinstance(items, list):
        errors.append(f"{prefix} must be a list")
        return names
    for index, item in enumerate(items):
        where = f"{prefix}[{index}]"
        if not isinstance(item, dict):
            errors.append(f"{where} must be an object")
            continue
        for key in ("name", "scan_mm", "body_mm", "role"):
            if key not in item:
                errors.append(f"{where} missing {key}")
        name = item.get("name")
        if not isinstance(name, str) or not name.strip():
            errors.append(f"{where}.name must be a non-empty string")
        else:
            if name in names:
                errors.append(f"{where}.name {name!r} is duplicated")
            names.add(name)
        if not _is_vec3(item.get("scan_mm")):
            errors.append(f"{where}.scan_mm must be 3 finite numbers")
        if not _is_vec3(item.get("body_mm")):
            errors.append(f"{where}.body_mm must be 3 finite numbers")
        if item.get("role") != expected_role:
            errors.append(f"{where}.role must be {expected_role!r}")
    return names


def validate_manifest(manifest: Any, base_dir: str | Path | None = None) -> list[str]:
    """Return a list of contract violations (empty list = valid)."""
    errors: list[str] = []
    if not isinstance(manifest, dict):
        return ["manifest must be a JSON object"]
    for key in MANIFEST_REQUIRED_TOP:
        if key not in manifest:
            errors.append(f"missing top-level field: {key}")
    if manifest.get("schema_version") != 1 or isinstance(manifest.get("schema_version"), bool):
        errors.append("schema_version must be 1")
    if not isinstance(manifest.get("study_id"), str) or not manifest.get("study_id"):
        errors.append("study_id must be a non-empty string")
    if manifest.get("anatomy_mode") != "patient_specific":
        errors.append("anatomy_mode must be 'patient_specific'")

    subject = manifest.get("subject")
    if not isinstance(subject, dict) or not isinstance(subject.get("id"), str) or not subject.get("id"):
        errors.append("subject.id must be a non-empty string")
    elif "note" in subject and not isinstance(subject.get("note"), str):
        errors.append("subject.note must be a string")

    source = manifest.get("source")
    if not isinstance(source, dict):
        errors.append("source must be an object")
    else:
        if source.get("modality") not in ("CT", "MR", "synthetic"):
            errors.append("source.modality must be 'CT', 'MR' or 'synthetic'")
        if "input_file" in source and not isinstance(source.get("input_file"), str):
            errors.append("source.input_file must be a string")
        if source.get("coordinate_system") != "DICOM_LPS":
            errors.append("source.coordinate_system must be 'DICOM_LPS'")
        if source.get("geometry_validated") is not True:
            errors.append("source.geometry_validated must be true")
        spacing = source.get("spacing_mm")
        if not _is_vec3(spacing) or any(float(v) <= 0 for v in spacing):
            errors.append("source.spacing_mm must be 3 positive finite numbers")
        if "orientation" in source and not isinstance(source.get("orientation"), str):
            errors.append("source.orientation must be a string")
        if not isinstance(source.get("synthetic"), bool):
            errors.append("source.synthetic must be a boolean")

    segmentation = manifest.get("segmentation")
    if not isinstance(segmentation, dict):
        errors.append("segmentation must be an object")
    else:
        for key in ("model", "task", "version"):
            if not isinstance(segmentation.get(key), str) or not segmentation.get(key):
                errors.append(f"segmentation.{key} must be a non-empty string")
        if segmentation.get("status") not in ("completed", "provided_masks", "synthetic_demo"):
            errors.append("segmentation.status must be completed, provided_masks or synthetic_demo")
        if segmentation.get("review_status") not in ("unreviewed", "reviewed", "synthetic_demo"):
            errors.append("segmentation.review_status must be unreviewed, reviewed or synthetic_demo")

    registration = manifest.get("registration")
    if not isinstance(registration, dict):
        errors.append("registration must be an object")
    else:
        status = registration.get("status")
        if status not in ("not_registered", "registered_unverified", "registered"):
            errors.append("registration.status has invalid value")
        if registration.get("method") != "landmark_rigid":
            errors.append("registration.method must be 'landmark_rigid'")
        if registration.get("coordinate_system") != "patient_LPS_to_body_mm":
            errors.append("registration.coordinate_system must be 'patient_LPS_to_body_mm'")
        threshold = registration.get("threshold_mm")
        if not _is_number(threshold) or float(threshold) <= 0:
            errors.append("registration.threshold_mm must be a positive number")
            threshold = 15.0

        transform = registration.get("transform")
        has_transform = False
        if transform is not None:
            if not isinstance(transform, dict) or not isinstance(transform.get("patient_to_body_mm"), list):
                errors.append("registration.transform must be null or {'patient_to_body_mm': [16 numbers]}")
            else:
                matrix = transform["patient_to_body_mm"]
                if len(matrix) != 16 or not all(_is_number(v) for v in matrix):
                    errors.append("registration.transform.patient_to_body_mm must contain 16 finite numbers")
                else:
                    has_transform = True

        fit_names = _check_landmark_list(errors, "registration.fit_landmarks", registration.get("fit_landmarks"), "fit")
        check_names = _check_landmark_list(errors, "registration.check_landmarks", registration.get("check_landmarks"), "check")
        overlap = sorted(fit_names & check_names)
        if overlap:
            errors.append(f"registration check landmark names overlap fit names: {overlap}")
        independent = registration.get("independent_check")
        if not isinstance(independent, bool):
            errors.append("registration.independent_check must be a boolean")
        for key in ("fit_rms_mm", "tre_mm", "tre_max_mm"):
            value = registration.get(key)
            if value is not None and (not _is_number(value) or float(value) < 0):
                errors.append(f"registration.{key} must be null or a non-negative finite number")
        tre = registration.get("tre_mm")
        if status == "registered":
            if not has_transform:
                errors.append("registered status requires a transform")
            if independent is not True:
                errors.append("registered status requires independent_check=true")
        elif status == "registered_unverified":
            if not has_transform:
                errors.append("registered_unverified status requires a transform")
            if independent is not False:
                errors.append("registered_unverified status requires independent_check=false")
        elif status == "not_registered":
            if has_transform:
                errors.append("not_registered status must not have a transform")
            if independent is not False:
                errors.append("not_registered status requires independent_check=false")

        gate = registration.get("quality_gate")
        if not isinstance(gate, dict):
            errors.append("registration.quality_gate must be an object")
        else:
            passed = gate.get("passed")
            if not isinstance(passed, bool):
                errors.append("registration.quality_gate.passed must be a boolean")
            gate_threshold = gate.get("threshold_mm")
            if not _is_number(gate_threshold) or float(gate_threshold) <= 0:
                errors.append("registration.quality_gate.threshold_mm must be a positive number")
            elif _is_number(threshold) and abs(float(gate_threshold) - float(threshold)) > 1e-9:
                errors.append("registration.quality_gate.threshold_mm must match registration.threshold_mm")
            if not isinstance(gate.get("reason"), str) or not gate.get("reason"):
                errors.append("registration.quality_gate.reason must be a non-empty string")
            expected_passed = bool(
                status == "registered" and _is_number(tre) and float(tre) <= float(threshold)
            )
            if isinstance(passed, bool) and passed != expected_passed:
                errors.append(
                    f"registration.quality_gate.passed={passed} inconsistent with status/TRE (expected {expected_passed})"
                )

    display = manifest.get("display")
    if not isinstance(display, dict):
        errors.append("display must be an object")
    else:
        overlay = display.get("overlay_allowed")
        if not isinstance(overlay, bool):
            errors.append("display.overlay_allowed must be a boolean")
        if display.get("frame") != "chest_local_mm":
            errors.append("display.frame must be 'chest_local_mm'")
        if "reason" in display and not isinstance(display.get("reason"), str):
            errors.append("display.reason must be a string")
        gate = registration.get("quality_gate") if isinstance(registration, dict) else None
        if isinstance(gate, dict) and isinstance(overlay, bool) and isinstance(gate.get("passed"), bool):
            if overlay != gate["passed"]:
                errors.append("display.overlay_allowed must equal registration.quality_gate.passed")

    organs = manifest.get("organs")
    base_path = Path(base_dir) if base_dir is not None else None
    seen_ids: set[str] = set()
    if not isinstance(organs, list) or not organs:
        errors.append("organs must be a non-empty list")
    else:
        for index, organ in enumerate(organs):
            where = f"organs[{index}]"
            if not isinstance(organ, dict):
                errors.append(f"{where} must be an object")
                continue
            organ_id = organ.get("id")
            if organ_id not in ORGAN_BY_ID:
                errors.append(f"{where}.id {organ_id!r} is not a supported organ id")
            else:
                if organ_id in seen_ids:
                    errors.append(f"{where}.id {organ_id!r} is duplicated")
                seen_ids.add(organ_id)
                spec = ORGAN_BY_ID[organ_id]
                if organ.get("label") != spec.label:
                    errors.append(f"{where}.label must be {spec.label!r}")
                if organ.get("system") != spec.system:
                    errors.append(f"{where}.system must be {spec.system!r}")
            mesh_uri = organ.get("mesh_uri")
            if not isinstance(mesh_uri, str) or not mesh_uri:
                errors.append(f"{where}.mesh_uri must be a non-empty string")
            elif base_path is not None:
                mesh_path = base_path / mesh_uri
                if not mesh_path.is_file():
                    errors.append(f"{where}.mesh_uri file missing: {mesh_path}")
                else:
                    prefix = mesh_path.read_bytes()[:4]
                    if prefix != b"glTF":
                        errors.append(f"{where}.mesh_uri is not a binary glTF file: {mesh_path}")
            mask_uri = organ.get("mask_uri")
            if mask_uri is not None:
                if not isinstance(mask_uri, str) or not mask_uri:
                    errors.append(f"{where}.mask_uri must be null or a non-empty string")
                elif base_path is not None and not (base_path / mask_uri).is_file():
                    errors.append(f"{where}.mask_uri file missing: {base_path / mask_uri}")
            if organ.get("coordinate_system") != "DICOM_LPS":
                errors.append(f"{where}.coordinate_system must be 'DICOM_LPS'")
            measurements = organ.get("measurements")
            if not isinstance(measurements, dict):
                errors.append(f"{where}.measurements must be an object")
            else:
                volume = measurements.get("volume_ml")
                if volume is not None and (not _is_number(volume) or float(volume) < 0):
                    errors.append(f"{where}.measurements.volume_ml must be null or non-negative")
                bbox = measurements.get("bbox_mm")
                bbox_size = measurements.get("bbox_size_mm")
                if bbox is None:
                    if bbox_size is not None:
                        errors.append(f"{where}.measurements.bbox_size_mm requires bbox_mm")
                elif not isinstance(bbox, dict) or not _is_vec3(bbox.get("min")) or not _is_vec3(bbox.get("max")):
                    errors.append(f"{where}.measurements.bbox_mm must have 3-number min/max or be null")
                if bbox_size is not None and (not _is_vec3(bbox_size) or any(float(v) < 0 for v in bbox_size)):
                    errors.append(f"{where}.measurements.bbox_size_mm must be 3 non-negative numbers or null")
            if not isinstance(organ.get("segmentation_label"), str) or not organ.get("segmentation_label"):
                errors.append(f"{where}.segmentation_label must be a non-empty string")
            prov = organ.get("provenance")
            if not isinstance(prov, dict):
                errors.append(f"{where}.provenance must be an object")
            else:
                for key in ("model", "version"):
                    if not isinstance(prov.get(key), str) or not prov.get(key):
                        errors.append(f"{where}.provenance.{key} must be a non-empty string")
                if "task" in prov and not isinstance(prov.get("task"), str):
                    errors.append(f"{where}.provenance.task must be a string")

    provenance = manifest.get("provenance")
    if not isinstance(provenance, dict):
        errors.append("provenance must be an object")
    else:
        if provenance.get("generated_by") != GENERATED_BY:
            errors.append(f"provenance.generated_by must be {GENERATED_BY!r}")
        generated_at = provenance.get("generated_at")
        if not isinstance(generated_at, str) or not generated_at:
            errors.append("provenance.generated_at must be an ISO timestamp string")
        else:
            try:
                datetime.fromisoformat(generated_at.replace("Z", "+00:00"))
            except ValueError:
                errors.append("provenance.generated_at is not a valid ISO timestamp")
        if "inputs" in provenance and not isinstance(provenance.get("inputs"), dict):
            errors.append("provenance.inputs must be an object")

    return errors


def assert_valid_manifest(manifest: Any, base_dir: str | Path | None = None) -> None:
    errors = validate_manifest(manifest, base_dir=base_dir)
    if errors:
        raise ManifestValidationError(
            "Manifest contract validation failed:\n  - " + "\n  - ".join(errors)
        )
