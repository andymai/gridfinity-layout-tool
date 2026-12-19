import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import {
  APPEARANCE_SETTINGS,
  HALF_GRID_SETTING,
  LABS_SETTINGS,
  SPACE_MOUSE_SETTINGS,
  USER_SETTINGS_PATHS,
  labsFeatureOf,
} from '@/agent/contract';
import type {
  LabsSetting,
  ProposeAppearanceChangesData,
  SpaceMouseCatalogValues,
} from '@/agent/contract';
import { prepareAppearanceChanges } from '@/agent/changes/appearanceChanges';
import type {
  AppearanceSettings,
  DeviceFacts,
  PreparedAppearance,
} from '@/agent/changes/appearanceChanges';
import type { SettingDiff } from '@/agent/changes/settingsPatch';
import type { LabsPreferences } from '@/core/labs';
import { isErr, ok } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import {
  adoptSavedSyncedSettings,
  useHalfGridModeStore,
  useLabsStore,
  useLayoutStore,
  useSettingsStore,
} from '@/core/store';
import { resolveFeatureEnabled } from '@/core/store/labs';
import type { UserSettings } from '@/core/store/settings.types';
import { switchLiveLocale } from '@/i18n';
import { markFeatureUsed } from '@/shared/analytics/posthog';
import { setAppearancePreview } from '@/shared/hooks/appearancePreview';
import { getFractionalBinIds } from '@/shared/utils/halfGridConstraints';
import { catalogPatch, catalogValues } from '@/shared/schema/settingsCatalog';
import { readSpaceMouseCatalog, writeSpaceMouseCatalog } from '@/shared/spacemouse/catalogSettings';
import { useSpaceMouseStore } from '@/shared/spacemouse/settingsStore';
import { registerChangeOwner } from '../adapter';

/** What an appearance change carries to the card and to Apply. */
export interface AppearanceCallData {
  readonly tool: 'appearance';
  /** The model's own input, which Apply runs again on the settings as they are then. */
  readonly input: unknown;
  readonly changes: readonly SettingDiff[];
}

export const isAppearanceCall = (call: PreparedCall): boolean =>
  (call.data as { tool?: unknown } | null)?.tool === 'appearance';

export const catalogSettings = (
  settings: UserSettings,
  spaceMouse: SpaceMouseCatalogValues,
  labs: LabsPreferences,
  halfGridMode: boolean
): AppearanceSettings => ({
  ...catalogValues(settings, spaceMouse),
  ...(Object.fromEntries(
    LABS_SETTINGS.map((path) => [path, resolveFeatureEnabled(labs, labsFeatureOf(path))])
  ) as Record<LabsSetting, boolean>),
  [HALF_GRID_SETTING]: halfGridMode,
});

const saved = (): AppearanceSettings =>
  catalogSettings(
    useSettingsStore.getState().settings,
    readSpaceMouseCatalog(),
    useLabsStore.getState().preferences,
    useHalfGridModeStore.getState().halfGridMode
  );

const halfUnitBins = (): number =>
  getFractionalBinIds(useLayoutStore.getState().layout.bins).length;

const facts = (): DeviceFacts => ({ halfUnitBins: halfUnitBins() });

const factsKey = (): string =>
  `${halfUnitBins()}:${String(useHalfGridModeStore.getState().halfGridMode)}`;

/** Calls `onChange` when a fact outside the settings that can refuse a card changes. */
export function watchAppearanceFacts(onChange: () => void): () => void {
  let last = factsKey();
  const check = (): void => {
    const now = factsKey();
    if (now === last) return;
    last = now;
    onChange();
  };
  const stopBins = useLayoutStore.subscribe((state, before) => {
    if (state.layout.bins !== before.layout.bins) check();
  });
  const stopMode = useHalfGridModeStore.subscribe(check);
  return () => {
    stopBins();
    stopMode();
  };
}

const summaryOf = (input: unknown): string => {
  const summary = (input as { summary?: unknown } | null)?.summary;
  return typeof summary === 'string' ? summary : '';
};

/** Runs proposed appearance changes on the saved settings, for the card. */
export function prepareAppearanceCall(call: BrowserCall): PreparedCall {
  const data: AppearanceCallData = { tool: 'appearance', input: call.input, changes: [] };
  const base = {
    id: call.id,
    kind: 'change' as const,
    title: summaryOf(call.input),
    preview: null,
    data,
    unavailable: false,
  };
  const prepared = prepareAppearanceChanges(saved(), call.input, facts());
  // The app refused the changes, so the reader has nothing to decide: they go back at once.
  if (prepared.kind === 'refused') return { ...base, settled: prepared.data };
  return { ...base, data: { ...data, changes: prepared.changes } };
}

/** The changes run again on the saved settings as they are now, so a hand edit since is in them. */
export function currentAppearanceChange(call: PreparedCall): PreparedAppearance | null {
  const data = call.data as AppearanceCallData | null;
  return data === null ? null : prepareAppearanceChanges(saved(), data.input, facts());
}

// Cards whose preview a hand edit ended, by call id: a new copy of the call must not show it again.
const handEdited = new Set<string>();

/** Ends the preview of a card for good, so the settings that the reader picked stay on screen. */
export function endAppearancePreview(call: PreparedCall): void {
  handEdited.add(call.id);
  setAppearancePreview(null);
}

/** Shows the changes over the saved settings until `setAppearancePreview(null)`. */
export function showAppearancePreview(call: PreparedCall): void {
  const prepared = currentAppearanceChange(call);
  if (prepared?.kind !== 'preview' || handEdited.has(call.id)) {
    setAppearancePreview(null);
    return;
  }
  const moved = new Set(prepared.changes.map((change) => change.path));
  setAppearancePreview(
    Object.fromEntries(
      USER_SETTINGS_PATHS.filter((key) => moved.has(key)).map((key) => [key, prepared.next[key]])
    )
  );
}

function write(values: AppearanceSettings): Result<void, StorageError> {
  const current = saved();
  const results: Result<void, StorageError>[] = [];
  const mouse = Object.fromEntries(
    SPACE_MOUSE_SETTINGS.filter((key) => current[key] !== values[key]).map((key) => [
      key,
      values[key],
    ])
  );
  if (Object.keys(mouse).length > 0) results.push(writeSpaceMouseCatalog(mouse));
  // Taken before the switch, so the locale stays in the write whose save result Apply reports.
  const updates = catalogPatch(useSettingsStore.getState().settings, values);
  // setLocale stores the locale that it resolves, which would replace an `auto` written before it.
  if (updates.locale !== undefined) switchLiveLocale(updates.locale);
  if (Object.keys(updates).length > 0) {
    results.push(useSettingsStore.getState().updateSettings(updates));
  }
  const labs = useLabsStore.getState();
  for (const path of LABS_SETTINGS) {
    if (current[path] === values[path]) continue;
    const feature = labsFeatureOf(path);
    results.push(values[path] ? labs.enableFeature(feature) : labs.disableFeature(feature));
  }
  // Apply prepared the change again in this tick, so no bin has a half-unit size or place when
  // the mode turns off. The set, unlike the sidebar's toggle, returns the save result.
  if (current[HALF_GRID_SETTING] !== values[HALF_GRID_SETTING]) {
    const on = values[HALF_GRID_SETTING] === true;
    results.push(useHalfGridModeStore.getState().setHalfGridMode(on));
    if (on) markFeatureUsed('half_bins');
  }
  return results.find(isErr) ?? ok(undefined);
}

// The settings before and after each applied card, in this page only: a reload clears its Undo.
const steps = new Map<
  string,
  { readonly from: AppearanceSettings; readonly to: AppearanceSettings }
>();

const same = (a: AppearanceSettings, b: AppearanceSettings): boolean =>
  APPEARANCE_SETTINGS.every((key) => a[key] === b[key]);

const undoable = (step: {
  readonly from: AppearanceSettings;
  readonly to: AppearanceSettings;
}): boolean =>
  same(saved(), step.to) &&
  !(
    step.from[HALF_GRID_SETTING] === false &&
    step.to[HALF_GRID_SETTING] === true &&
    halfUnitBins() > 0
  );

/**
 * Applies appearance changes that the reader approved. The changes run again
 * on the saved settings as they are now. These settings sit outside the
 * app's undo history, so the card's own Undo takes them back.
 */
export function applyAppearanceCall(call: PreparedCall): ProposeAppearanceChangesData {
  // Before the changes run: a write spreads the whole printSettings object, so
  // one built on this tab's older copy would undo another tab's edit to it.
  adoptSavedSyncedSettings();
  const prepared = currentAppearanceChange(call);
  if (prepared === null) {
    return { outcome: 'refused', path: null, reason: 'The changes are malformed.' };
  }
  if (prepared.kind === 'refused') return prepared.data;
  const from = saved();
  const stored = write(prepared.next);
  steps.set(call.id, { from, to: prepared.next });
  // The store holds the new values even when the browser refuses to save them.
  return isErr(stored) ? { outcome: 'applied', unsaved: true } : { outcome: 'applied' };
}

registerChangeOwner('appearance', {
  subscribe: (listener) => {
    const stopSettings = useSettingsStore.subscribe(listener);
    const stopSpaceMouse = useSpaceMouseStore.subscribe(listener);
    const stopLabs = useLabsStore.subscribe(listener);
    const stopHalfGrid = useHalfGridModeStore.subscribe(listener);
    const stopLayout = useLayoutStore.subscribe(listener);
    return () => {
      stopSettings();
      stopSpaceMouse();
      stopLabs();
      stopHalfGrid();
      stopLayout();
    };
  },
  build: () => null,
  buildError: () => null,
  // Only while the settings still hold what the card wrote: a later edit owns them then.
  canUndo: (callId) => {
    const step = steps.get(callId);
    return step !== undefined && undoable(step);
  },
  undo: (callId) => {
    adoptSavedSyncedSettings();
    const step = steps.get(callId);
    if (step === undefined || !undoable(step)) return;
    write(step.from);
    steps.delete(callId);
  },
});
