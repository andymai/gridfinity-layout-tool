import { afterEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useSettingsStore } from '@/core/store';
import { setAppearancePreview } from './appearancePreview';
import { useResolvedTheme, useThemeEffect } from './useThemeEffect';

describe('useThemeEffect', () => {
  afterEach(() => {
    act(() => {
      setAppearancePreview(null);
      useSettingsStore.getState().resetSettingKeys(['theme', 'accentColor', 'uiDensity']);
    });
  });

  it('shows a previewed theme and accent on the page, and the saved ones after', () => {
    act(() =>
      useSettingsStore
        .getState()
        .updateSettings({ theme: 'dark', accentColor: 'amber', uiDensity: 'default' })
    );
    renderHook(() => useThemeEffect());
    const html = document.documentElement;
    expect(html.dataset).toMatchObject({ theme: 'dark', accent: 'amber', density: 'default' });

    act(() => setAppearancePreview({ theme: 'light', accentColor: 'sky' }));
    expect(html.dataset).toMatchObject({ theme: 'light', accent: 'sky', density: 'default' });

    act(() => setAppearancePreview(null));
    expect(html.dataset).toMatchObject({ theme: 'dark', accent: 'amber' });
  });

  it('resolves a previewed theme for the 3D scenes', () => {
    act(() => useSettingsStore.getState().updateSetting('theme', 'dark'));
    const { result } = renderHook(() => useResolvedTheme());
    act(() => setAppearancePreview({ theme: 'light' }));
    expect(result.current).toBe('light');
  });
});
