import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { ORGAN_BY_ID, type OrganSystemKey } from "../core/organs";
import {
  resolvePatientRegistration,
  validatePatientStudy,
  type PatientOrganManifest,
  type PatientStudyManifest,
} from "../core/patientStudy";
import type { RegistrationResolution } from "../core/registration";

/** A loaded patient organ mesh; geometry is baked into BodyRig chest-local centimetres. */
export interface LoadedPatientOrgan {
  id: string;
  label: string;
  system: OrganSystemKey;
  geometry: THREE.BufferGeometry;
  /** Label anchor in chest-local centimetres. */
  anchor: [number, number, number];
  manifest: PatientOrganManifest;
}

export interface LoadedPatientStudy {
  manifest: PatientStudyManifest;
  organs: LoadedPatientOrgan[];
  registration: RegistrationResolution;
  /** True only when an independent check landmark passes the TRE quality gate. */
  overlayAllowed: boolean;
  /** Display label for the panel/state (e.g. bundled demo path or uploaded manifest name). */
  sourceLabel: string;
}

function parseManifestJson(text: string, where: string): PatientStudyManifest {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new Error(`${where}: invalid JSON (${error instanceof Error ? error.message : String(error)})`);
  }
  return validatePatientStudy(raw);
}

function rowMajorMatrix(values: readonly number[]): THREE.Matrix4 {
  return new THREE.Matrix4().set(
    values[0]!, values[1]!, values[2]!, values[3]!,
    values[4]!, values[5]!, values[6]!, values[7]!,
    values[8]!, values[9]!, values[10]!, values[11]!,
    values[12]!, values[13]!, values[14]!, values[15]!,
  );
}

function parseGlbGeometry(buffer: ArrayBuffer): Promise<THREE.BufferGeometry> {
  const loader = new GLTFLoader();
  return new Promise((resolve, reject) => {
    loader.parse(
      buffer,
      "",
      (gltf) => {
        gltf.scene.updateMatrixWorld(true);
        const pieces: THREE.BufferGeometry[] = [];
        gltf.scene.traverse((object) => {
          const mesh = object as THREE.Mesh;
          if (!mesh.isMesh || !mesh.geometry) return;
          const geo = mesh.geometry.clone();
          geo.applyMatrix4(mesh.matrixWorld);
          if (!geo.getAttribute("position")) return;
          for (const name of Object.keys(geo.attributes)) {
            if (name !== "position" && name !== "normal") geo.deleteAttribute(name);
          }
          if (!geo.getAttribute("normal")) geo.computeVertexNormals();
          pieces.push(geo);
        });
        if (pieces.length === 0) {
          reject(new Error("GLB contains no triangle mesh"));
          return;
        }
        let merged: THREE.BufferGeometry;
        if (pieces.length === 1) {
          merged = pieces[0]!;
        } else {
          const flat = pieces.map((geo) => (geo.index ? geo.toNonIndexed() : geo));
          const result = mergeGeometries(flat, false);
          if (!result) {
            reject(new Error("GLB meshes could not be merged"));
            return;
          }
          merged = result;
          for (const geo of flat) geo.dispose();
        }
        if (merged.getAttribute("position").count < 3) {
          reject(new Error("GLB mesh has fewer than 3 vertices"));
          return;
        }
        resolve(merged);
      },
      (error) => reject(error instanceof Error ? error : new Error(String(error))),
    );
  });
}

async function loadStudy(
  manifest: PatientStudyManifest,
  sourceLabel: string,
  meshLoader: (organ: PatientOrganManifest) => Promise<ArrayBuffer>,
): Promise<LoadedPatientStudy> {
  const registration = resolvePatientRegistration(manifest);
  const transform = registration.transform ? rowMajorMatrix(registration.transform) : null;
  const toCm = new THREE.Matrix4().makeScale(0.1, 0.1, 0.1);
  const organs: LoadedPatientOrgan[] = [];
  for (const organ of manifest.organs) {
    let buffer: ArrayBuffer;
    try {
      buffer = await meshLoader(organ);
    } catch (error) {
      throw new Error(
        `Could not load mesh "${organ.mesh_uri}" for ${organ.label}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    let geometry: THREE.BufferGeometry;
    try {
      geometry = await parseGlbGeometry(buffer);
    } catch (error) {
      throw new Error(
        `Invalid GLB "${organ.mesh_uri}" for ${organ.label}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    // Patient meshes are authored in DICOM LPS mm; register to the body chest frame, then convert mm → cm.
    if (transform) geometry.applyMatrix4(transform);
    geometry.applyMatrix4(toCm);
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    const box = geometry.boundingBox;
    if (!box || !Number.isFinite(box.min.x) || !Number.isFinite(box.max.x) || box.isEmpty()) {
      geometry.dispose();
      throw new Error(`GLB "${organ.mesh_uri}" has non-finite or empty geometry`);
    }
    const center = box.getCenter(new THREE.Vector3());
    const def = ORGAN_BY_ID[organ.id];
    organs.push({
      id: organ.id,
      label: def ? def.label : organ.label,
      system: organ.system,
      geometry,
      anchor: [center.x, center.y, center.z],
      manifest: organ,
    });
  }
  return {
    manifest,
    organs,
    registration,
    overlayAllowed: registration.gatePassed,
    sourceLabel,
  };
}

/** Load the bundled or hosted patient study referenced by a manifest URL. */
export async function loadPatientStudyFromUrl(manifestUrl: string): Promise<LoadedPatientStudy> {
  const absoluteManifest = new URL(manifestUrl, document.baseURI).href;
  const response = await fetch(absoluteManifest);
  if (!response.ok) throw new Error(`Manifest HTTP ${response.status} (${manifestUrl})`);
  const manifest = parseManifestJson(await response.text(), manifestUrl);
  const base = absoluteManifest.slice(0, absoluteManifest.lastIndexOf("/") + 1);
  return loadStudy(manifest, manifestUrl, async (organ) => {
    if (/^[a-z]+:/i.test(organ.mesh_uri) || organ.mesh_uri.startsWith("//")) {
      throw new Error("mesh_uri must be relative to the manifest for static studies");
    }
    const url = new URL(organ.mesh_uri.replace(/^\.\//, ""), base).href;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.arrayBuffer();
  });
}

function normalizePath(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\.\//, "");
}

/** Load a study exported from pipeline/run_patient_pipeline.py by picking its manifest + mesh files. */
export async function loadPatientStudyFromFiles(files: File[] | FileList): Promise<LoadedPatientStudy> {
  const list = Array.from(files);
  if (list.length === 0) throw new Error("No files selected");
  const jsonFiles = list.filter((file) => /\.json$/i.test(file.name));
  if (jsonFiles.length === 0) throw new Error("Select manifest.json together with the referenced .glb files");
  let manifest: PatientStudyManifest | null = null;
  let manifestFile: File | null = null;
  let firstError: unknown = null;
  for (const file of jsonFiles) {
    try {
      manifest = parseManifestJson(await file.text(), file.name);
      manifestFile = file;
      break;
    } catch (error) {
      firstError ??= error;
    }
  }
  if (!manifest || !manifestFile) {
    throw firstError instanceof Error ? firstError : new Error("No valid patient study manifest among the selected files");
  }
  const byPath = new Map<string, File>();
  const byBase = new Map<string, File>();
  for (const file of list) {
    const rel = normalizePath(file.webkitRelativePath || file.name);
    byPath.set(rel, file);
    byPath.set(normalizePath(file.name), file);
    byBase.set(file.name, file);
  }
  return loadStudy(manifest, manifestFile.name, async (organ) => {
    const uri = normalizePath(organ.mesh_uri);
    const file = byPath.get(uri) ?? byBase.get(uri.slice(uri.lastIndexOf("/") + 1));
    if (!file) {
      throw new Error(`Missing "${organ.mesh_uri}". Select the manifest and every referenced GLB file together.`);
    }
    return file.arrayBuffer();
  });
}
