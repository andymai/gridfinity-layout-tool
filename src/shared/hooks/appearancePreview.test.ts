import { afterEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useSettingsStore } from '@/core/store';
import {
  isAppearancePreviewShown,
  setAppearancePreview,
  shownAppearance,
  useShownAppearance,
} from './appearancePreview';

describe('appearance preview', () => {
  afterEach(() => {
    act(() => {
      setAppearancePreview(null);
      useSettingsStore.getState().resetSettingKeys(['theme', 'previewBackground']);
    });
  });

  it('shows a previewed value over the saved one, and the saved one after', () => {
    act(() => useSettingsStore.getState().updateSetting('theme', 'dark'));
    const { result } = renderHook(() => useShownAppearance('theme'));
    expect(result.current).toBe('dark');

    act(() => setAppearancePreview({ theme: 'light' }));
    expect(result.current).toBe('light');
    expect(shownAppearance('theme')).toBe('light');
    expect(isAppearancePreviewShown()).toBe(true);

    act(() => setAppearancePreview(null));
    expect(result.current).toBe('dark');
    expect(isAppearancePreviewShown()).toBe(false);
  });

  it('shows nothing for a preview that changes no setting', () => {
    act(() => setAppearancePreview({}));
    expect(isAppearancePreviewShown()).toBe(false);
  });

  it('keeps the saved value of a setting that the preview leaves alone', () => {
    act(() => {
      useSettingsStore.getState().updateSetting('previewBackground', '#ffffff');
      setAppearancePreview({ theme: 'light' });
    });
    expect(shownAppearance('previewBackground')).toBe('#ffffff');
    expect(useSettingsStore.getState().settings.theme).not.toBe('light');
  });
});
