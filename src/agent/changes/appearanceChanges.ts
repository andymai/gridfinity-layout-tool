import { catalogEntry, catalogTakes, proposeAppearanceChangesInput } from '@/agent/contract';
import type {
  AppearanceSetting,
  CatalogValues,
  LabsSetting,
  ProposeAppearanceChangesData,
  SettingsCatalogEntry,
} from '@/agent/contract';
import { parsePreviewBackgroundHex } from '@/shared/utils/previewBackground';
import { issueRefusal } from './settingsPatch';
import type { SettingDiff } from './settingsPatch';

export type AppearanceSettings = CatalogValues & Readonly<Record<LabsSetting, boolean>>;

const KEPT_OUT_SETTINGS: Readonly<Record<string, string>> = {
  'labs.brepkit_kernel':
    'labs.brepkit_kernel switches the 3D engine, which takes effect only after a reload, so Ask AI cannot change it. The reader switches it in Settings, on the Labs tab, under 3D Engine.',
};

function keptOut(input: unknown): string | undefined {
  const set = (input as { set?: unknown } | null)?.set;
  if (!Array.isArray(set)) return undefined;
  for (const change of set as readonly unknown[]) {
    const path = (change as { path?: unknown } | null)?.path;
    if (typeof path === 'string' && Object.hasOwn(KEPT_OUT_SETTINGS, path)) return path;
  }
  return undefined;
}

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
      if (value === null) return entry.unset === undefined ? undefined : null;
      return typeof value === 'number' &&
        Number.isFinite(value) &&
        value >= entry.min &&
        value <= entry.max &&
        onStep(value, entry.min, entry.step)
        ? value
        : undefined;
    case 'boolean':
    case 'labsFeature':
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

export function prepareAppearanceChanges(
  current: AppearanceSettings,
  input: unknown
): PreparedAppearance {
  const kept = keptOut(input);
  if (kept !== undefined) return refused(kept, KEPT_OUT_SETTINGS[kept]);
  const parsed = proposeAppearanceChangesInput.safeParse(input);
  if (!parsed.success) {
    const { path, reason } = issueRefusal(input, parsed.error.issues.at(0));
    return refused(path, reason);
  }
  const next: Partial<Record<AppearanceSetting, unknown>> = { ...current };
  const seen = new Set<AppearanceSetting>();
  for (const { path, value } of parsed.data.set) {
    if (seen.has(path)) return refused(path, 'Set each setting once.');
    seen.add(path);
    const entry = catalogEntry(path);
    if (current[path] === undefined && !(entry.kind === 'number' && entry.unset !== undefined))
      return refused(path, 'This device does not hold this setting.');
    const stored = catalogValue(entry, value);
    if (stored === undefined) return refused(path, `${path} takes ${catalogTakes(entry)}.`);
    // A cleared number is a missing key in the store, as the Defaults tab leaves it.
    next[path] = stored === null && entry.kind === 'number' ? undefined : stored;
  }
  const changes = [...seen]
    .map((path) => ({ path, from: current[path], to: next[path] }))
    .filter((diff) => diff.from !== diff.to);
  if (changes.length === 0) {
    return refused(null, 'The settings already hold these values, so nothing would change.');
  }
  return { kind: 'preview', next: next as AppearanceSettings, changes };
}
