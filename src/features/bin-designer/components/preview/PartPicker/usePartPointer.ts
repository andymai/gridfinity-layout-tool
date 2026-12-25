import { useCallback, useMemo } from 'react';
import type { RefObject } from 'react';
import type { Object3D, Ray } from 'three';
import { Plane, Vector3 } from 'three';
import { useGetDisplayed } from '@/features/bin-designer/store/displayedDesign';
import { trackBinTool } from '@/features/bin-designer/utils/binEvents';
import { isKeyClaimed } from '@/features/bin-designer/utils/keyClaims';
import type { BinParams } from '@/features/bin-designer/types';
import { compartmentAt } from '@/features/bin-designer/utils/compartmentDimensions';
import type { BinPart } from '@/features/bin-designer/utils/partRegions';
import { isNamedByGrid, isSameGrid, partAt } from '@/features/bin-designer/utils/partRegions';
import type { TaggedMesh } from '@/features/bin-designer/utils/partSurface';
import { tagOfTriangle } from '@/features/bin-designer/utils/partSurface';
import type { CutPlaneEquation } from '@/shared/components/preview/cutView/cutPlacement';
import { shownModel } from '@/shared/components/preview/cutView/shownModel';
import { raycastTriangles } from '@/shared/components/preview/measure/measure3d';
import type { ModelPick } from '@/shared/components/preview/measure/measureModel';
import { pickModel } from '@/shared/components/preview/measure/measureModel';
import type { Aim, Picks } from '@/shared/components/preview/parts/usePickPointer';
import { usePickPointer } from '@/shared/components/preview/parts/usePickPointer';
import type { SnowCover } from '@/shared/components/preview/Snow/snowCover';
import { useSnowCover } from '@/shared/components/preview/Snow/snowCoverContext';
import { FeatureTag } from '@/shared/types/generation';
import { dividedInterior } from '@/shared/utils/compartmentCavities';
import { resolveSlant } from '@/shared/utils/slantPlan';
import { isBinBody, pieceOf } from '../BinMesh/binBody';
import { openingsPlane } from '../CompartmentPicker/useCompartmentPicker';
import { partAtSeat, plateSeatOf } from '../LabelPlateMeshes/seatedPlate';
import { loosePartOf } from '../loosePart';
import type { PickableBin, PickableBody } from './usePickableBin';

const BACK_OFF_MM = 0.05;

/** The edge of a wall cutout is as thin as the wall, so a near miss counts too. */
const REACH_PX = 5;
const TAP_REACH_PX = 12;
/** Wide enough to be hit anywhere else. A pointer that is right on a thin part means that one. */
const WIDE: ReadonlySet<BinPart['kind'] | undefined> = new Set([
  undefined,
  ...(['wall', 'body', 'inside', 'compartment'] as const),
]);
/** An edge that lies further behind what the pointer is on does not show there. */
const REACH_DEPTH_MM = 5;
/** Each one walks every triangle of the bin. */
const MAX_NEAR_PICKS = 3;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const onCircle = (r: number, angle: number) => [r * Math.cos(angle), r * Math.sin(angle)] as const;
/** Spread evenly over a circle of 1, from the middle out, and then along its rim. */
const AROUND = [
  ...Array.from({ length: 40 }, (_, i) => onCircle(Math.sqrt((i + 1) / 40), i * GOLDEN_ANGLE)),
  ...Array.from({ length: 16 }, (_, i) => onCircle(1, (i * Math.PI) / 8)),
];

/** The faces of the wall cutouts, as triangles of the same vertices. */
function cutoutEdges({ indices, faceGroups }: TaggedMesh): readonly number[] {
  return (faceGroups ?? [])
    .filter(({ tag }) => tag === FeatureTag.WALL_CUTOUT)
    .flatMap(({ start, count }) => Array.from(indices.slice(start, start + count)));
}

/** Where along the ray the model begins and ends, once a cut has taken one side of a plane. */
function keptAlong({ origin, direction }: Ray, plane: Plane | null): readonly [number, number] {
  if (!plane) return [0, Infinity];
  const from = plane.distanceToPoint(origin);
  const reached = -from / plane.normal.dot(direction);
  const at = reached > 0 ? reached : Infinity;
  return from >= 0 ? [0, at] : [at, Infinity];
}

function tagUnder({ part, hit, view }: ModelPick, mesh: TaggedMesh): number | null {
  if (hit.onCut) return null;
  const { index, attributes } = part.geometry;
  if ((index ?? attributes.position).count === mesh.indices.length) {
    return tagOfTriangle(mesh, hit.triangle);
  }
  // Colors split faces into triangles that the tags do not count, so the same
  // place is looked up on the mesh as it was built.
  const { x, y, z } = hit.point;
  const from = {
    x: x - view.x * BACK_OFF_MM,
    y: y - view.y * BACK_OFF_MM,
    z: z - view.z * BACK_OFF_MM,
  };
  const built = raycastTriangles(from, view, mesh.vertices, mesh.indices);
  return built && tagOfTriangle(mesh, built.triangle);
}

type PartFinder = (model: Object3D, e: PointerEvent, aim: Aim) => BinPart | null;

function partFinder(
  bin: PickableBin,
  cut: CutPlaneEquation | null,
  snow: SnowCover | null,
  isCurrentGrid: () => boolean
): PartFinder {
  const bodyOf = (object: Object3D): PickableBody | undefined =>
    isBinBody(object) ? bin.bodies.find(({ piece }) => piece === pieceOf(object)) : undefined;
  const partOf = (picked: ModelPick | null): BinPart | null => {
    if (!picked) return null;
    const seat = plateSeatOf(picked.part);
    if (seat) return partAtSeat(seat, bin.parts) ?? null;
    const loose = loosePartOf(picked.part);
    if (loose) return bin.parts.find(({ kind }) => kind === loose) ?? null;
    const body = bodyOf(picked.part);
    if (!body) return null;
    const part = partAt(bin.parts, picked.hit, tagUnder(picked, body.mesh));
    // Until a new grid is built, the bin on screen has the compartments of the old one.
    return part && isNamedByGrid(part.key) && !isCurrentGrid() ? null : part;
  };

  const edges = new Map(bin.bodies.map((body) => [body, cutoutEdges(body.mesh)]));
  const hasEdges = [...edges.values()].some(({ length }) => length > 0);
  const cutoutNear = (
    [model, aim]: readonly [Object3D, Aim],
    [x, y]: readonly [number, number],
    reach: number,
    within: number
  ): BinPart | null => {
    const { x: nx, y: ny, z: nz } = cut?.normal ?? { x: 0, y: 0, z: 0 };
    const bodies = shownModel(model).solids.flatMap((solid) => {
      const body = bodyOf(solid);
      const own = body && edges.get(body);
      if (!body || !own?.length) return [];
      const { geometry, matrixWorld } = solid;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      const toBody = matrixWorld.clone().invert();
      const plane = cut && new Plane(new Vector3(nx, ny, nz), cut.constant).applyMatrix4(toBody);
      return [{ own, vertices: body.mesh.vertices, box: geometry.boundingBox, toBody, plane }];
    });
    const meetsEdge = (at: readonly [number, number]): boolean =>
      bodies.some(({ own, vertices, box, toBody, plane }) => {
        const ray = aim(...at)
          .clone()
          .applyMatrix4(toBody);
        if (box && !ray.intersectsBox(box)) return false;
        const [from, to] = keptAlong(ray, plane);
        const edge = raycastTriangles(ray.origin, ray.direction, vertices, own, from);
        return edge !== null && edge.distance <= Math.min(to, within);
      });
    let picks = 0;
    for (const [dx, dy] of AROUND) {
      const at = [x + dx * reach, y + dy * reach] as const;
      if (!meetsEdge(at)) continue;
      const part = partOf(pickModel(model, aim(...at), cut));
      if (part?.kind === 'wallCutout') return part;
      picks += 1;
      if (picks === MAX_NEAR_PICKS) return null;
    }
    return null;
  };

  return (model, { clientX: x, clientY: y, pointerType }, aim) => {
    const picked = pickModel(model, aim(x, y), cut);
    const seen = picked?.hit.distance ?? Infinity;
    const reached = snow?.through(aim(x, y));
    const onSnow = reached && reached.distance < seen ? reached : null;
    // Snow hides the foot of a wall, so a pointer on it means what the snow lies on.
    const part = partOf(onSnow ? pickModel(model, onSnow.ray, cut) : picked);
    if (!hasEdges || !WIDE.has(part?.kind)) return part;
    const reach = pointerType === 'touch' ? TAP_REACH_PX : REACH_PX;
    return (
      cutoutNear([model, aim], [x, y], reach, onSnow?.distance ?? seen + REACH_DEPTH_MM) ?? part
    );
  };
}

interface PartPointerInput {
  readonly bin: PickableBin | null;
  readonly modelRef: RefObject<Object3D | null>;
  readonly cut: CutPlaneEquation | null;
  readonly viewCube: boolean;
  readonly onPoint: (x: number, y: number) => void;
  /** A click on a bin whose parts can't be selected, in px of the window. */
  readonly onUnpickable: (x: number, y: number) => void;
}

/** A click there keeps the sizes of the compartment on screen. From below there are none. */
function isOnOpening({ origin, direction }: Ray, params: BinParams): boolean {
  const plane = openingsPlane(params);
  if (!plane || direction.z >= 0) return false;
  const along = (plane.z - origin.z) / direction.z;
  const x = origin.x + along * direction.x - plane.x;
  const y = origin.y + along * direction.y - plane.y;
  return along > 0 && compartmentAt(params.compartments, dividedInterior(params), x, y) !== null;
}

/** Reads the pointer over the bin into the part it hovers and the one it selects. */
export function usePartPointer({
  bin,
  modelRef,
  cut,
  viewCube,
  onPoint,
  onUnpickable,
}: PartPointerInput): void {
  const getDisplayed = useGetDisplayed();
  const snow = useSnowCover();
  const find = useMemo(
    () =>
      bin &&
      partFinder(bin, cut, snow, () =>
        isSameGrid(bin.params.compartments, getDisplayed().params.compartments)
      ),
    [bin, cut, snow, getDisplayed]
  );
  const keyAt = useCallback(
    (e: PointerEvent, aim: Aim): string | null => {
      const model = modelRef.current;
      return (model && find?.(model, e, aim)?.key) ?? null;
    },
    [find, modelRef]
  );
  const picks = useMemo<Picks>(
    () => ({
      hover: (key) => {
        const { ui, setHoveredPartKey } = getDisplayed();
        if (ui.hoveredPartKey !== key) setHoveredPartKey(key);
      },
      selected: () => getDisplayed().ui.selectedPartKey,
      select: (key) => {
        if (key !== null) trackBinTool('select_part');
        getDisplayed().setSelectedPartKey(key);
      },
      missed: ({ clientX: x, clientY: y }, aim) => {
        const model = modelRef.current;
        if (!bin || !model || !resolveSlant(bin.params)) return;
        const ray = aim(x, y);
        if (!pickModel(model, ray, cut) || isOnOpening(ray, bin.params)) return;
        trackBinTool('pick_hint');
        onUnpickable(x, y);
      },
    }),
    [getDisplayed, bin, modelRef, cut, onUnpickable]
  );
  usePickPointer({ keyAt, picks, viewCube, onPoint, ownsKey: isKeyClaimed });
}
