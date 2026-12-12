// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useSettingsStore } from '@/core/store/settings';
import { DEFAULT_SETTINGS } from '@/core/store/settings.types';
import { useCostFormat } from './useCostFormat';

const setCurrency = (currency: string | null) =>
  useSettingsStore.setState({
    settings: {
      ...DEFAULT_SETTINGS,
      printSettings: { ...DEFAULT_SETTINGS.printSettings, currency },
    },
  });

afterEach(() => setCurrency(null));

describe('useCostFormat', () => {
  it('writes costs in the currency of the region while none is chosen', () => {
    setCurrency(null);
    const { result } = renderHook(() => useCostFormat());
    expect(result.current.currency).toBe('USD');
    expect(result.current.format(1.5)).toBe('$1.50');
  });

  it('follows a currency change in the print settings', () => {
    setCurrency('EUR');
    const { result } = renderHook(() => useCostFormat());
    expect(result.current.sign).toBe('€');
    expect(result.current.format(1.5)).toBe('€1.50');
    act(() => setCurrency('JPY'));
    expect(result.current.format(30.4)).toBe('¥30');
  });
});
