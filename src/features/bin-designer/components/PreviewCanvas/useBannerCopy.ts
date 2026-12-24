import type { ColorZone } from '@/features/bin-designer/types/featureColors';
import type { ColorTool } from '@/features/bin-designer/types/uiState';
import { zoneTranslationKey } from '@/features/bin-designer/utils/zoneLabels';
import { useTranslation } from '@/i18n';

/** What to click next with a color tool. */
export function useBannerCopy(
  colorTool: ColorTool,
  swapFirstZone: ColorZone | null
): string | null {
  const t = useTranslation();
  if (colorTool === 'eyedropper') {
    return t('binDesigner.colors.eyedropper.banner');
  }
  if (colorTool === 'swap-pick-first') {
    return t('binDesigner.colors.swap.banner.first');
  }
  if (colorTool === 'swap-pick-second') {
    const first = swapFirstZone ? t(zoneTranslationKey(swapFirstZone)) : '';
    return t('binDesigner.colors.swap.banner.second', { first });
  }
  return null;
}
