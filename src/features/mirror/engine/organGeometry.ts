import * as THREE from "three";
import { ORGANS } from "@/constants/organs";
import { merge, sweep } from "./bodyGeometry";

/**
 * Procedural reference organs in the body rig's local centimetre frames
 * (chest space: origin between the shoulders, +x subject's left, +y up, +z
 * forward; pelvis space: origin between the hip landmarks, same axes). Shapes
 * are textbook approximations for education, not segmented patient anatomy.
 */

type V = [number, number, number];
type Profile = readonly (readonly [number, number, number])[];

function ellipsoid(center: V, radii: V, detail: [number, number] = [16, 12], rot: V = [0, 0, 0]): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, detail[0], detail[1]);
  geo.scale(radii[0], radii[1], radii[2]);
  if (rot[0]) geo.rotateX(rot[0]);
  if (rot[1]) geo.rotateY(rot[1]);
  if (rot[2]) geo.rotateZ(rot[2]);
  geo.translate(center[0], center[1], center[2]);
  return geo;
}

function lung(side: 1 | -1): THREE.BufferGeometry {
  // Left lung (+x) sits a little more lateral low down to leave room for the heart.
  const path: V[] =
    side > 0
      ? [[7.0, -2.6, 0.2], [8.0, -7.0, 0.4], [8.7, -12.0, 0.2], [8.5, -17.0, 0.5], [7.6, -20.6, 1.0]]
      : [[-6.8, -2.6, 0.2], [-7.7, -7.0, 0.4], [-8.3, -12.0, 0.2], [-8.1, -17.0, 0.5], [-7.4, -20.6, 1.0]];
  const profile: Profile = [[0, 0.8, 0.7], [0.16, 2.4, 1.8], [0.48, 3.3, 2.5], [0.8, 3.1, 2.4], [1, 1.9, 1.6]];
  return sweep(path, profile, [1, 0, 0], { segments: 40, radial: 16 });
}

function trachea(): THREE.BufferGeometry {
  const airway: Profile = [[0, 0.85, 0.85], [0.5, 0.78, 0.78], [1, 0.7, 0.7]];
  const bronchus: Profile = [[0, 0.62, 0.62], [1, 0.4, 0.4]];
  return merge([
    sweep([[0, 4.8, 0.0], [0, 2.0, 0.3], [0, -0.6, 0.5], [0, -2.0, 0.7]], airway, [1, 0, 0], { segments: 24, radial: 10 }),
    sweep([[0, -2.0, 0.7], [1.6, -2.9, 0.5], [3.6, -3.7, 0.0], [5.2, -4.4, -0.4]], bronchus, [0, 0, 1], { segments: 20, radial: 8 }),
    sweep([[0, -2.0, 0.7], [-1.6, -2.9, 0.5], [-3.6, -3.7, 0.0], [-5.2, -4.4, -0.4]], bronchus, [0, 0, 1], { segments: 20, radial: 8 }),
  ]);
}

function heart(): THREE.BufferGeometry {
  return merge([
    sweep(
      [[0.6, -7.0, 1.8], [1.2, -9.2, 2.9], [2.4, -11.8, 3.7], [3.8, -14.4, 4.2], [4.8, -16.2, 4.4]],
      [[0, 2.6, 2.2], [0.28, 3.5, 2.9], [0.6, 3.5, 2.9], [0.86, 2.4, 2.0], [1, 0.4, 0.4]],
      [1, 0, 0],
      { segments: 40, radial: 16 },
    ),
    ellipsoid([0.0, -8.4, 2.2], [2.6, 2.3, 2.2], [16, 12]),
  ]);
}

function aorta(): THREE.BufferGeometry {
  return sweep(
    [
      [1.0, -7.8, 2.6], [1.1, -5.2, 2.6], [1.6, -3.0, 2.0], [2.6, -2.0, 0.8], [2.5, -2.2, -1.2],
      [1.5, -4.6, -2.5], [0.9, -9.0, -3.1], [0.8, -15.0, -3.5], [0.8, -22.0, -3.8], [0.7, -29.0, -3.7],
    ],
    [[0, 1.15, 1.15], [0.25, 1.05, 1.05], [0.55, 0.9, 0.9], [1, 0.72, 0.72]],
    [1, 0, 0],
    { segments: 72, radial: 10 },
  );
}

function venaCava(): THREE.BufferGeometry {
  return sweep(
    [[-2.6, -27.0, -2.2], [-2.6, -20.0, -2.2], [-2.5, -12.0, -2.0], [-2.2, -7.6, -1.6], [-1.9, -4.2, -1.2]],
    [[0, 0.95, 0.95], [0.6, 0.95, 0.95], [1, 0.78, 0.78]],
    [1, 0, 0],
    { segments: 40, radial: 10 },
  );
}

function liver(): THREE.BufferGeometry {
  return sweep(
    [[-10.0, -25.6, 0.4], [-7.0, -25.1, 1.3], [-2.8, -25.3, 1.8], [1.4, -25.9, 1.7], [4.4, -26.5, 1.1]],
    [[0, 1.9, 2.0], [0.22, 2.6, 2.9], [0.55, 2.7, 3.0], [0.82, 1.9, 2.0], [1, 0.8, 0.9]],
    [0, 0, 1],
    { segments: 52, radial: 16 },
  );
}

function gallbladder(): THREE.BufferGeometry {
  return sweep(
    [[-5.6, -28.4, 1.0], [-5.2, -29.4, 1.4], [-4.7, -30.2, 1.6]],
    [[0, 0.5, 0.5], [0.45, 0.95, 0.85], [1, 0.22, 0.22]],
    [0, 0, 1],
    { segments: 20, radial: 10 },
  );
}

function stomach(): THREE.BufferGeometry {
  return sweep(
    [[2.0, -22.8, 0.4], [3.6, -23.8, 1.4], [5.4, -25.8, 1.8], [5.4, -28.0, 1.6], [3.8, -29.2, 1.0], [2.4, -29.0, 0.5]],
    [[0, 0.75, 0.7], [0.25, 1.8, 1.4], [0.55, 2.4, 1.9], [0.8, 2.0, 1.6], [1, 0.65, 0.55]],
    [1, 0, 0],
    { segments: 44, radial: 14 },
  );
}

function spleen(): THREE.BufferGeometry {
  return ellipsoid([10.5, -24.2, -2.0], [2.0, 2.7, 1.5], [16, 12], [0.2, 0.3, -0.35]);
}

function pancreas(): THREE.BufferGeometry {
  return sweep(
    [[-4.8, -27.8, -2.4], [-1.2, -27.0, -2.9], [3.4, -26.4, -3.0], [8.6, -24.8, -2.8]],
    [[0, 1.15, 0.95], [0.35, 0.95, 0.8], [0.75, 0.72, 0.6], [1, 0.4, 0.35]],
    [0, 1, 0],
    { segments: 40, radial: 10 },
  );
}

function kidney(side: 1 | -1): THREE.BufferGeometry {
  const x = side * 6.7;
  const y0 = side < 0 ? -0.6 : 0; // the right kidney sits slightly lower
  return sweep(
    [
      [x + side * 0.2, -27.6 + y0, -2.8],
      [x + side * 0.5, -30.6 + y0, -3.4],
      [x + side * 0.3, -33.2 + y0, -3.4],
      [x - side * 0.1, -35.0 + y0, -3.0],
    ],
    [[0, 0.85, 0.75], [0.3, 1.85, 1.45], [0.65, 1.95, 1.5], [0.88, 1.4, 1.15], [1, 0.55, 0.5]],
    [1, 0, 0],
    { segments: 30, radial: 14 },
  );
}

function adrenals(): THREE.BufferGeometry {
  return merge([
    ellipsoid([6.4, -26.6, -3.2], [1.25, 0.75, 1.0], [12, 8], [0, 0, -0.25]),
    ellipsoid([-6.4, -27.2, -3.2], [1.25, 0.75, 1.0], [12, 8], [0, 0, 0.25]),
  ]);
}

function colon(): THREE.BufferGeometry {
  return sweep(
    [
      [-8.8, -40.8, 0.2], [-9.0, -36.0, 0.6], [-8.9, -31.2, 0.9], [-7.6, -29.3, 1.3], [-3.2, -28.2, 1.7],
      [2.2, -28.3, 1.8], [7.4, -29.4, 1.5], [8.9, -31.6, 1.0], [9.0, -36.5, 0.5], [8.7, -41.2, 0.2],
      [5.8, -43.8, 0.9], [2.4, -44.8, 1.0], [-0.4, -45.2, 0.5],
    ],
    [[0, 1.35, 1.35], [0.5, 1.3, 1.3], [1, 1.15, 1.15]],
    [0, 1, 0],
    { segments: 100, radial: 12 },
  );
}

function smallIntestine(): THREE.BufferGeometry {
  return sweep(
    [
      [-5.6, -32.6, 2.0], [-1.2, -31.8, 2.6], [4.2, -32.6, 2.2], [5.4, -34.4, 1.8], [1.5, -34.7, 2.7],
      [-4.3, -35.0, 2.5], [-5.3, -36.8, 2.0], [-0.6, -36.4, 2.8], [4.4, -37.2, 2.2], [5.0, -39.0, 1.8],
      [0.8, -38.8, 2.7], [-4.0, -39.6, 2.3], [-4.6, -41.3, 1.7], [-0.4, -40.8, 2.4], [3.6, -41.6, 1.6],
    ],
    [[0, 0.85, 0.85], [0.5, 0.8, 0.8], [1, 0.7, 0.7]],
    [0, 1, 0],
    { segments: 130, radial: 10 },
  );
}

function bladder(): THREE.BufferGeometry {
  return ellipsoid([0, 2.5, 2.8], [2.3, 2.4, 1.9], [18, 14]);
}

/** Build a single reference organ mesh geometry by registry id (testable independently). */
export function buildOrganGeometry(id: string): THREE.BufferGeometry {
  let geo: THREE.BufferGeometry;
  switch (id) {
    case "lung_left": geo = lung(1); break;
    case "lung_right": geo = lung(-1); break;
    case "trachea": geo = trachea(); break;
    case "heart": geo = heart(); break;
    case "aorta": geo = aorta(); break;
    case "vena_cava": geo = venaCava(); break;
    case "liver": geo = liver(); break;
    case "gallbladder": geo = gallbladder(); break;
    case "stomach": geo = stomach(); break;
    case "spleen": geo = spleen(); break;
    case "pancreas": geo = pancreas(); break;
    case "kidney_left": geo = kidney(1); break;
    case "kidney_right": geo = kidney(-1); break;
    case "adrenals": geo = adrenals(); break;
    case "colon": geo = colon(); break;
    case "small_intestine": geo = smallIntestine(); break;
    case "bladder": geo = bladder(); break;
    default: throw new Error(`Unknown organ id: ${id}`);
  }
  // Centre every organ on its own bounding-box centre. OrganDef.normalizedAnchor
  // then places that centre in the live normalized torso space, so the same
  // procedural shape adapts to different heights, widths and waist bends.
  geo.computeBoundingBox();
  const centre = geo.boundingBox!.getCenter(new THREE.Vector3());
  geo.translate(-centre.x, -centre.y, -centre.z);
  // Swept tubes do not carry normals; the X-ray/solid shader needs them.
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

let cached: Record<string, THREE.BufferGeometry> | null = null;

/** All reference organ geometries keyed by registry id (built once, shared read-only). */
export function buildOrganGeometries(): Record<string, THREE.BufferGeometry> {
  if (cached) return cached;
  const out: Record<string, THREE.BufferGeometry> = {};
  for (const organ of ORGANS) out[organ.id] = buildOrganGeometry(organ.id);
  cached = out;
  return out;
}
