import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { createTestBin, resetAllStores } from '@/test/testUtils';
import { designId, gridUnits, mm } from '@/core/types';
import { useLayoutStore } from '@/core/store/layout';
import type { CustomBinRef } from '@/features/bin-designer';
import { useOverhangRenderFields } from './useOverhangRenderFields';

const D1 = designId('d1');
const refs = vi.hoisted((): { current: CustomBinRef[] } => ({ current: [] }));
vi.mock('@/features/bin-designer', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useCustomBins: () => refs.current,
}));

const edgeBin = createTestBin({
  x: gridUnits(0),
  y: gridUnits(0),
  linkedDesignId: D1,
  extendToMargin: true,
});
const pad = (paddingLeft: number): void => {
  const { layout } = useLayoutStore.getState();
  useLayoutStore.setState({
    layout: {
      ...layout,
      gridUnitMm: mm(42),
      baseplateParams: {
        magnetHoles: false,
        magnetDiameter: mm(6),
        magnetDepth: mm(2),
        paddingLeft: mm(paddingLeft),
        paddingRight: mm(0),
        paddingFront: mm(0),
        paddingBack: mm(0),
      },
    },
  });
};

beforeEach(() => {
  refs.current = [];
  resetAllStores();
});

describe('useOverhangRenderFields', () => {
  it('follows the drawer margin and the kind of the linked design', () => {
    pad(4.2);
    const { result, rerender } = renderHook(() => useOverhangRenderFields());
    const first = result.current;
    expect(first(edgeBin).overhang?.reaches.at(-1)?.left).toBeCloseTo(0.1, 6);

    rerender();
    expect(result.current).toBe(first);

    act(() => pad(8.4));
    expect(result.current(edgeBin).overhang?.reaches.at(-1)?.left).toBeCloseTo(0.2, 6);

    refs.current = [
      { id: D1, name: 'Rack', width: 2, depth: 2, height: 3, updatedAt: '', kind: 'assembly' },
    ];
    rerender();
    expect(result.current(edgeBin)).toEqual({});
  });
});
