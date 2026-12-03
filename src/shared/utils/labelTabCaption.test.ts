import { describe, it, expect } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { BinParams, LabelTabConfig } from '@/features/bin-designer/types';
import { LIP_TAPER_WIDTH } from '@/shared/generation/generatorConstants';
import { planLabelTabLayout } from './labelTabPlan';
import { DEFAULT_PULL_TAB, pullTabWallInset } from './pullTabPlan';

function withLabel(label: Partial<LabelTabConfig>, over: Partial<BinParams> = {}): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    width: 2,
    depth: 3,
    height: 6,
    ...over,
    label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, depth: 12, width: 100, ...label },
  };
}

describe('caption room past what hides the anchor edge', () => {
  const dims = { innerW: 81.1, innerD: 123.1, interiorHeight: 36.3 };
  const insets = (p: BinParams) =>
    planLabelTabLayout(
      p,
      dims.innerW,
      dims.innerD,
      dims.interiorHeight,
      p.wallThickness
    )?.plannedRows.map((r) => r.textInset);
  const lipOverhang = LIP_TAPER_WIDTH - DEFAULT_BIN_PARAMS.wallThickness;
  const twoRows = (over: Partial<BinParams['compartments']> = {}) => ({
    compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols: 1, rows: 2, cells: [0, 1], ...over },
  });

  it('keeps a back-wall caption out from under the stacking lip', () => {
    expect(insets(withLabel({ edges: 'back' }))).toEqual([expect.closeTo(lipOverhang, 6)]);
  });

  it('gives the caption the whole shelf on a bin with no lip', () => {
    const noLip = withLabel({}, { base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: false } });
    expect(insets(noLip)).toEqual([0]);
  });

  it('counts a set-off shelf as already partly clear of the lip', () => {
    expect(insets(withLabel({ inset: 1 }))).toEqual([expect.closeTo(lipOverhang - 1, 6)]);
    expect(insets(withLabel({ inset: 3 }))).toEqual([0]);
  });

  it('counts a pull tab that thickens the wall as already clear of the lip', () => {
    const p = withLabel({}, { pullTab: { ...DEFAULT_PULL_TAB, enabled: true, walls: ['back'] } });
    const thickened = pullTabWallInset(p).back;
    expect(thickened).toBeGreaterThan(0);
    expect(insets(p)).toEqual([expect.closeTo(Math.max(0, lipOverhang - thickened), 6)]);
  });

  it('keeps an inner-row caption out from under half its divider', () => {
    const half = DEFAULT_BIN_PARAMS.compartments.thickness / 2;
    // Row 0's back tab hangs from the divider; row 1's from the back wall.
    expect(insets(withLabel({ edges: 'back' }, twoRows()))).toEqual([
      expect.closeTo(half, 6),
      expect.closeTo(lipOverhang, 6),
    ]);
  });

  it('gives the whole shelf where the divider stops below it', () => {
    const low = withLabel({ edges: 'back' }, twoRows({ dividerHeight: 10 }));
    expect(insets(low)?.[0]).toBe(0);
  });
});
