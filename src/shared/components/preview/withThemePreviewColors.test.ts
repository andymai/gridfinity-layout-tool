import { afterEach, describe, expect, it } from 'vitest';
import { useSettingsStore } from '@/core/store';
import { isPreviewCaptureThemeOnly } from './usePreviewColors';
import { withThemePreviewColors } from './withThemePreviewColors';

describe('withThemePreviewColors', () => {
  afterEach(() => {
    useSettingsStore.getState().resetSettingKeys(['previewBackground']);
  });

  it('runs the capture in theme colors when this device shows a custom background', () => {
    useSettingsStore.getState().updateSetting('previewBackground', '#ffffff');
    const seen = withThemePreviewColors(() => isPreviewCaptureThemeOnly());
    expect(seen).toBe(true);
    expect(isPreviewCaptureThemeOnly()).toBe(false);
  });

  it('leaves the scene alone for the theme default', () => {
    const seen = withThemePreviewColors(() => isPreviewCaptureThemeOnly());
    expect(seen).toBe(false);
  });

  it('restores the chosen background when the capture throws', () => {
    useSettingsStore.getState().updateSetting('previewBackground', '#ffffff');
    expect(() =>
      withThemePreviewColors(() => {
        throw new Error('context lost');
      })
    ).toThrow('context lost');
    expect(isPreviewCaptureThemeOnly()).toBe(false);
  });
});
