import { create } from 'zustand';
import { useSettingsStore } from '@/core/store';
import type { UserSettings } from '@/core/store/settings.types';

/** The appearance settings that Ask AI can show before the reader applies them. */
export type ShownAppearance = Pick<UserSettings, 'theme' | 'accentColor' | 'previewBackground'>;

/**
 * Values that a waiting Ask AI card shows over the saved settings. Nothing
 * stores them, so a reload drops them, and the controls in Settings keep
 * showing the saved values.
 */
const usePreviewStore = create<{ shown: Partial<ShownAppearance> | null }>()(() => ({
  shown: null,
}));

export function setAppearancePreview(shown: Partial<ShownAppearance> | null): void {
  usePreviewStore.setState({ shown });
}

export function isAppearancePreviewShown(): boolean {
  return usePreviewStore.getState().shown !== null;
}

export function useAppearancePreviewShown(): boolean {
  return usePreviewStore((s) => s.shown !== null);
}

/** What the screen shows for an appearance setting: the preview, else the saved value. */
export function useShownAppearance<K extends keyof ShownAppearance>(key: K): ShownAppearance[K] {
  const saved = useSettingsStore((s) => s.settings[key]);
  const shown = usePreviewStore((s) => s.shown?.[key]);
  return shown ?? saved;
}

export function shownAppearance<K extends keyof ShownAppearance>(key: K): ShownAppearance[K] {
  const shown = usePreviewStore.getState().shown?.[key];
  return shown ?? useSettingsStore.getState().settings[key];
}
