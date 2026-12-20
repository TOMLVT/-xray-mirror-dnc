#!/usr/bin/env python3
"""Run the X-Ray Mirror patient-specific CT/MR anatomy pipeline.

Example:
    python pipeline/run_patient_pipeline.py \\
        --input scan.nii.gz --out out/patient-001 \\
        --landmarks landmarks.json --task total --modality CT
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from xmirro_patient.pipeline import run_pipeline  # noqa: E402


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Patient CT/MR -> TotalSegmentator masks -> GLB organ meshes + manifest"
    )
    parser.add_argument("--input", required=True, help="NIfTI scan (.nii/.nii.gz) or DICOM directory")
    parser.add_argument("--out", required=True, help="output study directory")
    parser.add_argument("--study-id", default=None, help="manifest study_id (default derived from input)")
    parser.add_argument("--subject-id", default=None, help="manifest subject.id (default = study_id)")
    parser.add_argument("--task", default="total", choices=("total", "total_mr"), help="TotalSegmentator task")
    parser.add_argument("--modality", default="CT", choices=("CT", "MR"), help="source modality")
    parser.add_argument("--model-version", default=None, help="segmentation model version string")
    parser.add_argument("--landmarks", default=None, help="landmarks JSON (fit/check rigid registration)")
    parser.add_argument("--threshold-mm", type=float, default=15.0, help="TRE quality-gate threshold in mm")
    parser.add_argument("--max-triangles", type=int, default=60_000, help="max triangles per organ mesh")
    parser.add_argument(
        "--skip-segment",
        action="store_true",
        help="do not invoke TotalSegmentator; read masks from --masks-dir or <out>/raw_seg",
    )
    parser.add_argument("--masks-dir", default=None, help="directory of precomputed segmentation masks")
    parser.add_argument("--label-map", default=None, help="JSON label map for multi-label _seg.nii.gz")
    parser.add_argument("--device", default="cpu", help="TotalSegmentator device (default: cpu)")
    parser.add_argument(
        "--seg-arg",
        action="append",
        default=[],
        help="extra argument forwarded to TotalSegmentator (repeatable)",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    if args.max_triangles <= 0:
        parser.error("--max-triangles must be positive")
    if args.threshold_mm <= 0:
        parser.error("--threshold-mm must be positive")
    if args.skip_segment and args.masks_dir is None:
        # Allowed: reads from <out>/raw_seg; run_pipeline gives a clear error if absent.
        pass
    try:
        run_pipeline(
            args.input,
            args.out,
            task=args.task,
            modality=args.modality,
            model_version=args.model_version,
            landmarks_path=args.landmarks,
            threshold_mm=args.threshold_mm,
            max_triangles=args.max_triangles,
            skip_segment=args.skip_segment,
            masks_dir=args.masks_dir,
            label_map=args.label_map,
            device=args.device,
            study_id=args.study_id,
            subject_id=args.subject_id,
            extra_seg_args=args.seg_arg,
        )
    except Exception as exc:  # CLI-friendly error
        print(f"error: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
