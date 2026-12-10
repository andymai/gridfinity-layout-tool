import { useSettingsStore } from '@/core/store';
import { useThreeColors } from '@/shared/hooks/useThemeEffect';
import { displayedThemeBackdrop } from './previewPalette';

/** The swatch color for the backdrop as this device shows it. */
export function usePreviewBackgroundSwatch(): string {
  const background = useSettingsStore((s) => s.settings.previewBackground);
  const theme = useThreeColors();
  return background === 'theme' ? displayedThemeBackdrop(theme) : background;
}
