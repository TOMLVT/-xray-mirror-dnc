interface Term {
  id: string;
  name: string;
  pp: number[];
  ip: number[];
  el: number[];
  synthetic?: boolean;
}
interface Mesh {
  k: string;
  c: number;
  t: string;
  b?: number[];
}
export function useRightSides(elements: Mesh[], concepts: Term[]): number;
export function useSpecificNames(elements: Mesh[], concepts: Term[]): number;
export function useRightLayers(elements: Mesh[], concepts: Term[], known?: Record<string, unknown>): number;
