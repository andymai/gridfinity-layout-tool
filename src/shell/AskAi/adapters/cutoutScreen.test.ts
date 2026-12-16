import { beforeEach, describe, expect, it } from 'vitest';
import { useDesignerStore } from '@/features/bin-designer';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { createDefaultCutout } from '@/features/bin-designer/components/panel/CutoutsSection/cutoutHelpers';
import type { BinParams, Cutout } from '@/features/bin-designer/types';
import { cutoutInterior } from '@/features/bin-designer/utils/binDimensions';
import { resetAllStores } from '@/test/testUtils';
import { cutoutOnScreen, cutoutScreenOf } from './cutoutScreen';

const pocket = (id: string, x: number, y: number, extra: Partial<Cutout> = {}): Cutout => ({
  ...createDefaultCutout(id, 'rectangle', x, y, 20, 20),
  ...extra,
});

const design = (cutouts: Cutout[]): BinParams => {
  useDesignerStore.getState().setParams({
    ...DEFAULT_BIN_PARAMS,
    cellMask: undefined,
    width: 3,
    depth: 2,
    height: 6,
    style: 'solid',
    base: { ...DEFAULT_BIN_PARAMS.base, style: 'flat', solid: true, stackingLip: false },
    cutouts,
  } as never);
  return useDesignerStore.getState().params;
};

beforeEach(() => {
  resetAllStores();
});

describe('cutoutScreenOf', () => {
  it('reads only the board of the bin, not the lid nor the settings', () => {
    const params = design([pocket('a', 10, 10)]);
    expect(cutoutScreenOf(params, 'app/designer/cutouts')).toEqual({
      findings: [],
      hiddenOffBoard: 0,
    });
    expect(cutoutScreenOf(params, 'app/designer/cutouts/lid')).toBeUndefined();
    expect(cutoutScreenOf(params, 'app/designer/top')).toBeUndefined();
  });

  it("counts the hidden pockets that the board's warning counts and the print does not cut", () => {
    const { innerW } = cutoutInterior(design([]));
    const params = design([
      pocket('shown', innerW - 5, 10, { label: 'Pliers' }),
      pocket('hidden', innerW - 5, 40, { label: 'Spare', hidden: true }),
      pocket('inside', 10, 10),
    ]);
    const screen = cutoutScreenOf(params, 'app/designer/cutouts');
    expect(screen?.hiddenOffBoard).toBe(1);
    expect(screen?.findings.find((f) => f.code === 'pocketOffFloor')).toMatchObject({
      count: 1,
      names: ['Pliers'],
    });
  });

  it('gives no screen when a check throws, so the question still goes', () => {
    const broken = { cutouts: [] } as unknown as BinParams;
    expect(cutoutScreenOf(broken, 'app/designer/cutouts')).toBeUndefined();
  });
});

describe('cutoutOnScreen', () => {
  it('hints warnings when the board shows any, and nothing otherwise', () => {
    expect(cutoutOnScreen(undefined)).toBeUndefined();
    expect(cutoutOnScreen({ findings: [], hiddenOffBoard: 0 })).toBeUndefined();
    expect(cutoutOnScreen({ findings: [], hiddenOffBoard: 1 })).toBe('warnings');
    expect(
      cutoutOnScreen({
        findings: [{ code: 'pocketCutShort', severity: 'warning', count: 1 }],
        hiddenOffBoard: 0,
      })
    ).toBe('warnings');
  });
});
