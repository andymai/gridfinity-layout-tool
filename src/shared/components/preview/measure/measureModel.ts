/**
 * Picks points for measuring from the parts on screen: a lid that is lifted, a
 * piece that is pulled apart and a foot are measured where they are drawn. A part
 * is only moved and turned, so a length is the same in its own frame.
 */

import type { BufferGeometry, Mesh, Object3D, Ray } from 'three';
import { Matrix4, Plane, Vector3 } from 'three';
import { creaseEdgesOf } from '@/shared/components/preview/creaseEdges';
import type { CutPlaneEquation } from '@/shared/components/preview/cutView/cutPlacement';
import { shownModel } from '@/shared/components/preview/cutView/shownModel';
import { isFadingOut } from '@/shared/components/preview/cutView/viewAids';
import type { CutModelHit, MeasurePoint, Vec3 } from './measure3d';
import {
  cutEdges,
  measureBetween,
  probeThickness,
  raycastCutModel,
  raycastTriangles,
  snapToCreaseEdges,
  thicknessOnCut,
} from './measure3d';

export interface MeasureSpan {
  readonly from: MeasurePoint;
  readonly to: MeasurePoint;
}

/** A place on a part, in the part's own frame. */
export interface ModelPick {
  readonly part: Mesh;
  readonly hit: CutModelHit;
  readonly view: Vec3;
  readonly cut: Plane | null;
}

const trianglesOf = (
  geometry: BufferGeometry
): { readonly vertices: ArrayLike<number>; readonly indices: ArrayLike<number> | null } => ({
  vertices: geometry.getAttribute('position').array,
  indices: geometry.index?.array ?? null,
});

/** The first part that the ray meets on a model that `cut` has cut open. */
export function pickModel(
  model: Object3D,
  ray: Ray,
  cut: CutPlaneEquation | null
): ModelPick | null {
  const plane =
    cut && new Plane(new Vector3(cut.normal.x, cut.normal.y, cut.normal.z), cut.constant);
  let nearest: ModelPick | null = null;
  for (const part of shownModel(model).solids) {
    if (isFadingOut(part)) continue;
    part.updateWorldMatrix(true, false);
    const toPart = new Matrix4().copy(part.matrixWorld).invert();
    const partRay = ray.clone().applyMatrix4(toPart);
    const { origin, direction } = partRay;
    const { geometry } = part;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (geometry.boundingBox && !partRay.intersectsBox(geometry.boundingBox)) continue;

    const { vertices, indices } = trianglesOf(geometry);
    const partCut = plane?.clone().applyMatrix4(toPart) ?? null;
    const surface = partCut
      ? raycastCutModel(origin, direction, vertices, indices, partCut)
      : raycastTriangles(origin, direction, vertices, indices);
    if (!surface || (nearest && surface.distance >= nearest.hit.distance)) continue;
    const onCut = 'onCut' in surface && surface.onCut === true;
    nearest = { part, hit: { ...surface, onCut }, view: direction, cut: partCut };
  }
  return nearest;
}

const outlines = new WeakMap<
  BufferGeometry,
  { readonly cut: Plane; readonly edges: Float32Array }
>();

/** Slicing walks every triangle, so a part's last outline is kept. */
function outlineOf(geometry: BufferGeometry, cut: Plane): Float32Array {
  const known = outlines.get(geometry);
  if (known?.cut.equals(cut)) return known.edges;
  const { vertices, indices } = trianglesOf(geometry);
  const edges = cutEdges(vertices, indices, cut);
  outlines.set(geometry, { cut, edges });
  return edges;
}

function toScene<T extends Vec3>(part: Mesh, point: T): T {
  const { x, y, z } = new Vector3(point.x, point.y, point.z).applyMatrix4(part.matrixWorld);
  return { ...point, x, y, z };
}

/** Where the pick is in the scene. */
export function pickedSurface({ part, hit }: ModelPick): Vec3 {
  return toScene(part, hit.point);
}

const SNAP_RANK: Readonly<Record<MeasurePoint['kind'], number>> = {
  vertex: 0,
  edge: 1,
  surface: 2,
};

/** The nearest corner or edge that shows within reach, or else the surface itself. */
export function snapPick({ part, hit, cut }: ModelPick, reachMm: number): MeasurePoint {
  const { geometry } = part;
  const found: MeasurePoint[] = [];
  if (!hit.onCut) {
    found.push(snapToCreaseEdges(hit.point, creaseEdgesOf(geometry), reachMm, cut));
  }
  if (cut) found.push(snapToCreaseEdges(hit.point, outlineOf(geometry, cut), reachMm));
  const reach = (p: MeasurePoint): number => measureBetween(hit.point, p).distance;
  const [best] = found.sort((a, b) => SNAP_RANK[a.kind] - SNAP_RANK[b.kind] || reach(a) - reach(b));
  return toScene(part, best);
}

/** Straight through the material at the pick. Null when there is none behind it. */
export function pickThickness({ part, hit, view, cut }: ModelPick): MeasureSpan | null {
  const { vertices, indices } = trianglesOf(part.geometry);
  const span =
    hit.onCut && cut
      ? thicknessOnCut(hit.point, outlineOf(part.geometry, cut), cut)
      : probeThickness(hit.point, hit.normal, view, vertices, indices);
  return span && { from: toScene(part, span.from), to: toScene(part, span.to) };
}
