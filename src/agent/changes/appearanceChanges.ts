import {
  APPEARANCE_SETTINGS,
  HALF_GRID_SETTING,
  catalogEntry,
  catalogTakes,
  proposeAppearanceChangesInput,
} from '@/agent/contract';
import type {
  AppearanceSetting,
  ProposeAppearanceChangesData,
  SettingsCatalogEntry,
} from '@/agent/contract';
import { browserLanguages, costCurrency, currencyNames } from '@/shared/printSettings/currency';
import { withPriceRules } from '@/shared/printSettings/priceChange';
import { parsePreviewBackgroundHex } from '@/shared/utils/previewBackground';
import { issueRefusal } from './settingsPatch';
import type { SettingDiff } from './settingsPatch';

export type CatalogScalar = string | number | boolean | null;

export type AppearanceSettings = Readonly<Record<AppearanceSetting, CatalogScalar | undefined>>;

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

let currencyCodes: ReadonlySet<string> | null = null;

const isKnownCurrency = (code: string): boolean => {
  currencyCodes ??= new Set(currencyNames('en').map((currency) => currency.code));
  return currencyCodes.has(code);
};

function formatted(
  entry: Extract<SettingsCatalogEntry, { kind: 'string' }>,
  word: string
): string | null {
  switch (entry.format) {
    case 'hexColor':
      return parsePreviewBackgroundHex(word);
    case 'currency': {
      const code = word.toUpperCase();
      return isKnownCurrency(code) ? code : null;
    }
    case null:
      return null;
  }
}

export function catalogValue(
  entry: SettingsCatalogEntry,
  value: CatalogScalar
): CatalogScalar | undefined {
  switch (entry.kind) {
    case 'enum': {
      if (typeof value !== 'string') return undefined;
      const word = value.trim();
      return entry.values.includes(word) ? word : undefined;
    }
    case 'number':
      if (value === null)
        return entry.nullable === true || entry.unset !== undefined ? null : undefined;
      return typeof value === 'number' &&
        Number.isFinite(value) &&
        value >= entry.min &&
        value <= entry.max &&
        onStep(value, entry.min, entry.step)
        ? value
        : undefined;
    case 'boolean':
    case 'labsFeature':
    case 'halfGridMode':
      return typeof value === 'boolean' ? value : undefined;
    case 'string': {
      if (value === null) return entry.nullable ? null : undefined;
      if (typeof value !== 'string') return undefined;
      const word = value.trim();
      if (entry.values.includes(word)) return word;
      return formatted(entry, word) ?? undefined;
    }
  }
}

const PRICE = 'printSettings.filamentCostPerKg';
const CURRENCY = 'printSettings.currency';

interface Price {
  readonly filamentCostPerKg: number | null;
  readonly currency: string | null;
}

const priceOf = (settings: AppearanceSettings): Price => ({
  filamentCostPerKg: settings[PRICE] as number | null,
  currency: settings[CURRENCY] as string | null,
});

/** What the device holds besides the settings, which some changes depend on. */
export interface DeviceFacts {
  /** They pick the currency that a price is in where the settings leave it to the browser's region. */
  readonly languages?: readonly string[];
  /** The bins on the grid of the open layout with a half-unit size or place. */
  readonly halfUnitBins?: number;
}

const halfUnitHold = (count: number): string =>
  `Half-grid mode stays on while ${count === 1 ? '1 bin on the grid has' : `${count} bins on the grid have`} a half-unit size or place, as the switch in the layout sidebar keeps it. Make those bins whole with propose_changes first, or leave half-grid mode on.`;

export function prepareAppearanceChanges(
  current: AppearanceSettings,
  input: unknown,
  facts: DeviceFacts = {}
): PreparedAppearance {
  const kept = keptOut(input);
  if (kept !== undefined) return refused(kept, KEPT_OUT_SETTINGS[kept]);
  const parsed = proposeAppearanceChangesInput.safeParse(input);
  if (!parsed.success) {
    const { path, reason } = issueRefusal(input, parsed.error.issues.at(0));
    return refused(path, reason);
  }
  const next: Record<AppearanceSetting, CatalogScalar | undefined> = { ...current };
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
    next[path] =
      stored === null && entry.kind === 'number' && entry.unset !== undefined ? undefined : stored;
  }
  if (seen.has(PRICE) || seen.has(CURRENCY)) {
    const proposed = priceOf(next);
    const priced = seen.has(PRICE) && proposed.filamentCostPerKg !== null;
    if (priced && seen.has(CURRENCY) && proposed.currency === null) {
      return refused(
        PRICE,
        `A price goes with its currency: set ${CURRENCY} to a currency code with it, or leave ${CURRENCY} out.`
      );
    }
    const change: Partial<Price> = {
      ...(seen.has(PRICE) ? { filamentCostPerKg: proposed.filamentCostPerKg } : {}),
      ...(seen.has(CURRENCY) ? { currency: proposed.currency } : {}),
    };
    const was = priceOf(current);
    const languages = facts.languages ?? browserLanguages();
    const ruled = withPriceRules(was, change, costCurrency(was.currency, languages));
    next[PRICE] = ruled.filamentCostPerKg;
    next[CURRENCY] = ruled.currency;
  }
  const changes = [...seen, ...APPEARANCE_SETTINGS.filter((path) => !seen.has(path))]
    .map((path) => ({ path, from: current[path], to: next[path] }))
    .filter((diff) => diff.from !== diff.to);
  if (changes.length === 0) {
    return refused(null, 'The settings already hold these values, so nothing would change.');
  }
  const halfUnitBins = facts.halfUnitBins ?? 0;
  if (
    next[HALF_GRID_SETTING] === false &&
    current[HALF_GRID_SETTING] === true &&
    halfUnitBins > 0
  ) {
    return refused(HALF_GRID_SETTING, halfUnitHold(halfUnitBins));
  }
  return { kind: 'preview', next, changes };
}
