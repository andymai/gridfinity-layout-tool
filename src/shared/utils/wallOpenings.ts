/**
 * The openings that a design cuts in one outer wall: the joint of a front label,
 * a wall cutout and the handles. `u` runs along +X on the front and back walls
 * and along +Y on the others, from the middle of the cavity, and `z` counts from
 * the bottom of the box.
 */

import type { BinParams, WallTextSide } from '@/shared/types/bin';
import { plateThicknessMm } from '@/shared/types/bin';
import { planLowFrontLabel } from '@/shared/utils/lowFrontLabelPlan';
import type { WallRect } from '@/shared/utils/maximalClearRects';
import {
  computeCutoutCenter,
  resolveCutoutDrop,
  resolveCutoutSpan,
} from '@/shared/utils/wallCutoutPosition';
import {
  computeHandleHoleGeometry,
  computeWallHandleSegments,
} from '@/shared/utils/handleCutoutClip';
import { computeMultiHandleOffsets } from '@/shared/utils/handleLayout';
import { getSlotFreeWalls } from '@/shared/utils/slotFreeWalls';

export function wallOpeningRects(
  params: BinParams,
  side: WallTextSide,
  wallSpan: number,
  wallHeight: number,
  isSlotted: boolean
): WallRect[] {
  const rects: WallRect[] = [];

  const { joint } = planLowFrontLabel(params);
  if (joint?.slots[0].side === side) {
    rects.push({ minU: -wallSpan / 2, maxU: wallSpan / 2, minZ: joint.floorZ, maxZ: wallHeight });
  }

  const cutout = params.walls.enabled ? params.walls[side] : undefined;
  if (cutout?.enabled) {
    const cutWidth = resolveCutoutSpan(cutout, wallSpan);
    const cutHeight = resolveCutoutDrop(
      cutout,
      wallHeight - plateThicknessMm(params.wallThickness)
    );
    if (cutWidth >= 0.1 && cutHeight >= 0.1) {
      const centerU = computeCutoutCenter(
        wallSpan,
        cutWidth,
        params.wallThickness,
        cutout.alignment,
        cutout.offset
      );
      // Wall cutouts are U-notches opening at the wall top.
      rects.push({
        minU: centerU - cutWidth / 2,
        maxU: centerU + cutWidth / 2,
        minZ: wallHeight - cutHeight,
        maxZ: wallHeight,
      });
    }
  }

  const handleSide = params.handles[side];
  if (
    params.handles.enabled &&
    !(isSlotted && !getSlotFreeWalls(params)[side]) &&
    handleSide.enabled &&
    !(side === 'back' && params.label.enabled)
  ) {
    const sideWidth = handleSide.width ?? params.handles.width;
    const sideHeight = handleSide.height ?? params.handles.height;
    // interiorHeight ≈ wallHeight; the handle Z math anchors on the interior.
    const { centerZ, effectiveHeight } = computeHandleHoleGeometry(
      wallHeight,
      sideHeight,
      params.handles.verticalPosition
    );
    if (effectiveHeight >= 1) {
      const segments = computeWallHandleSegments(wallSpan, sideWidth, params.wallThickness, cutout);
      if (segments) {
        const handleWidthMm = wallSpan * (sideWidth / 100);
        const offsets = computeMultiHandleOffsets(params.handles.count, wallSpan, handleWidthMm);
        for (const handleOffset of offsets) {
          for (const seg of segments) {
            rects.push({
              minU: seg.offset + handleOffset - seg.width / 2,
              maxU: seg.offset + handleOffset + seg.width / 2,
              minZ: centerZ - effectiveHeight / 2,
              maxZ: centerZ + effectiveHeight / 2,
            });
          }
        }
      }
    }
  }

  return rects;
}
