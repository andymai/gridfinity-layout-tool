import { useSettingsStore } from '@/core/store';
import { useShownAppearance } from '@/shared/hooks/appearancePreview';
import { useThreeColors } from '@/shared/hooks/useThreeColors';
import { displayedThemeBackdrop } from './previewPalette';

function useSwatch(background: string): string {
  const theme = useThreeColors();
  return background === 'theme' ? displayedThemeBackdrop(theme) : background;
}

/** The swatch color for the saved backdrop as this device shows it. */
export function usePreviewBackgroundSwatch(): string {
  return useSwatch(useSettingsStore((s) => s.settings.previewBackground));
}

/** The backdrop on screen, which can be one that Ask AI shows before Apply. */
export function useShownBackdrop(): string {
  return useSwatch(useShownAppearance('previewBackground'));
}
