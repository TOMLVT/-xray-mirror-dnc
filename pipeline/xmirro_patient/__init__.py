"""Patient-specific CT/MR anatomy pipeline for X-Ray Mirror (Level C)."""

from .manifest import (
    ManifestValidationError,
    assert_valid_manifest,
    build_organ_entry,
    validate_manifest,
)
from .mesh import extract_surface, read_glb, signed_volume, write_glb
from .nifti import (
    compute_mask_measurements,
    load_volume,
    read_nifti,
    to_lps_affine,
    to_ras_affine,
    validate_geometry,
    write_mask_nifti,
)
from .organs import (
    ALIAS_TO_ORGAN,
    ORGAN_BY_ID,
    ORGAN_LABEL_BY_ID,
    ORGAN_ORDER,
    ORGAN_SYSTEM_BY_ID,
    organ_for_structure,
)
from .pipeline import run_pipeline
from .registration import (
    apply_transform,
    compute_registration,
    fit_rigid_transform,
    load_landmarks,
    parse_landmarks_data,
)
from .segmentation import collect_organ_masks, run_totalsegmentator

__all__ = [
    "ALIAS_TO_ORGAN",
    "ManifestValidationError",
    "ORGAN_BY_ID",
    "ORGAN_LABEL_BY_ID",
    "ORGAN_ORDER",
    "ORGAN_SYSTEM_BY_ID",
    "apply_transform",
    "assert_valid_manifest",
    "build_organ_entry",
    "collect_organ_masks",
    "compute_mask_measurements",
    "compute_registration",
    "extract_surface",
    "fit_rigid_transform",
    "load_landmarks",
    "load_volume",
    "organ_for_structure",
    "parse_landmarks_data",
    "read_glb",
    "read_nifti",
    "run_pipeline",
    "run_totalsegmentator",
    "signed_volume",
    "to_lps_affine",
    "to_ras_affine",
    "validate_geometry",
    "validate_manifest",
    "write_glb",
    "write_mask_nifti",
]
