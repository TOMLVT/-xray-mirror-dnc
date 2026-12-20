"""Organ surface extraction (marching cubes / voxel faces), decimation, GLB I/O.

All mesh vertex positions are written directly in DICOM LPS millimetres (no
glTF axis swap); the viewer applies ``patient_to_body_mm`` and scales mm->cm.
"""

from __future__ import annotations

import json
import struct
from pathlib import Path
from typing import Any

import numpy as np

GLB_MAGIC = 0x46546C67
CHUNK_JSON = 0x4E4F534A
CHUNK_BIN = 0x004E4942

_COMPONENT_FLOAT = 5126
_COMPONENT_USHORT = 5123
_COMPONENT_UINT = 5125
_ARRAY_BUFFER = 34962
_ELEMENT_ARRAY_BUFFER = 34963


def _skimage_available() -> bool:
    try:
        from skimage import measure  # noqa: F401

        return True
    except Exception:
        return False


def _fallback_voxel_faces(mask: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Build an exposed voxel-face mesh in voxel-index coordinates."""
    mask = np.asarray(mask, dtype=bool)
    nx, ny, nz = mask.shape
    # (direction vector, u vector, v vector) with w = u x v, face centers at
    # voxel index + 0.5 * w and corners at +/- 0.5 u +/- 0.5 v.
    directions = (
        ((1, 0, 0), (0, 1, 0), (0, 0, 1)),
        ((-1, 0, 0), (0, 0, 1), (0, 1, 0)),
        ((0, 1, 0), (0, 0, 1), (1, 0, 0)),
        ((0, -1, 0), (1, 0, 0), (0, 0, 1)),
        ((0, 0, 1), (1, 0, 0), (0, 1, 0)),
        ((0, 0, -1), (0, 1, 0), (1, 0, 0)),
    )
    corner_batches: list[np.ndarray] = []
    for w, u, v in directions:
        w_arr = np.asarray(w, dtype=np.int32)
        # Neighbour in direction w: pad with outside (False) on the + side.
        shifted = np.zeros_like(mask)
        src = []
        dst = []
        for axis, delta in enumerate(w):
            if delta == 1:
                src.append(slice(1, mask.shape[axis]))
                dst.append(slice(0, mask.shape[axis] - 1))
            elif delta == -1:
                src.append(slice(0, mask.shape[axis] - 1))
                dst.append(slice(1, mask.shape[axis]))
            else:
                src.append(slice(None))
                dst.append(slice(None))
        shifted[tuple(dst)] = mask[tuple(src)]
        exposed = np.argwhere(mask & ~shifted)
        if exposed.size == 0:
            continue
        u_arr = np.asarray(u, dtype=np.float64) * 0.5
        v_arr = np.asarray(v, dtype=np.float64) * 0.5
        centers = exposed.astype(np.float64) + 0.5 * w_arr.astype(np.float64)
        # Quad corners in counter-clockwise order for outward normal +w.
        c0 = centers - u_arr - v_arr
        c1 = centers + u_arr - v_arr
        c2 = centers + u_arr + v_arr
        c3 = centers - u_arr + v_arr
        corner_batches.append(np.stack([c0, c1, c2, c3], axis=1))  # (N, 4, 3)

    if not corner_batches:
        return np.zeros((0, 3), dtype=np.float64), np.zeros((0, 3), dtype=np.int64)
    corners = np.concatenate(corner_batches, axis=0)  # (F, 4, 3)
    parity = np.rint(corners * 2.0).astype(np.int64)  # half-integer lattice
    flat = parity.reshape(-1, 3)
    # Deduplicate corner coordinates into shared vertices.
    key = (
        (flat[:, 0].astype(np.int64) + 1_000_000) * 4_000_000_000_000
        + (flat[:, 1].astype(np.int64) + 1_000_000) * 2_000_000
        + (flat[:, 2].astype(np.int64) + 1_000_000)
    )
    _, first_index, inverse = np.unique(key, return_index=True, return_inverse=True)
    vertices = flat[first_index].astype(np.float64) * 0.5
    quads = inverse.reshape(-1, 4)
    faces = np.concatenate(
        [quads[:, [0, 1, 2]], quads[:, [0, 2, 3]]], axis=0
    ).astype(np.int64)
    return vertices, faces


def _marching_cubes(mask: np.ndarray) -> tuple[np.ndarray, np.ndarray] | None:
    from skimage import measure

    padded = np.pad(mask.astype(np.uint8), 1, mode="constant", constant_values=0)
    if not padded.any():
        return None
    try:
        verts, faces, _, _ = measure.marching_cubes(
            padded, level=0.5, spacing=(1.0, 1.0, 1.0), allow_degenerate=False
        )
    except TypeError:  # older scikit-image without allow_degenerate
        verts, faces, _, _ = measure.marching_cubes(padded, level=0.5, spacing=(1.0, 1.0, 1.0))
    # Undo the one-voxel padding offset; vertex coords remain in voxel-index space.
    vertices = np.asarray(verts, dtype=np.float64) - 1.0
    return vertices, np.asarray(faces, dtype=np.int64)


def _transform_vertices(vertices: np.ndarray, affine_lps: np.ndarray) -> np.ndarray:
    affine = np.asarray(affine_lps, dtype=np.float64)
    return vertices @ affine[:3, :3].T + affine[:3, 3]


def signed_volume(vertices: np.ndarray, faces: np.ndarray) -> float:
    verts = np.asarray(vertices, dtype=np.float64)
    tris = verts[np.asarray(faces, dtype=np.int64)]
    return float(np.einsum("ij,ij->i", tris[:, 0], np.cross(tris[:, 1], tris[:, 2])).sum() / 6.0)


def ensure_outward(vertices: np.ndarray, faces: np.ndarray) -> np.ndarray:
    if faces.size == 0:
        return faces
    if signed_volume(vertices, faces) < 0:
        return faces[:, ::-1].copy()
    return faces


def cluster_decimate(
    vertices: np.ndarray, faces: np.ndarray, max_triangles: int
) -> tuple[np.ndarray, np.ndarray]:
    """Display-only vertex-clustering decimation until faces <= max_triangles."""
    if len(faces) <= max_triangles or len(vertices) == 0:
        return vertices, faces
    verts = np.asarray(vertices, dtype=np.float64)
    tris = np.asarray(faces, dtype=np.int64)
    extent = float(np.linalg.norm(verts.max(axis=0) - verts.min(axis=0)))
    if extent <= 0:
        return verts, tris
    cell = max(extent / 128.0, 1e-6)
    best: tuple[np.ndarray, np.ndarray] | None = None
    origin = verts.min(axis=0)
    for _ in range(48):
        keys = np.floor((verts - origin) / cell).astype(np.int64)
        _, inverse, counts = np.unique(keys, axis=0, return_inverse=True, return_counts=True)
        # Representative vertex = centroid of the cluster.
        rep = np.zeros((counts.shape[0], 3), dtype=np.float64)
        np.add.at(rep, inverse, verts)
        rep /= counts[:, None]
        new_faces = inverse[tris]
        valid = (
            (new_faces[:, 0] != new_faces[:, 1])
            & (new_faces[:, 1] != new_faces[:, 2])
            & (new_faces[:, 0] != new_faces[:, 2])
        )
        new_faces = new_faces[valid]
        if len(new_faces) <= max_triangles and len(new_faces) > 0:
            best = (rep, new_faces.astype(np.int64))
            # Try a slightly smaller cell to keep more detail while staying under budget.
            coarse_cell = cell
            fine_cell = cell / 1.3
            for _ in range(5):
                mid = (coarse_cell + fine_cell) / 2.0
                keys_mid = np.floor((verts - origin) / mid).astype(np.int64)
                _, inv_mid, cnt_mid = np.unique(keys_mid, axis=0, return_inverse=True, return_counts=True)
                rep_mid = np.zeros((cnt_mid.shape[0], 3), dtype=np.float64)
                np.add.at(rep_mid, inv_mid, verts)
                rep_mid /= cnt_mid[:, None]
                faces_mid = inv_mid[tris]
                ok = (
                    (faces_mid[:, 0] != faces_mid[:, 1])
                    & (faces_mid[:, 1] != faces_mid[:, 2])
                    & (faces_mid[:, 0] != faces_mid[:, 2])
                )
                faces_mid = faces_mid[ok]
                if 0 < len(faces_mid) <= max_triangles:
                    best = (rep_mid, faces_mid.astype(np.int64))
                    fine_cell = mid
                else:
                    coarse_cell = mid
            break
        if len(new_faces) == 0:
            break
        cell *= 2.0
    if best is None:
        # Last resort: evenly sample triangles (keeps a valid indexed mesh).
        keep = tris[:max_triangles]
        return verts, keep
    _, best_faces = best
    return best[0], ensure_outward(best[0], best_faces)


def compute_vertex_normals(vertices: np.ndarray, faces: np.ndarray) -> np.ndarray:
    verts = np.asarray(vertices, dtype=np.float64)
    tris = verts[np.asarray(faces, dtype=np.int64)]
    face_normals = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    normals = np.zeros_like(verts)
    if face_normals.size:
        for corner in range(3):
            np.add.at(normals, np.asarray(faces, dtype=np.int64)[:, corner], face_normals)
    lengths = np.linalg.norm(normals, axis=1)
    valid = lengths > 1e-12
    normals[valid] /= lengths[valid, None]
    normals[~valid] = (0.0, 1.0, 0.0)
    return normals


def extract_surface(
    mask: np.ndarray,
    affine_lps: np.ndarray,
    *,
    max_triangles: int = 60_000,
    prefer_skimage: bool = True,
) -> dict[str, Any] | None:
    """Extract an outward-oriented triangle mesh in DICOM LPS millimetres."""
    array = np.asarray(mask) != 0
    if not array.any():
        return None
    if max_triangles is not None and int(max_triangles) <= 0:
        raise ValueError("max_triangles must be positive")

    # Crop to the occupied bounding box: keeps marching cubes fast on full CTs.
    indices = np.argwhere(array)
    crop_lo = indices.min(axis=0)
    crop_hi = indices.max(axis=0) + 1
    cropped = array[crop_lo[0] : crop_hi[0], crop_lo[1] : crop_hi[1], crop_lo[2] : crop_hi[2]]

    mesh = None
    backend = "voxel_faces"
    if prefer_skimage and _skimage_available():
        try:
            mesh = _marching_cubes(cropped)
            if mesh is not None:
                backend = "marching_cubes"
        except Exception:
            mesh = None
    if mesh is None:
        mesh = _fallback_voxel_faces(cropped)
    vertices_index, faces = mesh
    if len(faces) == 0:
        return None
    # Restore original voxel indices before applying the voxel->LPS affine.
    vertices_index = vertices_index + crop_lo.astype(np.float64)
    vertices = _transform_vertices(vertices_index, affine_lps)
    faces = ensure_outward(vertices, faces)
    if len(faces) > int(max_triangles):
        vertices, faces = cluster_decimate(vertices, faces, int(max_triangles))
    normals = compute_vertex_normals(vertices, faces)
    return {
        "vertices": vertices.astype(np.float32, copy=False),
        "faces": faces.astype(np.uint32, copy=False),
        "normals": normals.astype(np.float32, copy=False),
        "backend": backend,
    }


def _pad4(data: bytes, fill: bytes = b"\x00") -> bytes:
    remainder = len(data) % 4
    return data if remainder == 0 else data + fill * (4 - remainder)


def write_glb(
    path: str | Path,
    vertices: np.ndarray,
    faces: np.ndarray,
    normals: np.ndarray | None = None,
    *,
    name: str | None = None,
) -> None:
    """Write a binary glTF 2.0 (.glb) with one indexed triangle mesh."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    verts = np.ascontiguousarray(vertices, dtype="<f4")
    tris = np.ascontiguousarray(faces)
    if verts.ndim != 2 or verts.shape[1] != 3:
        raise ValueError("vertices must be N x 3")
    if tris.ndim != 2 or tris.shape[1] != 3:
        raise ValueError("faces must be M x 3")
    if not np.isfinite(verts).all():
        raise ValueError("mesh vertices contain non-finite values")
    if tris.size and (int(tris.min()) < 0 or int(tris.max()) >= len(verts)):
        raise ValueError("face indices out of range")

    if normals is None:
        norms = compute_vertex_normals(verts.astype(np.float64), tris.astype(np.int64))
    else:
        norms = np.asarray(normals, dtype=np.float64)
        if norms.shape != verts.shape:
            raise ValueError("normals must match vertex shape")
    norm_array = np.ascontiguousarray(norms, dtype="<f4")

    use_short = len(verts) <= 65535
    index_array = np.ascontiguousarray(tris, dtype="<u2" if use_short else "<u4")

    pos_bytes = verts.tobytes()
    norm_bytes = norm_array.tobytes()
    idx_bytes = index_array.tobytes()

    chunks: list[bytes] = []
    views: list[dict[str, Any]] = []
    offset = 0

    def add_view(payload: bytes, target: int) -> int:
        nonlocal offset
        pad = (-len(payload)) % 4
        chunks.append(payload + b"\x00" * pad)
        views.append(
            {
                "buffer": 0,
                "byteOffset": offset,
                "byteLength": len(payload),
                "target": target,
            }
        )
        offset += len(payload) + pad
        return len(views) - 1

    pos_view = add_view(pos_bytes, _ARRAY_BUFFER)
    norm_view = add_view(norm_bytes, _ARRAY_BUFFER)
    idx_view = add_view(idx_bytes, _ELEMENT_ARRAY_BUFFER)
    binary = b"".join(chunks)

    accessors: list[dict[str, Any]] = [
        {
            "bufferView": pos_view,
            "componentType": _COMPONENT_FLOAT,
            "count": int(verts.shape[0]),
            "type": "VEC3",
            "min": [float(v) for v in verts.min(axis=0)],
            "max": [float(v) for v in verts.max(axis=0)],
        },
        {
            "bufferView": norm_view,
            "componentType": _COMPONENT_FLOAT,
            "count": int(norm_array.shape[0]),
            "type": "VEC3",
        },
        {
            "bufferView": idx_view,
            "componentType": _COMPONENT_USHORT if use_short else _COMPONENT_UINT,
            "count": int(index_array.size),
            "type": "SCALAR",
        },
    ]

    node_name = name or path.stem
    document = {
        "asset": {"version": "2.0", "generator": "xmirro_patient_pipeline"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0, "name": node_name}],
        "meshes": [
            {
                "name": node_name,
                "primitives": [
                    {
                        "attributes": {"POSITION": 0, "NORMAL": 1},
                        "indices": 2,
                        "mode": 4,
                    }
                ],
            }
        ],
        "accessors": accessors,
        "bufferViews": views,
        "buffers": [{"byteLength": len(binary)}],
    }

    json_bytes = json.dumps(document, separators=(",", ":"), allow_nan=False).encode("utf-8")
    json_chunk = _pad4(json_bytes, b" ")
    bin_chunk = _pad4(binary, b"\x00")
    total_length = 12 + 8 + len(json_chunk) + 8 + len(bin_chunk)

    with path.open("wb") as handle:
        handle.write(struct.pack("<III", GLB_MAGIC, 2, total_length))
        handle.write(struct.pack("<II", len(json_chunk), CHUNK_JSON))
        handle.write(json_chunk)
        handle.write(struct.pack("<II", len(bin_chunk), CHUNK_BIN))
        handle.write(bin_chunk)


def read_glb(path: str | Path) -> dict[str, Any]:
    """Read back the first triangle primitive of a GLB (used by tests/validation)."""
    raw = Path(path).read_bytes()
    if len(raw) < 20:
        raise ValueError("GLB too small")
    magic, version, total_length = struct.unpack_from("<III", raw, 0)
    if magic != GLB_MAGIC or version != 2:
        raise ValueError("not a glTF 2.0 binary file")
    if total_length > len(raw):
        raise ValueError("truncated GLB")
    offset = 12
    document = None
    binary = b""
    while offset + 8 <= total_length:
        chunk_len, chunk_type = struct.unpack_from("<II", raw, offset)
        offset += 8
        payload = raw[offset : offset + chunk_len]
        offset += chunk_len
        if chunk_type == CHUNK_JSON:
            document = json.loads(payload.decode("utf-8"))
        elif chunk_type == CHUNK_BIN:
            binary = payload
    if document is None:
        raise ValueError("GLB missing JSON chunk")

    primitive = document["meshes"][0]["primitives"][0]
    attributes = primitive["attributes"]
    accessors = document["accessors"]
    views = document["bufferViews"]

    def _dtype(component_type: int) -> np.dtype:
        return {
            _COMPONENT_FLOAT: np.dtype("<f4"),
            _COMPONENT_USHORT: np.dtype("<u2"),
            _COMPONENT_UINT: np.dtype("<u4"),
            5121: np.dtype("u1"),
            5122: np.dtype("<i2"),
        }[component_type]

    def read_accessor(index: int) -> np.ndarray:
        accessor = accessors[index]
        view = views[accessor["bufferView"]]
        dtype = _dtype(int(accessor["componentType"]))
        components = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[accessor["type"]]
        count = int(accessor["count"])
        start = int(view.get("byteOffset", 0)) + int(accessor.get("byteOffset", 0))
        nbytes = count * components * dtype.itemsize
        arr = np.frombuffer(binary, dtype=dtype, count=count * components, offset=start).copy()
        if components > 1:
            arr = arr.reshape(count, components)
        return arr

    positions = read_accessor(attributes["POSITION"]).astype(np.float64)
    normals = (
        read_accessor(attributes["NORMAL"]).astype(np.float64)
        if "NORMAL" in attributes
        else None
    )
    indices_raw = primitive.get("indices")
    if indices_raw is not None:
        faces = read_accessor(indices_raw).astype(np.int64).reshape(-1, 3)
    else:
        faces = np.arange(len(positions), dtype=np.int64).reshape(-1, 3)
    return {
        "vertices": positions,
        "faces": faces,
        "normals": normals,
        "document": document,
        "binary_size": len(binary),
    }
