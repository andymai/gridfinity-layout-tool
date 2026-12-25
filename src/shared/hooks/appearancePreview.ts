import { create } from 'zustand';
// Types only: startup code imports this file, and the catalog's values belong to Ask AI.
import type { PreviewableSetting } from '@/shared/schema/settingsCatalog';
import { useSettingsStore } from '@/core/store';
import type { UserSettings } from '@/core/store/settings.types';

/** The settings that Ask AI can show before the reader applies them. */
export type ShownAppearance = Pick<UserSettings, PreviewableSetting>;

/**
 * Values that a waiting Ask AI card shows over the saved settings. Nothing
 * stores them, so a reload drops them, and the controls in Settings keep
 * showing the saved values.
 */
const usePreviewStore = create<{ shown: Partial<ShownAppearance> | null }>()(() => ({
  shown: null,
}));

export function setAppearancePreview(proposed: Readonly<Partial<ShownAppearance>> | null): void {
  usePreviewStore.setState({
    shown: proposed === null || Object.keys(proposed).length === 0 ? null : proposed,
  });
}

export function isAppearancePreviewShown(): boolean {
  return usePreviewStore.getState().shown !== null;
}

export function useAppearancePreviewShown(): boolean {
  return usePreviewStore((s) => s.shown !== null);
}

/** What the screen shows for a previewable setting: the preview, else the saved value. */
export function useShownAppearance<K extends keyof ShownAppearance>(key: K): ShownAppearance[K] {
  const saved = useSettingsStore((s) => s.settings[key]);
  const shown = usePreviewStore((s) => s.shown?.[key]);
  return shown ?? saved;
}

export function shownAppearance<K extends keyof ShownAppearance>(key: K): ShownAppearance[K] {
  const shown = usePreviewStore.getState().shown?.[key];
  return shown ?? useSettingsStore.getState().settings[key];
}
