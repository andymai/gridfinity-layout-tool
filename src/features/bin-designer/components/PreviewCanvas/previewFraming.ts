import type { Object3D } from 'three';
import { Box3, Euler, Matrix4, Vector3 } from 'three';
import type { BinParams } from '@/features/bin-designer/types';
import {
  LID_FIT_CLEARANCE,
  lidWallBottomZ,
  resolveLidCavityExtraMm,
} from '@/features/bin-designer/types/lid';
import { lidHingePose } from '@/features/bin-designer/components/preview/LidMesh/lidAnchorZ';
import { planHingeLid } from '@/shared/utils/hingeLidPlan';
import { lidOuterFootprint } from '@/shared/utils/lidOuterFootprint';
import { boxAround, shownModel } from '@/shared/components/preview/cutView/shownModel';
import type { ItemEnvelope, ItemStructure } from '@/shared/types/item';

type Point = readonly [number, number, number];

export interface FramingBox {
  readonly min: Point;
  readonly max: Point;
}

const HINGE_SAMPLE_STEP_DEG = 15;

export function binFramingBox(
  width: number,
  depth: number,
  height: number,
  gridUnitMm: number,
  heightUnitMm: number,
  gridUnitMmY: number = gridUnitMm
): FramingBox {
  const halfW = (width * gridUnitMm) / 2;
  const halfD = (depth * gridUnitMmY) / 2;
  return { min: [-halfW, -halfD, 0], max: [halfW, halfD, height * heightUnitMm] };
}

/**
 * All that is on screen, and `body` too: a bin shows at its old size until the new one is
 * built. Null for another kind of item, whose height the bin's params do not have.
 */
export function shownFramingBox(model: Object3D, body: FramingBox | null): Box3 {
  const shown = boxAround(shownModel(model).solids);
  return body ? shown.union(new Box3(new Vector3(...body.min), new Vector3(...body.max))) : shown;
}

type ShownSize = Pick<
  BinParams,
  'width' | 'depth' | 'height' | 'gridUnitMm' | 'gridUnitMmY' | 'heightUnitMm'
>;

/** An imported model has a size of its own, and leaves the params of the bin before it in place. */
export function shownSize(
  params: BinParams,
  envelope: ItemEnvelope | null,
  structure: ItemStructure | null
): ShownSize {
  if (!envelope || structure?.kind !== 'importedMesh') return params;
  const { width, depth, gridUnitMm, heightUnitMm } = envelope;
  const height = structure.heightUnits;
  return { width, depth, height, gridUnitMm, gridUnitMmY: gridUnitMm, heightUnitMm };
}

function lidLocalCorners(params: BinParams): Point[] {
  const { widthMm, depthMm, offsetX: cx, offsetY: cy } = lidOuterFootprint(params);
  const halfW = widthMm / 2;
  const halfD = depthMm / 2;
  const bottom = lidWallBottomZ(
    params.heightUnitMm,
    LID_FIT_CLEARANCE,
    resolveLidCavityExtraMm(params)
  );
  const corners: Point[] = [];
  for (const x of [cx - halfW, cx + halfW])
    for (const y of [cy - halfD, cy + halfD]) for (const z of [bottom, 0]) corners.push([x, y, z]);
  return corners;
}

function hingeSampleAngles(stopAngleDeg: number): number[] {
  const angles: number[] = [];
  for (let a = 0; a < stopAngleDeg; a += HINGE_SAMPLE_STEP_DEG) angles.push(a);
  angles.push(stopAngleDeg);
  return angles;
}

function transform(m: Matrix4, [x, y, z]: Point): Point {
  const e = m.elements;
  return [
    e[0] * x + e[4] * y + e[8] * z + e[12],
    e[1] * x + e[5] * y + e[9] * z + e[13],
    e[2] * x + e[6] * y + e[10] * z + e[14],
  ];
}

export function previewFramingBox(
  params: BinParams,
  width: number = params.width,
  depth: number = params.depth
): FramingBox {
  const box = binFramingBox(
    width,
    depth,
    params.height,
    params.gridUnitMm,
    params.heightUnitMm,
    params.gridUnitMmY ?? params.gridUnitMm
  );
  const { geometry } = planHingeLid(params);
  if (!geometry) return box;

  const min = [...box.min];
  const max = [...box.max];
  const corners = lidLocalCorners(params);
  for (const angle of hingeSampleAngles(geometry.stopAngleDeg)) {
    const pose = lidHingePose(params, angle);
    if (!pose) continue;
    const matrix = new Matrix4()
      .makeTranslation(...pose.pivot)
      .multiply(new Matrix4().makeRotationFromEuler(new Euler(...pose.rotation)))
      .multiply(new Matrix4().makeTranslation(...pose.inner));
    for (const corner of corners) {
      const p = transform(matrix, corner);
      for (let i = 0; i < 3; i++) {
        min[i] = Math.min(min[i], p[i]);
        max[i] = Math.max(max[i], p[i]);
      }
    }
  }
  return { min: [min[0], min[1], min[2]], max: [max[0], max[1], max[2]] };
}

/** An imported model is framed by its own size, and without the lid of the bin before it. */
export function itemFramingBox(
  params: BinParams,
  envelope: ItemEnvelope | null,
  structure: ItemStructure | null
): FramingBox {
  if (structure?.kind !== 'importedMesh') {
    return previewFramingBox(params, envelope?.width, envelope?.depth);
  }
  const size = shownSize(params, envelope, structure);
  const { width, depth, height, gridUnitMm, heightUnitMm, gridUnitMmY } = size;
  return binFramingBox(width, depth, height, gridUnitMm, heightUnitMm, gridUnitMmY);
}
