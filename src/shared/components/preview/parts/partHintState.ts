import { useSettingsStore } from '@/core/store/settings';

const HINT_ID = 'model-parts';

/** For good: the reader closed the hint, or knows how to select a part. */
export function endPartHint(): void {
  const { settings, updateSetting } = useSettingsStore.getState();
  if (settings.dismissedHints.includes(HINT_ID)) return;
  updateSetting('dismissedHints', [...settings.dismissedHints, HINT_ID]);
}

export const usePartHintIsOver = (): boolean =>
  useSettingsStore((s) => s.settings.dismissedHints.includes(HINT_ID));
