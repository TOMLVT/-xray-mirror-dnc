"""TotalSegmentator invocation, segmentation mask discovery, and organ mapping."""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path
from typing import Any

import numpy as np

from .nifti import read_nifti, to_lps_affine, validate_geometry
from .organs import ORGAN_ORDER, organ_for_structure, sort_organ_ids


def _parse_label_map_object(data: Any) -> dict[int, str]:
    """Accept {id: name}, {name: id}, {"labels": ...}, or a list of names."""
    if isinstance(data, dict) and "labels" in data:
        data = data["labels"]
    if isinstance(data, dict) and "class_map" in data:
        data = data["class_map"]
    result: dict[int, str] = {}
    if isinstance(data, dict):
        items = list(data.items())
        # Detect direction: integer-like keys -> {id: name}; otherwise invert.
        int_keyed = False
        for key, value in items:
            try:
                int(key)
            except (TypeError, ValueError):
                int_keyed = False
                break
            if not isinstance(value, str):
                int_keyed = False
                break
            int_keyed = True
        for key, value in items:
            if int_keyed:
                result[int(key)] = str(value)
            else:
                if isinstance(value, bool):
                    continue
                try:
                    label_id = int(value)
                except (TypeError, ValueError):
                    continue
                if label_id > 0:
                    result[label_id] = str(key)
    elif isinstance(data, list):
        for index, value in enumerate(data, start=1):
            if isinstance(value, str):
                result[index] = value
    else:
        raise ValueError("label map must be a JSON object or list")
    if not result:
        raise ValueError("label map contains no integer label -> structure name entries")
    return result


def load_label_map(path: str | Path) -> dict[int, str]:
    with Path(path).open("r", encoding="utf-8") as handle:
        data = json.load(handle)
    return _parse_label_map_object(data)


def _totalsegmentator_class_map(task: str) -> dict[int, str] | None:
    """Best-effort access to TotalSegmentator's bundled class_map for a task."""
    for module_name, attr in (
        ("totalsegmentator.map_to_binary", "class_map"),
        ("totalsegmentator.map_to_binary", "CLASS_MAP"),
        ("totalsegmentator.class_map", "class_map"),
        ("totalsegmentator.class_map", "CLASS_MAP"),
    ):
        try:
            module = __import__(module_name, fromlist=[attr])
            mapping = getattr(module, attr)
        except Exception:
            continue
        if isinstance(mapping, dict):
            candidate = mapping.get(task, mapping)
            try:
                parsed = _parse_label_map_object(candidate)
            except Exception:
                continue
            if parsed:
                return parsed
    return None


def resolve_label_map(task: str, label_map_path: str | Path | None = None) -> dict[int, str]:
    if label_map_path is not None:
        return load_label_map(label_map_path)
    parsed = _totalsegmentator_class_map(task)
    if parsed:
        return parsed
    raise RuntimeError(
        "A multi-label segmentation file needs a label map. Install TotalSegmentator "
        "(so its class_map for the task is available) or pass --label-map labels.json "
        "(formats: {\"1\": \"liver\", ...} or {\"liver\": 1, ...})."
    )


def totalsegmentator_version(default: str = "unknown") -> str:
    try:
        from importlib.metadata import version

        return version("TotalSegmentator")
    except Exception:
        return default


def run_totalsegmentator(
    input_path: str | Path,
    output_dir: str | Path,
    *,
    task: str = "total",
    device: str = "cpu",
    extra_args: list[str] | None = None,
) -> None:
    output = Path(output_dir)
    output.mkdir(parents=True, exist_ok=True)
    command = [
        "TotalSegmentator",
        "-i",
        str(input_path),
        "-o",
        str(output),
        "--task",
        str(task),
        "--device",
        str(device),
    ]
    if extra_args:
        command.extend(str(arg) for arg in extra_args)
    try:
        subprocess.run(command, check=True)
    except FileNotFoundError as exc:
        raise RuntimeError(
            "TotalSegmentator CLI was not found. Install it with "
            "`pip install TotalSegmentator` (see pipeline/README.md) or supply "
            "precomputed masks with --masks-dir / --skip-segment."
        ) from exc
    except subprocess.CalledProcessError as exc:
        raise RuntimeError(f"TotalSegmentator failed with exit code {exc.returncode}") from exc


def _mask_files(directory: Path) -> list[Path]:
    files = [p for p in directory.rglob("*") if p.is_file() and (p.name.endswith(".nii.gz") or p.name.endswith(".nii"))]
    return sorted(set(files))


def _structure_name_from_filename(path: Path) -> str:
    name = path.name
    if name.endswith(".nii.gz"):
        name = name[: -len(".nii.gz")]
    elif name.endswith(".nii"):
        name = name[: -len(".nii")]
    return name


def _is_multilabel_name(stem: str) -> bool:
    return stem.endswith("_seg") or stem == "seg" or stem.endswith("_labels")


def _load_mask_array(path: Path, scan_shape: tuple[int, int, int], scan_affine_lps: np.ndarray) -> np.ndarray:
    data, affine_ras, _ = read_nifti(path)
    affine_lps = to_lps_affine(affine_ras)
    if data.ndim != 3:
        raise ValueError(f"{path.name}: mask is not 3D (shape {data.shape})")
    if tuple(data.shape) != tuple(scan_shape):
        raise ValueError(
            f"{path.name}: mask shape {tuple(data.shape)} does not match scan shape {tuple(scan_shape)}"
        )
    affine_lps, _, _ = validate_geometry(affine_lps, data.shape)
    if not np.allclose(affine_lps, scan_affine_lps, rtol=1e-4, atol=0.5):
        raise ValueError(
            f"{path.name}: mask affine does not match scan geometry (check NIfTI orientation/affine)"
        )
    return data


def collect_organ_masks(
    masks_dir: str | Path,
    *,
    scan_shape: tuple[int, int, int],
    scan_affine_lps: np.ndarray,
    task: str = "total",
    label_map_path: str | Path | None = None,
    verbose: bool = True,
) -> tuple[dict[str, np.ndarray], dict[str, list[str]]]:
    """Read TotalSegmentator masks (per-structure or multi-label) into organ masks.

    Returns (organ_masks, source_labels_per_organ).  Only found, non-empty
    structures are included; unknown structure names are skipped with a warning.
    """
    directory = Path(masks_dir)
    if not directory.exists() or not directory.is_dir():
        raise FileNotFoundError(f"segmentation mask directory not found: {directory}")
    files = _mask_files(directory)
    if not files:
        raise FileNotFoundError(f"no .nii/.nii.gz mask files found in {directory}")

    multi_label_files: list[Path] = []
    per_structure_files: list[Path] = []
    for path in files:
        stem = _structure_name_from_filename(path)
        if _is_multilabel_name(stem):
            multi_label_files.append(path)
        else:
            per_structure_files.append(path)

    organ_masks: dict[str, np.ndarray] = {}
    sources: dict[str, list[str]] = {}

    def add_organ(organ_id: str, mask: np.ndarray, source_label: str) -> None:
        bool_mask = mask != 0
        if not bool_mask.any():
            return
        if organ_id in organ_masks:
            organ_masks[organ_id] |= bool_mask
        else:
            organ_masks[organ_id] = bool_mask.copy()
        labels = sources.setdefault(organ_id, [])
        if source_label not in labels:
            labels.append(source_label)

    for path in per_structure_files:
        stem = _structure_name_from_filename(path)
        structure = stem
        organ_id = organ_for_structure(structure)
        if organ_id is None and stem.isdigit():
            label_map = resolve_label_map(task, label_map_path)
            structure = label_map.get(int(stem), "")
            organ_id = organ_for_structure(structure)
        if organ_id is None:
            if verbose:
                print(f"[xmirro_patient] skipping unmapped mask file: {path.name}", file=sys.stderr)
            continue
        data = _load_mask_array(path, tuple(scan_shape), scan_affine_lps)
        add_organ(organ_id, data, structure)

    # A single NIfTI file whose filename is not a structure name may still be a
    # multi-label segmentation (e.g. TotalSegmentator's ``total.nii.gz``).
    if not multi_label_files and not organ_masks and len(files) == 1:
        multi_label_files = [files[0]]

    if multi_label_files:
        label_map = resolve_label_map(task, label_map_path)
        for path in multi_label_files:
            data = _load_mask_array(path, tuple(scan_shape), scan_affine_lps)
            label_values = np.unique(data)
            for raw_value in label_values:
                label_id = int(raw_value)
                if label_id <= 0:
                    continue
                structure = label_map.get(label_id)
                if structure is None:
                    if verbose:
                        print(
                            f"[xmirro_patient] label {label_id} in {path.name} missing from label map; skipped",
                            file=sys.stderr,
                        )
                    continue
                organ_id = organ_for_structure(structure)
                if organ_id is None:
                    if verbose:
                        print(
                            f"[xmirro_patient] skipping unmapped structure {structure!r} (label {label_id})",
                            file=sys.stderr,
                        )
                    continue
                add_organ(organ_id, data == raw_value, structure)

    if not organ_masks:
        raise RuntimeError(
            f"No supported organs found in {directory}. Check the structure names/label map "
            f"and supported organ ids: {', '.join(ORGAN_ORDER)}"
        )
    ordered = {organ_id: organ_masks[organ_id] for organ_id in sort_organ_ids(list(organ_masks))}
    return ordered, {organ_id: sources.get(organ_id, []) for organ_id in ordered}
