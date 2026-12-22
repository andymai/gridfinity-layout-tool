import { useSettingsStore } from '@/core/store';

export const COPY_SETTINGS_HINT_ID = 'copy-settings';

export function dismissCopySettingsHint(): void {
  const { settings, updateSettings } = useSettingsStore.getState();
  if (settings.dismissedHints.includes(COPY_SETTINGS_HINT_ID)) return;
  updateSettings({ dismissedHints: [...settings.dismissedHints, COPY_SETTINGS_HINT_ID] });
}
