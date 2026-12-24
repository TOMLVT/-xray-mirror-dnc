// The rules of the source site's segment table (ag-all-ja.js of https://lifesciencedb.jp/bp3d/), shared by the build
// tool and the page. Heights are millimetres above the soles' zero plane, volumes cubic centimetres.

/** A model belongs to a body segment when it lies in it completely. */
export const SEGMENTS = [
  { id: "H", min: 1431.1, max: null },
  { id: "U", min: 914.2, max: 1431.1 },
  { id: "L", min: null, max: 914.2 },
];

/** Lower limit included, upper one not. */
export const VOLUMES = [
  { min: null, max: 0.1 },
  { min: 0.1, max: 0.35 },
  { min: 0.35, max: 1 },
  { min: 1, max: 10 },
  { min: 10, max: null },
];

/** "H", "U" or "L"; "" for a model that reaches over more than one segment. */
export function segmentOf(zmin, zmax) {
  return SEGMENTS.find((s) => (s.min === null || zmin >= s.min) && (s.max === null || zmax < s.max))?.id ?? "";
}

export function volumeOf(cc) {
  return VOLUMES.findIndex((v) => (v.min === null || cc >= v.min) && (v.max === null || cc < v.max));
}
