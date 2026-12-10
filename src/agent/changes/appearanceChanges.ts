import {
  ACCENT_COLORS,
  THEMES,
  UI_DENSITIES,
  proposeAppearanceChangesInput,
} from '@/agent/contract';
import type { AppearanceSetting, ProposeAppearanceChangesData } from '@/agent/contract';
import type { UserSettings } from '@/core/store/settings.types';
import { parsePreviewBackgroundHex } from '@/shared/utils/previewBackground';
import { issueRefusal } from './settingsPatch';
import type { SettingDiff } from './settingsPatch';

export type AppearanceSettings = Pick<UserSettings, AppearanceSetting>;

export type PreparedAppearance =
  | {
      readonly kind: 'preview';
      /** The settings after the changes, which the app shows while the card waits. */
      readonly next: AppearanceSettings;
      readonly changes: readonly SettingDiff[];
    }
  | { readonly kind: 'refused'; readonly data: ProposeAppearanceChangesData };

const refused = (path: string | null, reason: string): PreparedAppearance => ({
  kind: 'refused',
  data: { outcome: 'refused', path, reason: reason.slice(0, 400) },
});

const oneOf = <T extends string>(choices: readonly T[], value: string): T | null =>
  (choices as readonly string[]).includes(value) ? (value as T) : null;

/** The stored form of a proposed value, or null when the setting does not take it. */
function settingValue(path: AppearanceSetting, value: string): string | null {
  if (path === 'theme') return oneOf(THEMES, value);
  if (path === 'accentColor') return oneOf(ACCENT_COLORS, value);
  if (path === 'uiDensity') return oneOf(UI_DENSITIES, value);
  return value === 'theme' ? 'theme' : parsePreviewBackgroundHex(value);
}

const CHOICES: Readonly<Record<AppearanceSetting, string>> = {
  theme: THEMES.join(', '),
  accentColor: ACCENT_COLORS.join(', '),
  uiDensity: UI_DENSITIES.join(', '),
  previewBackground: 'theme, or a hex color such as #3d5a80',
};

/**
 * Runs proposed appearance changes on the settings as they are now. Each
 * setting takes only the values that its control in Settings offers, and a
 * hex color for the preview background.
 */
export function prepareAppearanceChanges(
  current: AppearanceSettings,
  input: unknown
): PreparedAppearance {
  const parsed = proposeAppearanceChangesInput.safeParse(input);
  if (!parsed.success) {
    const { path, reason } = issueRefusal(input, parsed.error.issues.at(0));
    return refused(path, reason);
  }
  const next: Record<AppearanceSetting, string> = { ...current };
  const seen = new Set<AppearanceSetting>();
  for (const { path, value } of parsed.data.set) {
    if (seen.has(path)) return refused(path, 'Set each setting once.');
    seen.add(path);
    const stored = settingValue(path, value.trim());
    if (stored === null) return refused(path, `${path} takes ${CHOICES[path]}.`);
    next[path] = stored;
  }
  const changes = [...seen]
    .map((path) => ({ path, from: current[path], to: next[path] }))
    .filter((diff) => diff.from !== diff.to);
  if (changes.length === 0) {
    return refused(null, 'The settings already hold these values, so nothing would change.');
  }
  return { kind: 'preview', next: next as AppearanceSettings, changes };
}
