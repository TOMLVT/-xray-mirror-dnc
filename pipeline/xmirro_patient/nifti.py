"""NIfTI/DICOM loading, voxel->LPS conversion, and mask measurements.

NIfTI stores an RAS+ affine; DICOM/SimpleITK and the viewer contract use DICOM
LPS millimetres.  ``affine_lps = diag([-1, -1, 1, 1]) @ affine_ras``.
"""

from __future__ import annotations

import gzip
import math
import struct
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np

LPS_FROM_RAS = np.diag([-1.0, -1.0, 1.0, 1.0])

# NIfTI-1 datatype codes -> numpy dtype (native byte order handled separately).
_NIFTI_DTYPES: dict[int, str] = {
    2: "u1",
    4: "i2",
    8: "i4",
    16: "f4",
    64: "f8",
    256: "i1",
    512: "u2",
    768: "u4",
    1024: "i8",
    1280: "u8",
}
_DTYPE_TO_NIFTI: dict[str, tuple[int, int]] = {
    "uint8": (2, 8),
    "int16": (4, 16),
    "int32": (8, 32),
    "float32": (16, 32),
    "float64": (64, 64),
    "int8": (256, 8),
    "uint16": (512, 16),
    "uint32": (768, 32),
    "int64": (1024, 64),
    "uint64": (1280, 64),
}


@dataclass
class Volume:
    data: np.ndarray
    affine_lps: np.ndarray
    spacing_mm: tuple[float, float, float]
    orientation: str
    source_format: str


def to_lps_affine(affine_ras: np.ndarray) -> np.ndarray:
    return LPS_FROM_RAS @ np.asarray(affine_ras, dtype=np.float64)


def to_ras_affine(affine_lps: np.ndarray) -> np.ndarray:
    return LPS_FROM_RAS @ np.asarray(affine_lps, dtype=np.float64)


def _as_affine4(matrix: Any, label: str) -> np.ndarray:
    affine = np.asarray(matrix, dtype=np.float64)
    if affine.shape == (3, 4):
        full = np.eye(4, dtype=np.float64)
        full[:3, :4] = affine
        affine = full
    if affine.shape != (4, 4):
        raise ValueError(f"{label}: expected a 4x4 affine, got shape {affine.shape}")
    if not np.isfinite(affine).all():
        raise ValueError(f"{label}: affine contains non-finite values")
    if abs(np.linalg.det(affine)) < 1e-12:
        raise ValueError(f"{label}: affine is singular")
    return affine


def validate_geometry(affine_lps: Any, shape: tuple[int, ...] | list[int]) -> tuple[np.ndarray, tuple[float, float, float], float]:
    """Validate affine/spacing finiteness and return (affine, spacing_mm, voxel_mm3)."""
    affine = _as_affine4(affine_lps, "geometry")
    if len(shape) != 3 or any(int(n) <= 0 for n in shape):
        raise ValueError(f"expected a 3D volume shape, got {shape}")
    linear = affine[:3, :3]
    spacing = tuple(float(np.linalg.norm(linear[:, axis])) for axis in range(3))
    if len(spacing) != 3 or any(not math.isfinite(s) or s <= 0 for s in spacing):
        raise ValueError(f"invalid voxel spacing: {spacing}")
    voxel_mm3 = float(abs(np.linalg.det(linear)))
    if not math.isfinite(voxel_mm3) or voxel_mm3 <= 0:
        raise ValueError("invalid voxel volume from affine")
    return affine, spacing, voxel_mm3


def _orientation_code(affine_ras: np.ndarray) -> str:
    """Coarse 3-letter NIfTI axcode (RAS/LPS...) for provenance only."""
    linear = np.asarray(affine_ras, dtype=np.float64)[:3, :3]
    labels = []
    for axis in range(3):
        column = linear[:, axis]
        dominant = int(np.argmax(np.abs(column)))
        positive = column[dominant] >= 0
        if dominant == 0:
            labels.append("R" if positive else "L")
        elif dominant == 1:
            labels.append("A" if positive else "P")
        else:
            labels.append("S" if positive else "I")
    return "".join(labels)


def _nibabel_available() -> bool:
    try:
        import nibabel  # noqa: F401

        return True
    except Exception:
        return False


def _squeeze_3d(data: np.ndarray, label: str) -> np.ndarray:
    array = np.asarray(data)
    while array.ndim > 3 and array.shape[-1] == 1:
        array = array[..., 0]
    if array.ndim != 3:
        raise ValueError(f"{label}: expected a 3D volume, got shape {array.shape}")
    return array


def _qform_affine(header: bytes, endian: str) -> np.ndarray:
    pixdim = struct.unpack_from(endian + "8f", header, 76)
    qfac = -1.0 if pixdim[0] < 0 else 1.0
    b, c, d = struct.unpack_from(endian + "3f", header, 256)
    ox, oy, oz = struct.unpack_from(endian + "3f", header, 268)
    a_sq = 1.0 - (b * b + c * c + d * d)
    a = math.sqrt(a_sq) if a_sq > 0 else 0.0
    rotation = np.array(
        [
            [a * a + b * b - c * c - d * d, 2 * (b * c - a * d), 2 * (b * d + a * c)],
            [2 * (b * c + a * d), a * a + c * c - b * b - d * d, 2 * (c * d - a * b)],
            [2 * (b * d - a * c), 2 * (c * d + a * b), a * a + d * d - b * b - c * c],
        ],
        dtype=np.float64,
    )
    affine = np.eye(4, dtype=np.float64)
    affine[:3, :3] = rotation @ np.diag([pixdim[1], pixdim[2], pixdim[3] * qfac])
    affine[:3, 3] = [ox, oy, oz]
    return affine


def read_nifti_fallback(path: str | Path) -> tuple[np.ndarray, np.ndarray]:
    """Minimal pure-numpy NIfTI-1 reader (.nii / .nii.gz), RAS+ affine."""
    path = Path(path)
    raw = path.read_bytes()
    if raw[:2] == b"\x1f\x8b":
        raw = gzip.decompress(raw)
    if len(raw) < 352:
        raise ValueError(f"{path.name}: file too small for NIfTI-1")
    little = struct.unpack_from("<i", raw, 0)[0]
    big = struct.unpack_from(">i", raw, 0)[0]
    if little == 348:
        endian = "<"
    elif big == 348:
        endian = ">"
    else:
        raise ValueError(f"{path.name}: not a NIfTI-1 file (sizeof_hdr != 348)")
    dims = struct.unpack_from(endian + "8h", raw, 40)
    ndim = int(dims[0])
    if ndim < 3:
        raise ValueError(f"{path.name}: expected 3D NIfTI, dim[0]={ndim}")
    shape = tuple(int(n) for n in dims[1:4])
    if any(n <= 0 for n in shape):
        raise ValueError(f"{path.name}: invalid dims {shape}")
    if ndim > 3 and any(int(n) != 1 for n in dims[4:ndim]):
        raise ValueError(f"{path.name}: 4D+ volume not supported by fallback reader")
    datatype = struct.unpack_from(endian + "h", raw, 70)[0]
    if datatype not in _NIFTI_DTYPES:
        raise ValueError(f"{path.name}: unsupported NIfTI datatype code {datatype}")
    vox_offset = struct.unpack_from(endian + "f", raw, 108)[0]
    offset = int(vox_offset) if math.isfinite(vox_offset) and vox_offset >= 352 else 352
    slope, intercept = struct.unpack_from(endian + "2f", raw, 112)
    sform_code = struct.unpack_from(endian + "h", raw, 254)[0]
    qform_code = struct.unpack_from(endian + "h", raw, 252)[0]
    pixdim = struct.unpack_from(endian + "8f", raw, 76)

    if sform_code > 0:
        srow_x = struct.unpack_from(endian + "4f", raw, 280)
        srow_y = struct.unpack_from(endian + "4f", raw, 296)
        srow_z = struct.unpack_from(endian + "4f", raw, 312)
        affine = np.array([srow_x, srow_y, srow_z, (0.0, 0.0, 0.0, 1.0)], dtype=np.float64)
    elif qform_code > 0:
        affine = _qform_affine(raw[:348], endian)
    else:
        affine = np.diag([pixdim[1], pixdim[2], pixdim[3], 1.0]).astype(np.float64)

    dtype = np.dtype(endian + _NIFTI_DTYPES[datatype])
    count = int(np.prod(shape))
    nbytes = count * dtype.itemsize
    if offset + nbytes > len(raw):
        raise ValueError(f"{path.name}: truncated image data")
    data = np.frombuffer(raw, dtype=dtype, count=count, offset=offset).reshape(shape, order="F")
    data = data.astype(np.float64 if datatype in (16, 64) else np.int32, copy=True)
    if math.isfinite(slope) and slope != 0.0:
        if math.isfinite(intercept) and intercept != 0.0:
            data = data * slope + intercept
        elif slope != 1.0:
            data = data * slope
    return data, affine


def write_nifti_fallback(path: str | Path, data: np.ndarray, affine_ras: np.ndarray) -> None:
    """Minimal pure-numpy NIfTI-1 writer using the sform (RAS+ affine)."""
    path = Path(path)
    array = np.asarray(data)
    if array.ndim != 3:
        raise ValueError(f"expected 3D array, got shape {array.shape}")
    affine = _as_affine4(affine_ras, "affine_ras")
    key = str(array.dtype)
    if key not in _DTYPE_TO_NIFTI:
        array = array.astype(np.float32)
        key = "float32"
    datatype, bitpix = _DTYPE_TO_NIFTI[key]
    spacing = [float(np.linalg.norm(affine[:3, axis])) for axis in range(3)]

    header = bytearray(348)
    struct.pack_into("<i", header, 0, 348)
    struct.pack_into("<8h", header, 40, 3, array.shape[0], array.shape[1], array.shape[2], 0, 0, 0, 0)
    struct.pack_into("<h", header, 70, datatype)
    struct.pack_into("<h", header, 72, bitpix)
    struct.pack_into("<8f", header, 76, 1.0, spacing[0], spacing[1], spacing[2], 0.0, 0.0, 0.0, 0.0)
    struct.pack_into("<f", header, 108, 352.0)
    struct.pack_into("<2f", header, 112, 1.0, 0.0)
    header[123] = 2  # xyzt_units: mm
    struct.pack_into("<h", header, 252, 0)
    struct.pack_into("<h", header, 254, 1)  # sform_code: scanner anatomical
    struct.pack_into("<4f", header, 280, *[float(v) for v in affine[0, :4]])
    struct.pack_into("<4f", header, 296, *[float(v) for v in affine[1, :4]])
    struct.pack_into("<4f", header, 312, *[float(v) for v in affine[2, :4]])
    header[344:348] = b"n+1\x00"

    payload = bytes(header) + b"\x00\x00\x00\x00" + array.tobytes(order="F")
    if path.name.endswith(".gz"):
        with gzip.open(path, "wb") as handle:
            handle.write(payload)
    else:
        path.write_bytes(payload)


def read_nifti(path: str | Path, prefer_nibabel: bool = True) -> tuple[np.ndarray, np.ndarray, str]:
    """Read a NIfTI volume; returns (data[i,j,k], affine_ras, raw_axcode)."""
    path = Path(path)
    if prefer_nibabel:
        try:
            import nibabel as nib

            image = nib.load(str(path))
            data = _squeeze_3d(np.asanyarray(image.dataobj), path.name)
            affine = np.asarray(image.affine, dtype=np.float64)
            _as_affine4(affine, path.name)
            return data, affine, _orientation_code(affine)
        except ImportError:
            pass
    data, affine = read_nifti_fallback(path)
    return data, affine, _orientation_code(affine)


def write_mask_nifti(path: str | Path, mask: np.ndarray, affine_lps: np.ndarray) -> None:
    """Write a uint8 mask NIfTI, converting the LPS affine to NIfTI RAS+."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    affine_ras = to_ras_affine(affine_lps)
    array = np.asarray(mask, dtype=np.uint8)
    try:
        import nibabel as nib

        image = nib.Nifti1Image(array, affine_ras)
        image.header.set_xyzt_units("mm")
        nib.save(image, str(path))
        return
    except ImportError:
        pass
    write_nifti_fallback(path, array, affine_ras)


def _load_dicom_directory(path: Path) -> tuple[np.ndarray, np.ndarray, tuple[float, float, float], str]:
    try:
        import SimpleITK as sitk
    except Exception as exc:  # pragma: no cover - optional dependency
        raise RuntimeError(
            "DICOM directory input requires SimpleITK (pip install SimpleITK); "
            "alternatively convert the series to NIfTI first."
        ) from exc
    files = sitk.ImageSeriesReader.GetGDCMSeriesFileNames(str(path))
    if not files:
        raise ValueError(f"no DICOM series found in {path}")
    reader = sitk.ImageSeriesReader()
    reader.SetFileNames(files)
    image = reader.Execute()
    array_zyx = sitk.GetArrayFromImage(image)
    data = np.transpose(array_zyx, (2, 1, 0))
    spacing = tuple(float(v) for v in image.GetSpacing())
    direction = np.asarray(image.GetDirection(), dtype=np.float64).reshape(3, 3)
    origin = np.asarray(image.GetOrigin(), dtype=np.float64)
    affine_lps = np.eye(4, dtype=np.float64)
    affine_lps[:3, :3] = direction @ np.diag(spacing)
    affine_lps[:3, 3] = origin
    return data, affine_lps, spacing, "LPS"


def load_volume(path: str | Path) -> Volume:
    """Load a .nii/.nii.gz NIfTI volume or (optional) a DICOM directory."""
    source = Path(path)
    if not source.exists():
        raise FileNotFoundError(f"input not found: {source}")
    if source.is_dir():
        data, affine_lps, spacing, orientation = _load_dicom_directory(source)
        affine_lps, spacing_validated, _ = validate_geometry(affine_lps, data.shape)
        return Volume(data, affine_lps, spacing_validated, orientation, "dicom")
    if source.name.endswith(".nii") or source.name.endswith(".nii.gz"):
        data, affine_ras, orientation = read_nifti(source)
        affine_lps = to_lps_affine(affine_ras)
        affine_lps, spacing, _ = validate_geometry(affine_lps, data.shape)
        return Volume(data, affine_lps, spacing, orientation, "nifti")
    raise ValueError(f"unsupported input format: {source} (expected .nii, .nii.gz or DICOM directory)")


def compute_mask_measurements(mask: np.ndarray, affine_lps: np.ndarray) -> dict[str, Any]:
    """Volume and exact LPS bounding box of a full-resolution binary mask."""
    array = np.asarray(mask) != 0
    affine = _as_affine4(affine_lps, "affine_lps")
    shape = array.shape
    if len(shape) != 3:
        raise ValueError(f"mask must be 3D, got shape {shape}")
    count = int(np.count_nonzero(array))
    linear = affine[:3, :3]
    voxel_mm3 = float(abs(np.linalg.det(linear)))
    volume_ml = count * voxel_mm3 / 1000.0
    if count == 0:
        return {
            "volume_ml": 0.0,
            "bbox_mm": None,
            "bbox_size_mm": None,
        }

    # Chunked transform of occupied voxel centers avoids a huge N x 3 array.
    ijk = np.argwhere(array)
    mins = np.full(3, np.inf, dtype=np.float64)
    maxs = np.full(3, -np.inf, dtype=np.float64)
    chunk = 250_000
    for start in range(0, ijk.shape[0], chunk):
        part = ijk[start : start + chunk].astype(np.float64)
        centers = part @ linear.T + affine[:3, 3]
        mins = np.minimum(mins, centers.min(axis=0))
        maxs = np.maximum(maxs, centers.max(axis=0))
    # Expand voxel centers to voxel-cube corners (exact for rotated affines).
    half_extent = 0.5 * np.abs(linear).sum(axis=1)
    bbox_min = mins - half_extent
    bbox_max = maxs + half_extent
    bbox_size = bbox_max - bbox_min
    return {
        "volume_ml": float(round(volume_ml, 6)),
        "bbox_mm": {
            "min": [float(round(v, 4)) for v in bbox_min],
            "max": [float(round(v, 4)) for v in bbox_max],
        },
        "bbox_size_mm": [float(round(v, 4)) for v in bbox_size],
    }
