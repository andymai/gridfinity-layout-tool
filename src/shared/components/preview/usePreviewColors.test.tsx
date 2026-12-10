import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useSettingsStore } from '@/core/store';
import { THREE_COLORS } from '@/shared/hooks/useThemeEffect';
import {
  PreviewBackgroundScope,
  hasCustomPreviewBackground,
  setPreviewCaptureThemeOnly,
  usePreviewColors,
} from './usePreviewColors';

function inScope({ children }: { children: ReactNode }) {
  return <PreviewBackgroundScope value>{children}</PreviewBackgroundScope>;
}

describe('usePreviewColors', () => {
  afterEach(() => {
    act(() => {
      setPreviewCaptureThemeOnly(false);
      useSettingsStore.getState().resetSettingKeys(['previewBackground', 'theme']);
    });
  });

  it('follows the theme by default', () => {
    useSettingsStore.getState().updateSetting('theme', 'light');
    const { result } = renderHook(() => usePreviewColors(), { wrapper: inScope });
    expect(result.current.gradientMid).toBe(THREE_COLORS.light.gradientMid);
  });

  it('draws the chosen background inside a scoped canvas', () => {
    useSettingsStore.getState().updateSetting('previewBackground', '#ffffff');
    const { result } = renderHook(() => usePreviewColors(), { wrapper: inScope });
    expect(result.current.gradientMid).toBe('#ffffff');
    expect(result.current.labelColor).toBe(THREE_COLORS.light.labelColor);
  });

  it('keeps the theme look in a canvas outside the scope', () => {
    useSettingsStore.getState().updateSetting('previewBackground', '#ffffff');
    const { result } = renderHook(() => usePreviewColors());
    expect(result.current.gradientMid).toBe(THREE_COLORS.dark.gradientMid);
  });

  it('shows the theme colors while a capture runs, then the chosen background again', () => {
    useSettingsStore.getState().updateSetting('previewBackground', '#ffffff');
    const { result } = renderHook(() => usePreviewColors(), { wrapper: inScope });
    act(() => setPreviewCaptureThemeOnly(true));
    expect(result.current.gradientMid).toBe(THREE_COLORS.dark.gradientMid);
    act(() => setPreviewCaptureThemeOnly(false));
    expect(result.current.gradientMid).toBe('#ffffff');
  });

  it('follows a background change live', () => {
    const { result } = renderHook(() => usePreviewColors(), { wrapper: inScope });
    expect(hasCustomPreviewBackground()).toBe(false);
    act(() => useSettingsStore.getState().updateSetting('previewBackground', '#3d5a80'));
    expect(hasCustomPreviewBackground()).toBe(true);
    expect(result.current.gradientMid).toBe('#3d5a80');
  });
});
