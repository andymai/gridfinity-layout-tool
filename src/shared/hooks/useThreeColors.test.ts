import { afterEach, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useSettingsStore } from '@/core/store';
import { THREE_COLORS, useThreeColors } from './useThreeColors';

afterEach(() => {
  useSettingsStore.getState().resetSettingKeys(['theme']);
});

it('follows the theme that the app shows', () => {
  useSettingsStore.getState().updateSetting('theme', 'dark');
  const { result } = renderHook(() => useThreeColors());
  expect(result.current).toBe(THREE_COLORS.dark);
  act(() => void useSettingsStore.getState().updateSetting('theme', 'light'));
  expect(result.current).toBe(THREE_COLORS.light);
});
