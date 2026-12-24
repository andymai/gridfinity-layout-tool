import { describe, it, expect } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { BinParams } from '@/shared/types/bin';
import { tabDepthPatch } from '@/shared/utils/labelTabDepth';
import { labelTabInteriorDims, planLabelTabLayout } from '@/shared/utils/labelTabPlan';

const binWith = (
  label: Partial<BinParams['label']>,
  height = DEFAULT_BIN_PARAMS.height
): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  height,
  label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, ...label },
});

const keepsTabs = (params: BinParams): boolean => {
  const dims = labelTabInteriorDims(params);
  if (dims === null) return false;
  return (
    planLabelTabLayout(
      params,
      dims.innerW,
      dims.innerD,
      dims.interiorHeight,
      params.wallThickness
    ) !== null
  );
};

describe('tabDepthPatch', () => {
  it('sets only the depth when no shelf height is written', () => {
    const params = binWith({ depth: 8, height: undefined });
    expect(tabDepthPatch(params, 30, 12)).toEqual({ depth: 12 });
  });

  it('sets only the depth when the written height stays above it', () => {
    const params = binWith({ depth: 8, height: 20 });
    expect(tabDepthPatch(params, 30, 12)).toEqual({ depth: 12 });
  });

  it('lifts a written height to 1 mm above the depth, and has it follow the wall', () => {
    const params = binWith({ depth: 8, height: 9 });
    expect(tabDepthPatch(params, 30, 12)).toEqual({
      depth: 12,
      height: 13,
      followsExtraWallHeight: true,
    });
  });

  it('stops the lift where the planner still keeps the tabs on a short bin', () => {
    const params = binWith({ depth: 8, height: 8 }, 3);
    const dims = labelTabInteriorDims(params);
    expect(dims).not.toBeNull();
    if (dims === null) return;
    const patch = tabDepthPatch(params, dims.interiorHeight, 15);
    expect(patch.height ?? Infinity).toBeLessThan(16);
    expect(keepsTabs({ ...params, label: { ...params.label, ...patch } })).toBe(true);
    const plainLift = { depth: 15, height: 16, followsExtraWallHeight: true };
    expect(keepsTabs({ ...params, label: { ...params.label, ...plainLift } })).toBe(false);
  });
});
