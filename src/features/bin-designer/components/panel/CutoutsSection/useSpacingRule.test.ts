import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/features/bin-designer/types';
import { useSpacingRule } from './useSpacingRule';

const BOARD = { width: 80, depth: 80 };

describe('useSpacingRule', () => {
  it('gives no rule on a lid', () => {
    const { result } = renderHook(() => useSpacingRule(DEFAULT_BIN_PARAMS, BOARD, true));
    expect(result.current).toBeUndefined();
  });

  it('limits by the walls on a rectangular bin only', () => {
    const { result } = renderHook(() => useSpacingRule(DEFAULT_BIN_PARAMS, BOARD, false));
    expect(result.current?.walls).toMatchObject({ width: 80, depth: 80 });
    const shaped: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      cellMask: { cols: 2, rows: 2, cells: [1, 1, 1, 0] },
    };
    const masked = renderHook(() => useSpacingRule(shaped, BOARD, false));
    expect(masked.result.current?.walls).toBeNull();
  });

  it('keeps the same rule when a render passes a new board with the same values', () => {
    const { result, rerender } = renderHook(
      ({ board }: { board: typeof BOARD }) => useSpacingRule(DEFAULT_BIN_PARAMS, board, false),
      { initialProps: { board: { ...BOARD } } }
    );
    const first = result.current;
    rerender({ board: { ...BOARD } });
    expect(result.current).toBe(first);
  });
});
