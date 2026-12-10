import { afterEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useSettingsStore } from '@/core/store';
import { THREE_COLORS } from '@/shared/hooks/useThemeEffect';
import { displayedThemeBackdrop } from './previewPalette';
import { usePreviewBackgroundSwatch } from './usePreviewBackgroundSwatch';

describe('usePreviewBackgroundSwatch', () => {
  afterEach(() => {
    act(() => useSettingsStore.getState().resetSettingKeys(['previewBackground', 'theme']));
  });

  it('shows the theme backdrop as the screen shows it', () => {
    act(() => useSettingsStore.getState().updateSetting('theme', 'light'));
    const { result } = renderHook(() => usePreviewBackgroundSwatch());
    expect(result.current).toBe(displayedThemeBackdrop(THREE_COLORS.light));
    expect(result.current).toBe('#d6d2ca');
  });

  it('shows the chosen color as it is', () => {
    act(() => useSettingsStore.getState().updateSetting('previewBackground', '#4f6b58'));
    const { result } = renderHook(() => usePreviewBackgroundSwatch());
    expect(result.current).toBe('#4f6b58');
  });
});
