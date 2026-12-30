import type { BinParams } from '@/shared/types/bin';
import { plateThicknessMm } from '@/shared/types/bin';
import { dividersFit } from '@/shared/utils/compartmentGrid';
import { buildOverrideLookup, overrideKey } from '@/shared/utils/dividerOverrides';
import { dividerRuns, joinedRuns } from '@/shared/utils/dividerRuns';
import {
  computeCutoutCenter,
  resolveCutoutDrop,
  resolveCutoutSpan,
} from '@/shared/utils/wallCutoutPosition';
import type { DividerInfo, OuterWallCutoutInfo } from './dividerBlendTypes';

/**
 * Resolve outer-wall cutout geometry for all enabled sides.
 * Pure function — no brepjs dependency.
 */
export function resolveOuterCutouts(
  params: BinParams,
  innerW: number,
  innerD: number,
  wallHeight: number
): OuterWallCutoutInfo[] {
  if (!params.walls.enabled) return [];

  const interiorHeight = wallHeight - plateThicknessMm(params.wallThickness);
  const result: OuterWallCutoutInfo[] = [];

  const sides: Array<{
    key: 'front' | 'back' | 'left' | 'right';
    wallSpan: number;
    wallFaceCoord: number;
    inwardSign: number;
    spanAxis: 'x' | 'y';
  }> = [
    { key: 'front', wallSpan: innerW, wallFaceCoord: -innerD / 2, inwardSign: 1, spanAxis: 'x' },
    { key: 'back', wallSpan: innerW, wallFaceCoord: innerD / 2, inwardSign: -1, spanAxis: 'x' },
    { key: 'left', wallSpan: innerD, wallFaceCoord: -innerW / 2, inwardSign: 1, spanAxis: 'y' },
    { key: 'right', wallSpan: innerD, wallFaceCoord: innerW / 2, inwardSign: -1, spanAxis: 'y' },
  ];

  for (const side of sides) {
    const cfg = params.walls[side.key];
    if (!cfg.enabled) continue;

    const cutWidth = resolveCutoutSpan(cfg, side.wallSpan);
    const userCutHeight = resolveCutoutDrop(cfg, interiorHeight);
    if (cutWidth < 0.1 || userCutHeight < 0.1) continue;

    const centerOffset = computeCutoutCenter(
      side.wallSpan,
      cutWidth,
      params.wallThickness,
      cfg.alignment,
      cfg.offset
    );

    result.push({
      side: side.key,
      wallSpan: side.wallSpan,
      cutWidth,
      userCutHeight,
      cutBottom: wallHeight - userCutHeight,
      centerOffset,
      cutLeft: centerOffset - cutWidth / 2,
      cutRight: centerOffset + cutWidth / 2,
      wallFaceCoord: side.wallFaceCoord,
      inwardSign: side.inwardSign,
      spanAxis: side.spanAxis,
    });
  }

  return result;
}

/**
 * Collect divider wall segments from the compartment grid.
 * Pure function — mirrors compartmentBuilder logic.
 */
export function collectDividers(params: BinParams, innerW: number, innerD: number): DividerInfo[] {
  const { cols, rows, thickness, cells } = params.compartments;
  if (cols <= 1 && rows <= 1) return [];
  if (new Set(cells).size <= 1) return [];

  // Mirror buildCompartmentWalls small-cell guard:
  // skip axes where cells are too narrow for viable divider geometry.
  const effectiveCellW = (innerW - (cols - 1) * thickness) / cols;
  const effectiveCellD = (innerD - (rows - 1) * thickness) / rows;
  const canBuildVertical = effectiveCellW >= thickness * 2;
  const canBuildHorizontal = effectiveCellD >= thickness * 2;

  const overrides = buildOverrideLookup(params.compartments.dividerOverrides);

  const runs = dividerRuns(params.compartments, innerW, innerD).filter(
    ({ axis, boundary, start }) => {
      const [before, after] =
        axis === 'y'
          ? [start * cols + boundary - 1, start * cols + boundary]
          : [(boundary - 1) * cols + start, boundary * cols + start];
      const isBuilt = axis === 'y' ? canBuildVertical : canBuildHorizontal;
      return isBuilt && !overrides.has(overrideKey(cells[before], cells[after]));
    }
  );
  return joinedRuns(runs).map(({ axis, line, from, to }) => ({
    axis: axis === 'y' ? 'vertical' : 'horizontal',
    posAlongPerp: line,
    spanStart: from,
    spanEnd: to,
    thickness,
  }));
}

export function collectShiftedDividers(
  { compartments }: BinParams,
  innerW: number,
  innerD: number
): DividerInfo[] {
  if (!dividersFit(compartments, innerW, innerD)) return [];
  return dividerRuns(compartments, innerW, innerD)
    .filter(
      ({ offsetStart, offsetEnd, rakeDeg }) =>
        offsetStart !== 0 && offsetStart === offsetEnd && rakeDeg === 0
    )
    .map(({ axis, line, offsetStart, from, to }) => ({
      axis: axis === 'y' ? 'vertical' : 'horizontal',
      posAlongPerp: line + offsetStart,
      spanStart: from,
      spanEnd: to,
      thickness: compartments.thickness,
    }));
}
