import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { BinParams } from '@/features/bin-designer/types';
import { resetAllStores } from '@/test/testUtils';
import { useSlotConfigurator } from './useSlotConfigurator';

describe('useSlotConfigurator', () => {
  beforeEach(() => {
    resetAllStores();
  });

  it.each(['lap', 'insert'] as const)(
    'counts and measures %s dividers in a cavity that an overhang widens',
    (crossStyle) => {
      const { result } = renderHook(() => useSlotConfigurator());
      const readoutOf = (params: Partial<BinParams>) => {
        const slotConfig = {
          ...DEFAULT_BIN_PARAMS.slotConfig,
          x: { enabled: true, pitch: 20 },
          y: { enabled: true, pitch: 20 },
          crossStyle,
        };
        act(() => {
          useDesignerStore.setState({
            params: { ...DEFAULT_BIN_PARAMS, style: 'slotted', slotConfig, ...params },
          });
        });
        const { slotCount, pieceLengths } = result.current;
        return { slotCount, pieceLengths };
      };
      const overhang = { left: 0, right: 42, front: 0, back: 42 };
      const nominal = readoutOf({});
      const widened = readoutOf({ overhang });
      expect(widened).toEqual(readoutOf({ width: 3, depth: 3 }));
      expect(widened.slotCount).toBeGreaterThan(nominal.slotCount);
    }
  );
});
