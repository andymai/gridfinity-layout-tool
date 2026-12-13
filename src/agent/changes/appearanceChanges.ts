import { catalogEntry, catalogTakes, proposeAppearanceChangesInput } from '@/agent/contract';
import type {
  AppearanceSetting,
  ProposeAppearanceChangesData,
  SettingsCatalogEntry,
} from '@/agent/contract';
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

/** The value counts as on the step when it lies this close to one, in steps. */
const STEP_TOLERANCE = 1e-9;

const onStep = (value: number, min: number, step: number): boolean => {
  const steps = (value - min) / step;
  return Math.abs(steps - Math.round(steps)) <= STEP_TOLERANCE;
};

/**
 * The stored form of a proposed value, or undefined when the entry does not
 * take it. A value out of bounds or off the step is refused, never clamped.
 */
export function catalogValue(
  entry: SettingsCatalogEntry,
  value: string | number | boolean | null
): string | number | boolean | null | undefined {
  switch (entry.kind) {
    case 'enum': {
      if (typeof value !== 'string') return undefined;
      const word = value.trim();
      return entry.values.includes(word) ? word : undefined;
    }
    case 'number':
      return typeof value === 'number' &&
        Number.isFinite(value) &&
        value >= entry.min &&
        value <= entry.max &&
        onStep(value, entry.min, entry.step)
        ? value
        : undefined;
    case 'boolean':
      return typeof value === 'boolean' ? value : undefined;
    case 'string': {
      if (value === null) return entry.nullable ? null : undefined;
      if (typeof value !== 'string') return undefined;
      const word = value.trim();
      if (entry.values.includes(word)) return word;
      if (entry.format === 'hexColor') return parsePreviewBackgroundHex(word) ?? undefined;
      return undefined;
    }
  }
}

/**
 * Runs proposed appearance changes on the settings as they are now. Each
 * setting takes only the values that its catalog entry allows, which are the
 * values that its control in Settings offers.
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
  const next: Record<AppearanceSetting, unknown> = { ...current };
  const seen = new Set<AppearanceSetting>();
  for (const { path, value } of parsed.data.set) {
    if (seen.has(path)) return refused(path, 'Set each setting once.');
    seen.add(path);
    const entry = catalogEntry(path);
    const stored = catalogValue(entry, value);
    if (stored === undefined) return refused(path, `${path} takes ${catalogTakes(entry)}.`);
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
