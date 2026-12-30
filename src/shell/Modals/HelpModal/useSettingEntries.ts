import { useMemo } from 'react';
import { useAskAiStore } from '@/features/ask-ai/store/askAiStore';
import { useCurrentLocale } from '@/i18n';
import type { HelpEntry, HelpRoute } from '@/shared/help/helpEntry';
import { useFeatureFlag } from '@/shared/hooks/useFeatureFlag';
import { useResponsive } from '@/shared/hooks/useResponsive';
import { settingEntries } from './settingEntries';

/** What the Help search looks through on this page, with words in the reader's language. */
export function useSettingEntries(page: HelpRoute): HelpEntry[] {
  const locale = useCurrentLocale();
  const askAi = useAskAiStore((s) => s.available);
  const askAiSetting = useAskAiStore((s) => s.door);
  const slideTray = useFeatureFlag('sliding_tray');
  const { isDesktop: desktop } = useResponsive();
  return useMemo(
    () => settingEntries({ page, locale, askAi, askAiSetting, slideTray, desktop }),
    [page, locale, askAi, askAiSetting, slideTray, desktop]
  );
}
