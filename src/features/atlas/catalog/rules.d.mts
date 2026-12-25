export type SegmentId = "H" | "U" | "L";
export const SEGMENTS: readonly { id: SegmentId; min: number | null; max: number | null }[];
export const VOLUMES: readonly { min: number | null; max: number | null }[];
export function segmentOf(zmin: number, zmax: number): SegmentId | "";
export function volumeOf(cc: number): number;
