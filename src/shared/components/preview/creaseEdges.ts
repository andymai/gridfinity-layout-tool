import type { BufferGeometry } from 'three';

const edgesOf = new WeakMap<BufferGeometry, BufferGeometry>();

/** Remembers which edge lines belong to a solid, whether or not they are drawn. */
export function linkCreaseEdges(solid: BufferGeometry, edges: BufferGeometry): void {
  edgesOf.set(solid, edges);
}

/** A solid's creases as pairs of points, in its own frame. */
export function creaseEdgesOf(solid: BufferGeometry): ArrayLike<number> | null {
  return edgesOf.get(solid)?.getAttribute('position').array ?? null;
}
