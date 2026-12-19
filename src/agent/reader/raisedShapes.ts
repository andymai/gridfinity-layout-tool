import { RAISED_READER_LIMITS, type RAISED_SHAPES } from '@/agent/contract/raisedShapes';
import type { RaisedShapeSummary, RaisedShapesData } from '@/agent/contract/raisedShapes';
import { DEFAULT_GROUP_OP, isRaisedShapeKind } from '@/shared/types/bin';
import type { BinParams, Cutout } from '@/shared/types/bin';
import { expandCutoutArray } from '@/shared/utils/cutoutArray';
import {
  floorPatternShutsRaisedShapes,
  raisedShapeMaxHeightMm,
  raisedShapesFloor,
} from '@/shared/utils/raisedShapes';

type RaisedShape = (typeof RAISED_SHAPES)[number];

const bounded = (value: number, lo: number, hi: number): number =>
  Number.isFinite(value) ? Math.min(hi, Math.max(lo, value)) : lo;
const mm = (value: number | undefined): number => bounded(value ?? 0, 0, 10_000);
const at = (value: number): number => bounded(value, -10_000, 10_000);
const turn = (value: number): number => {
  const degrees = Number.isFinite(value) ? value % 360 : 0;
  return degrees < 0 ? degrees + 360 : degrees;
};

function summaryOf(
  copy: Cutout & { readonly shape: RaisedShape },
  maxHeight: number,
  repeat: RaisedShapeSummary['repeat']
): RaisedShapeSummary {
  return {
    id: copy.id.slice(0, 64),
    shape: copy.shape,
    x: at(copy.x),
    y: at(copy.y),
    width: mm(copy.width),
    depth: mm(copy.depth),
    rotation: turn(copy.rotation),
    // The worker holds each height under the ceiling, as raisedBuildList does.
    height: Math.min(mm(copy.cutDepth), maxHeight),
    topRound: Math.max(mm(copy.scoopRadiusW), mm(copy.scoopRadiusD)),
    flare: mm(copy.chamferWidth),
    hidden: copy.hidden === true,
    group: typeof copy.groupId === 'string' ? copy.groupId.slice(0, 64) : null,
    groupOp: typeof copy.groupId === 'string' ? (copy.groupOp ?? DEFAULT_GROUP_OP) : null,
    repeat,
  };
}

const raisable = (c: Cutout): c is Cutout & { readonly shape: RaisedShape } =>
  isRaisedShapeKind(c.shape);

// A damaged repeat reads as the one stored shape, so the read still lists it.
function copiesOf(shape: Cutout): (Cutout & { readonly shape: RaisedShape })[] {
  try {
    return expandCutoutArray(shape).filter(raisable);
  } catch {
    return raisable(shape) ? [shape] : [];
  }
}

/**
 * The raised shapes of a bin for read_my_cutouts, with each copy of a repeat.
 * Undefined for a bin that neither stands them nor stores any.
 */
export function readRaisedShapes(
  params: BinParams,
  isCutout: (value: unknown) => value is Cutout
): RaisedShapesData | undefined {
  const stored = Array.isArray(params.raisedShapes) ? params.raisedShapes : [];
  const shapes = stored.filter(isCutout).filter(raisable);
  let stand: boolean;
  let maxHeight: number;
  try {
    stand = raisedShapesFloor(params) && !floorPatternShutsRaisedShapes(params);
    maxHeight = mm(raisedShapeMaxHeightMm(params));
  } catch {
    // Settings that the rules cannot read say nothing of raised shapes, and the pockets still read.
    return undefined;
  }
  if (!stand && shapes.length === 0) return undefined;
  const summaries = shapes.flatMap((shape) => {
    const copies = copiesOf(shape);
    return copies.map((copy, i) =>
      summaryOf(
        { ...copy, id: shape.id },
        maxHeight,
        copies.length > 1 ? { index: i + 1, of: copies.length } : null
      )
    );
  });
  return {
    stand,
    maxHeightMm: maxHeight,
    total: Math.min(summaries.length, 100_000),
    shapes: summaries.slice(0, RAISED_READER_LIMITS.SHAPES),
  };
}
