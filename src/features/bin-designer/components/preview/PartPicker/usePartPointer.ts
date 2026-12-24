import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import { useThree } from '@react-three/fiber';
import type { Object3D, Ray } from 'three';
import { Plane, Vector2, Vector3 } from 'three';
import type { OrbitControls as OrbitControlsType } from 'three-stdlib';
import { useGetDisplayed } from '@/features/bin-designer/store/displayedDesign';
import { isKeyClaimed } from '@/features/bin-designer/utils/keyClaims';
import type { BinPart } from '@/features/bin-designer/utils/partRegions';
import { isNamedByGrid, isSameGrid, partAt } from '@/features/bin-designer/utils/partRegions';
import type { TaggedMesh } from '@/features/bin-designer/utils/partSurface';
import { tagOfTriangle } from '@/features/bin-designer/utils/partSurface';
import type { CutPlaneEquation } from '@/shared/components/preview/cutView/cutPlacement';
import { shownModel } from '@/shared/components/preview/cutView/shownModel';
import { raycastTriangles } from '@/shared/components/preview/measure/measure3d';
import type { ModelPick } from '@/shared/components/preview/measure/measureModel';
import { pickModel } from '@/shared/components/preview/measure/measureModel';
import { isDrag } from '@/shared/components/preview/pointerTravel';
import { isOnViewCube } from '@/shared/components/preview/ViewCube';
import { FeatureTag } from '@/shared/types/generation';
import { isTextEntryTarget } from '@/shared/utils/formControlTarget';
import { isBinBody } from '../BinMesh/binBody';
import { socketUnder } from '../LabelPlateMeshes/seatedPlate';
import type { PickableBin } from './usePickableBin';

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

interface PartPointerInput {
  readonly bin: PickableBin | null;
  readonly modelRef: RefObject<Object3D | null>;
  readonly cut: CutPlaneEquation | null;
  readonly viewCube: boolean;
  readonly onPoint: (x: number, y: number) => void;
}

/**
 * Reads the pointer over the bin into the part it hovers and the one it selects.
 * Like the measuring tool, it casts its own ray: the mesh takes part in the
 * scene's events only while a color tool needs its clicks.
 */
export function usePartPointer({ bin, modelRef, cut, viewCube, onPoint }: PartPointerInput): void {
  const { camera, gl, raycaster, controls } = useThree();
  const getDisplayed = useGetDisplayed();
  const press = useRef({ id: -1, x: 0, y: 0, moved: false });
  const frame = useRef(0);

  useEffect(() => {
    const el = gl.domElement;
    const down = press.current;

    const onCube = (x: number, y: number): boolean =>
      viewCube && isOnViewCube({ x, y }, el.getBoundingClientRect());

    const aim = (x: number, y: number): Ray => {
      const rect = el.getBoundingClientRect();
      const ndc = new Vector2(
        ((x - rect.left) / rect.width) * 2 - 1,
        -((y - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(ndc, camera);
      return raycaster.ray;
    };

    const partOf = (picked: ModelPick | null): BinPart | null => {
      if (!picked || !bin) return null;
      const socket = socketUnder(picked.part);
      if (socket !== null) return bin.parts.find(({ key }) => key === socket) ?? null;
      if (!isBinBody(picked.part)) return null;
      const part = partAt(bin.parts, picked.hit, tagUnder(picked, bin.mesh));
      // Until a new grid is built, the bin on screen has the compartments of the old one.
      const isCurrent = isSameGrid(bin.compartments, getDisplayed().params.compartments);
      return part && isNamedByGrid(part.key) && !isCurrent ? null : part;
    };

    const edges = bin ? cutoutEdges(bin.mesh) : [];
    const cutoutNear = (model: Object3D, x: number, y: number, reach: number, seen: number) => {
      const body = shownModel(model).solids.find(isBinBody);
      if (!bin || !body) return null;
      const toBin = body.matrixWorld.clone().invert();
      const { geometry } = body;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      const { x: nx, y: ny, z: nz } = cut?.normal ?? { x: 0, y: 0, z: 0 };
      const plane = cut && new Plane(new Vector3(nx, ny, nz), cut.constant).applyMatrix4(toBin);
      let picks = 0;
      for (const [dx, dy] of AROUND) {
        const at = [x + dx * reach, y + dy * reach] as const;
        const ray = aim(...at)
          .clone()
          .applyMatrix4(toBin);
        if (geometry.boundingBox && !ray.intersectsBox(geometry.boundingBox)) continue;
        const [from, to] = keptAlong(ray, plane);
        const { origin, direction } = ray;
        const edge = raycastTriangles(origin, direction, bin.mesh.vertices, edges, from);
        if (!edge || edge.distance > Math.min(to, seen + REACH_DEPTH_MM)) continue;
        const part = partOf(pickModel(model, aim(...at), cut));
        if (part?.kind === 'wallCutout') return part;
        picks += 1;
        if (picks === MAX_NEAR_PICKS) return null;
      }
      return null;
    };

    const partUnder = ({ clientX: x, clientY: y, pointerType }: PointerEvent): BinPart | null => {
      const model = modelRef.current;
      if (!model || !bin || onCube(x, y)) return null;
      const picked = pickModel(model, aim(x, y), cut);
      const part = partOf(picked);
      if (edges.length === 0 || !WIDE.has(part?.kind)) return part;
      const reach = pointerType === 'touch' ? TAP_REACH_PX : REACH_PX;
      return cutoutNear(model, x, y, reach, picked?.hit.distance ?? Infinity) ?? part;
    };

    const hover = (part: BinPart | null): void => {
      const { ui, setHoveredPartKey } = getDisplayed();
      const key = part?.key ?? null;
      if (ui.hoveredPartKey !== key) setHoveredPartKey(key);
      el.style.cursor = part ? 'pointer' : '';
    };

    const stop = (): void => {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    };

    const onPointerDown = (e: PointerEvent): void => {
      // A second finger makes it a pinch, however little either of them moves.
      if (!e.isPrimary) {
        down.moved = true;
        return;
      }
      // Shift and drag measures, and the other buttons move the view.
      if (e.button !== 0 || e.shiftKey || onCube(e.clientX, e.clientY)) return;
      Object.assign(down, { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false });
    };

    const onPointerMove = (e: PointerEvent): void => {
      const touch = e.pointerType === 'touch';
      if (
        down.id === e.pointerId &&
        isDrag(Math.hypot(e.clientX - down.x, e.clientY - down.y), touch)
      ) {
        down.moved = true;
      }
      if (touch) return;
      if (e.buttons !== 0) {
        if (down.moved) hover(null);
        return;
      }
      onPoint(e.clientX, e.clientY);
      // The ray walks every triangle, so one a frame at most.
      if (frame.current !== 0) return;
      frame.current = requestAnimationFrame(() => {
        frame.current = 0;
        hover(partUnder(e));
      });
    };

    const onPointerUp = (e: PointerEvent): void => {
      if (down.id !== e.pointerId) return;
      down.id = -1;
      if (down.moved) return;
      const key = partUnder(e)?.key ?? null;
      const { ui, setSelectedPartKey } = getDisplayed();
      setSelectedPartKey(key === ui.selectedPartKey ? null : key);
    };

    const onPointerLeave = (): void => {
      stop();
      hover(null);
    };

    // The bin turned, or below another one landed, under a pointer that did not move.
    const onTurn = (): void => hover(null);
    const turning = controls as OrbitControlsType | null;

    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (isTextEntryTarget(e.target) || isKeyClaimed(e)) return;
      const { ui, setSelectedPartKey } = getDisplayed();
      if (ui.selectedPartKey !== null) setSelectedPartKey(null);
    };

    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerleave', onPointerLeave);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('keydown', onKeyDown);
    turning?.addEventListener('change', onTurn);
    return () => {
      turning?.removeEventListener('change', onTurn);
      stop();
      hover(null);
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [bin, camera, controls, cut, getDisplayed, gl, modelRef, onPoint, raycaster, viewCube]);
}
