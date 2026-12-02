import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useSettingsStore } from '@/core/store';
import { useMeasureUnit } from './useMeasureUnit';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

describe('useMeasureUnit', () => {
  afterEach(() => {
    useSettingsStore.getState().updateSetting('measureUnit', 'mm');
  });

  it('follows the measure unit setting, with the symbol from the translations', () => {
    const { result } = renderHook(() => useMeasureUnit());
    expect(result.current.unit).toBe('mm');
    expect(result.current.symbol).toBe('units.symbol.mm');
    expect(result.current.format(441.25)).toBe('441.25');
    act(() => {
      useSettingsStore.getState().updateSetting('measureUnit', 'in');
    });
    expect(result.current.unit).toBe('in');
    expect(result.current.symbol).toBe('units.symbol.in');
    expect(result.current.format(431.8)).toBe('17');
    expect(result.current.withUnit('Width')).toBe('common.labelWithUnit');
  });

  it('gives readouts in the unit, and the same sizes in mm for a tooltip in any other unit', () => {
    const { result } = renderHook(() => useMeasureUnit());
    expect(result.current.readout(81.12, 26.04)).toBe('81.1 × 26 units.symbol.mm');
    expect(result.current.mmTitle(81.12)).toBeUndefined();
    act(() => {
      useSettingsStore.getState().updateSetting('measureUnit', 'cm');
    });
    expect(result.current.readoutValue(81.12)).toBe('8.11');
    expect(result.current.readout(84, 84, 21)).toBe('8.4 × 8.4 × 2.1 units.symbol.cm');
    expect(result.current.mmTitle(84, 84, 21)).toBe('84 × 84 × 21 units.symbol.mm');
  });
});
