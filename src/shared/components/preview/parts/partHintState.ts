import { useEffect } from 'react';
import { useSettingsStore } from '@/core/store/settings';

const HINT_ID = 'model-parts';

export function endPartHint(): void {
  const { settings, updateSetting } = useSettingsStore.getState();
  if (settings.dismissedHints.includes(HINT_ID)) return;
  updateSetting('dismissedHints', [...settings.dismissedHints, HINT_ID]);
}

export function useEndPartHintOnSelect(isSelected: boolean): void {
  useEffect(() => {
    if (isSelected) endPartHint();
  }, [isSelected]);
}

export const usePartHintIsOver = (): boolean =>
  useSettingsStore((s) => s.settings.dismissedHints.includes(HINT_ID));
