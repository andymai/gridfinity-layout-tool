import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { noteSupporter } from '@/shared/supporter';
import { resetAllStores } from '@/test/testUtils';
import { useAskAiStore } from '../store/askAiStore';
import { NO_ALLOWANCE, useAllowance } from './useAllowance';

const UNTIL = '2999-01-01T00:00:00.000Z';

function allowance(left?: number) {
  const low = left === undefined ? {} : { allowance: { usedPercent: 90, left } };
  noteSupporter({ supporter: { until: UNTIL, ...low }, supporterOnSale: true }, 'questions');
  return renderHook(() => useAllowance()).result.current;
}

describe('useAllowance', () => {
  beforeEach(() => {
    resetAllStores();
    useAskAiStore.setState({ allowanceRestsUntil: null });
  });

  it('pays for nothing until the server names a Supporter', () => {
    expect(renderHook(() => useAllowance()).result.current).toEqual(NO_ALLOWANCE);
    noteSupporter({ supporter: null, supporterOnSale: true }, 'questions');
    expect(renderHook(() => useAllowance()).result.current).toEqual({
      ...NO_ALLOWANCE,
      givesDeep: true,
      timeHelps: true,
    });
  });

  it('shows nothing to buy while nothing is on sale, and keeps the levels of a Supporter', () => {
    noteSupporter({ supporter: null, supporterOnSale: false }, 'questions');
    expect(renderHook(() => useAllowance()).result.current).toEqual(NO_ALLOWANCE);
    const allowance = { usedPercent: 90, left: 2 };
    noteSupporter({ supporter: { until: UNTIL, allowance }, supporterOnSale: false }, 'questions');
    expect(renderHook(() => useAllowance()).result.current).toMatchObject({
      givesDeep: true,
      standard: true,
      timeHelps: false,
    });
  });

  it.each([
    ['most of it', undefined, true, true],
    ['three questions', 3, true, true],
    ['two questions', 2, true, false],
    ['nothing', 0, false, false],
  ])('with %s left, pays for the levels it covers', (_name, left, standard, deep) => {
    // More time helps a reader whom the allowance does not give each level.
    expect(allowance(left)).toMatchObject({ givesDeep: true, standard, deep, timeHelps: !deep });
  });

  it('pays for no level while the budget behind the Supporters rests', () => {
    useAskAiStore.setState({ allowanceRestsUntil: Infinity });
    expect(allowance()).toMatchObject({
      until: Date.parse(UNTIL),
      low: null,
      standard: false,
      deep: false,
      timeHelps: false,
    });
    // The time can end while it rests, and more of it would still open nothing.
    noteSupporter({ supporter: null, supporterOnSale: true }, 'questions');
    expect(renderHook(() => useAllowance()).result.current.timeHelps).toBe(false);
  });

  it('pays again by itself when that rest ends', () => {
    vi.useFakeTimers();
    noteSupporter({ supporter: { until: UNTIL } }, 'questions');
    useAskAiStore.setState({ allowanceRestsUntil: Date.now() + 60_000 });
    const { result } = renderHook(() => useAllowance());
    expect(result.current.deep).toBe(false);
    act(() => {
      vi.advanceTimersByTime(62_000);
    });
    expect(result.current).toMatchObject({ standard: true, deep: true });
    vi.useRealTimers();
  });
});
