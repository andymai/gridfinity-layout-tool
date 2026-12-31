import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { forgetSupporter, noteSupporter } from './supporterStore';
import { useSheetTitle } from './useSheetTitle';

describe('useSheetTitle', () => {
  beforeEach(() => forgetSupporter());

  it('asks a maker with no time to become a Supporter', () => {
    expect(renderHook(() => useSheetTitle()).result.current).toBe('Become a Supporter');
  });

  it('offers a Supporter more time', () => {
    const until = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    noteSupporter({ supporter: { until } }, 'traces');
    expect(renderHook(() => useSheetTitle()).result.current).toBe('Add Supporter time');
  });
});
