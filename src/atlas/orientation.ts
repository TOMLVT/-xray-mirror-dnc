// Which side of the patient is where in the picture. Letters follow DICOM PS3.3 C.7.6.1.1.1
// (A, P, R, L, H, F); only the main direction is named, also in an oblique view.
// Both atlases share one frame: +x is the patient's left, +y the head, +z the front.

export type Side = "A" | "P" | "R" | "L" | "H" | "F";

export interface Edges {
  left: Side;
  right: Side;
  top: Side;
  bottom: Side;
}

const AXES: readonly (readonly [Side, Side])[] = [
  ["L", "R"],
  ["H", "F"],
  ["A", "P"],
];

function mainSide(v: readonly number[]): Side {
  const size = v.map(Math.abs);
  const axis = size.indexOf(Math.max(...size));
  return AXES[axis][v[axis] >= 0 ? 0 : 1];
}

const opposite = (v: readonly number[]): number[] => v.map((c) => -c);

/** The side of the patient found at each edge of the picture. */
export function edgeSides(yaw: number, pitch: number): Edges {
  const right = [Math.cos(yaw), 0, -Math.sin(yaw)];
  const up = [-Math.sin(pitch) * Math.sin(yaw), Math.cos(pitch), -Math.sin(pitch) * Math.cos(yaw)];
  return { left: mainSide(opposite(right)), right: mainSide(right), top: mainSide(up), bottom: mainSide(opposite(up)) };
}
