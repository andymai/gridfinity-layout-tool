import { createContext, useContext, useMemo } from 'react';
import { create } from 'zustand';
import { useSettingsStore } from '@/core/store';
import { useThreeColors, type ThreeColors } from '@/shared/hooks/useThemeEffect';
import { previewPalette } from './previewPalette';

/**
 * Marks a canvas whose scene follows the preview background setting. Every
 * other canvas that shares these scene components keeps the theme look.
 */
export const PreviewBackgroundScope = createContext(false);

const useCaptureColors = create<{ themeOnly: boolean }>()(() => ({ themeOnly: false }));

export function setPreviewCaptureThemeOnly(themeOnly: boolean): void {
  useCaptureColors.setState({ themeOnly });
}

export function isPreviewCaptureThemeOnly(): boolean {
  return useCaptureColors.getState().themeOnly;
}

export function hasCustomPreviewBackground(): boolean {
  return useSettingsStore.getState().settings.previewBackground !== 'theme';
}

/** True while this canvas draws a picked backdrop color, not the theme's. */
export function useCustomPreviewBackdrop(): boolean {
  const inScope = useContext(PreviewBackgroundScope);
  const background = useSettingsStore((s) => s.settings.previewBackground);
  const themeOnly = useCaptureColors((s) => s.themeOnly);
  return inScope && !themeOnly && background !== 'theme';
}

/** Theme scene colors, with the backdrop and the labels and lines that sit on it. */
export function usePreviewColors(): ThreeColors {
  const theme = useThreeColors();
  const custom = useCustomPreviewBackdrop();
  const background = useSettingsStore((s) => s.settings.previewBackground);
  return useMemo(
    () => (custom ? previewPalette(theme, background) : theme),
    [custom, theme, background]
  );
}
