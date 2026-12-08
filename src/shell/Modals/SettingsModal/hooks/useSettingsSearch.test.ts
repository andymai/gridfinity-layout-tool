import { act, renderHook } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { useLabsStore } from '@/core/store/labs';
import { resetAskAiAvailability, useAskAiStore } from '@/features/ask-ai/store/askAiStore';
import { useSettingsSearch } from './useSettingsSearch';

// Map the keys the test relies on to human strings; fall back to the key.
const STRINGS: Record<string, string> = {
  'settings.theme': 'Theme',
  'settings.printEstimates': 'Print estimates',
  'settings.search.keywords.print': 'filament, nozzle, infill',
  'settings.tabs.print': 'Print & material',
  'settings.tabs.appearance': 'Appearance',
};

vi.mock('@/i18n', () => ({
  useTranslation: () => (key: string) => STRINGS[key] ?? key,
}));

describe('useSettingsSearch', () => {
  it('returns no results for an empty query', () => {
    const { result } = renderHook(() => useSettingsSearch('   '));
    expect(result.current).toEqual([]);
  });

  it('matches by label prefix', () => {
    const { result } = renderHook(() => useSettingsSearch('theme'));
    expect(result.current.some((r) => r.id === 'theme')).toBe(true);
  });

  it('matches by keyword synonym not present in the label', () => {
    const { result } = renderHook(() => useSettingsSearch('filament'));
    const printResult = result.current.find((r) => r.id === 'print-estimates');
    expect(printResult).toBeDefined();
    expect(printResult?.tabLabel).toBe('Print & material');
  });

  it('lists Show Ask AI only while Ask AI can show for this reader', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('offline')))
    );
    const found = () => result.current.some((r) => r.id === 'ask-ai');
    const { result } = renderHook(() => useSettingsSearch('settings.askAi'));
    expect(found()).toBe(false);
    act(() => {
      useAskAiStore.setState({ door: true });
      useLabsStore.getState().enableFeature('ask_ai');
    });
    expect(found()).toBe(true);
    act(() => useAskAiStore.setState({ door: false }));
    expect(found()).toBe(false);
    resetAskAiAvailability();
    vi.unstubAllGlobals();
  });

  it('returns nothing for a non-matching query', () => {
    const { result } = renderHook(() => useSettingsSearch('zzzznomatch'));
    expect(result.current).toEqual([]);
  });
});
