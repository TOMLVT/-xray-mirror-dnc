"""Supported organ ids, labels, systems, and segmentation-name aliases.

The ids/labels/systems mirror ``src/constants/organs.ts`` (the viewer contract).
Everything in the patient pipeline is expressed in DICOM LPS millimetres.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class OrganSpec:
    id: str
    label: str
    system: str
    aliases: tuple[str, ...] = ()


def normalize_structure_name(name: str) -> str:
    """Normalize a mask/file/structure name for alias matching."""
    text = str(name).strip().lower()
    for suffix in (".nii.gz", ".nii"):
        if text.endswith(suffix):
            text = text[: -len(suffix)]
    text = text.replace("-", "_").replace(" ", "_").replace(".", "_")
    while "__" in text:
        text = text.replace("__", "_")
    text = text.strip("_")
    # TotalSegmentator sometimes prefixes ordered labels ("1_lung_left").
    if "_" in text and text.split("_", 1)[0].isdigit():
        stripped = text.split("_", 1)[1]
        if stripped:
            text = stripped
    return text


ORGANS: tuple[OrganSpec, ...] = (
    OrganSpec(
        "lung_left",
        "Lung (left)",
        "respiratory",
        (
            "lung_left",
            "left_lung",
            "lung_left_lobe",
            "lung_lobe_left",
            "lung_upper_lobe_left",
            "lung_lower_lobe_left",
            "lung_middle_lobe_left",
            "lung_left_upper_lobe",
            "lung_left_lower_lobe",
        ),
    ),
    OrganSpec(
        "lung_right",
        "Lung (right)",
        "respiratory",
        (
            "lung_right",
            "right_lung",
            "lung_right_lobe",
            "lung_lobe_right",
            "lung_upper_lobe_right",
            "lung_middle_lobe_right",
            "lung_lower_lobe_right",
            "lung_right_upper_lobe",
            "lung_right_middle_lobe",
            "lung_right_lower_lobe",
        ),
    ),
    OrganSpec(
        "trachea",
        "Trachea and bronchi",
        "respiratory",
        (
            "trachea",
            "trachea_and_bronchi",
            "trachea_bronchi",
            "airway",
        ),
    ),
    OrganSpec(
        "heart",
        "Heart",
        "cardiovascular",
        ("heart", "heart_myocardium", "cardiac"),
    ),
    OrganSpec(
        "aorta",
        "Aorta",
        "cardiovascular",
        (
            "aorta",
            "aortic_arch",
            "aorta_ascending",
            "aorta_descending",
            "ascending_aorta",
            "descending_aorta",
        ),
    ),
    OrganSpec(
        "vena_cava",
        "Vena cava",
        "cardiovascular",
        (
            "vena_cava",
            "inferior_vena_cava",
            "superior_vena_cava",
            "ivc",
            "svc",
        ),
    ),
    OrganSpec(
        "liver",
        "Liver",
        "digestive",
        ("liver",),
    ),
    OrganSpec(
        "gallbladder",
        "Gallbladder",
        "digestive",
        ("gallbladder", "gall_bladder"),
    ),
    OrganSpec(
        "stomach",
        "Stomach",
        "digestive",
        ("stomach",),
    ),
    OrganSpec(
        "spleen",
        "Spleen",
        "digestive",
        ("spleen",),
    ),
    OrganSpec(
        "pancreas",
        "Pancreas",
        "digestive",
        ("pancreas",),
    ),
    OrganSpec(
        "colon",
        "Large intestine (colon)",
        "digestive",
        (
            "colon",
            "large_intestine",
            "large_bowel",
            "large_intestine_colon",
            "colon_intestine",
        ),
    ),
    OrganSpec(
        "small_intestine",
        "Small intestine",
        "digestive",
        (
            "small_intestine",
            "small_bowel",
            "small_bowel_intestine",
            "duodenum",
            "jejunum",
            "ileum",
        ),
    ),
    OrganSpec(
        "kidney_left",
        "Kidney (left)",
        "urinary",
        (
            "kidney_left",
            "left_kidney",
            "kidney_l",
            "kidney_left_cortex",
            "kidney_left_medulla",
        ),
    ),
    OrganSpec(
        "kidney_right",
        "Kidney (right)",
        "urinary",
        (
            "kidney_right",
            "right_kidney",
            "kidney_r",
            "kidney_right_cortex",
            "kidney_right_medulla",
        ),
    ),
    OrganSpec(
        "adrenals",
        "Adrenal glands",
        "urinary",
        (
            "adrenals",
            "adrenal_glands",
            "adrenal_gland",
            "adrenal_gland_left",
            "adrenal_gland_right",
            "left_adrenal_gland",
            "right_adrenal_gland",
            "adrenal_left",
            "adrenal_right",
            "adrenal",
        ),
    ),
    OrganSpec(
        "bladder",
        "Urinary bladder",
        "urinary",
        (
            "bladder",
            "urinary_bladder",
            "urine_bladder",
        ),
    ),
)

ORGAN_BY_ID: dict[str, OrganSpec] = {organ.id: organ for organ in ORGANS}
ORGAN_ORDER: tuple[str, ...] = tuple(organ.id for organ in ORGANS)
ORGAN_LABEL_BY_ID: dict[str, str] = {organ.id: organ.label for organ in ORGANS}
ORGAN_SYSTEM_BY_ID: dict[str, str] = {organ.id: organ.system for organ in ORGANS}

ALIAS_TO_ORGAN: dict[str, str] = {}
for _organ in ORGANS:
    for _alias in (_organ.id, _organ.label, *_organ.aliases):
        ALIAS_TO_ORGAN[normalize_structure_name(_alias)] = _organ.id


def organ_for_structure(name: str) -> str | None:
    """Map a TotalSegmentator structure / mask name to a viewer organ id."""
    return ALIAS_TO_ORGAN.get(normalize_structure_name(name))


def sort_organ_ids(ids: set[str] | list[str]) -> list[str]:
    """Return organ ids in canonical viewer order, tolerating unknown ids last."""
    known = [organ_id for organ_id in ORGAN_ORDER if organ_id in ids]
    extra = sorted(i for i in ids if i not in ORGAN_BY_ID)
    return known + extra
