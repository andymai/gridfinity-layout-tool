import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, START_IN_OPTIONS } from '@/core/store/settings.types';
import type { UserSettings } from '@/core/store/settings.types';
import { TAB_DEFINITIONS } from '@/shell/Modals/SettingsModal/tabDefinitions';
import type { SettingsTabId } from '@/shell/Modals/SettingsModal/types';
import { PRINT_SETTINGS_CONSTRAINTS } from '@/shared/printSettings';
import { LENGTH_UNITS } from '@/shared/utils/lengthUnit';
import { SPLIT_MODES } from '@/shared/utils/splitPositions';
import {
  APPEARANCE_SETTINGS,
  SETTINGS_CATALOG,
  SETTINGS_TABS,
  catalogEntry,
  catalogSettingOf,
  isPreviewable,
} from './appearanceChanges';
import type { AppearanceSetting, SettingsCatalogTab } from './appearanceChanges';

const HEADS = [...new Set(APPEARANCE_SETTINGS.map((path) => path.split('.')[0]))];
const TABS = join(__dirname, '../../shell/Modals/SettingsModal/tabs');

/**
 * Why a setting stays out of the catalog:
 * - `consent`: analytics, the server photo trace answer, product emails, and
 *   the export URL and its headers.
 * - `action`: a value that only an action in the dialog sets.
 * - `askAi`: Ask AI's own settings.
 * - `noControl`: no control in the Settings dialog sets it.
 * - `pending`: the dialog has a control for it, and a later task adds it to
 *   the catalog.
 */
type Exclusion = 'consent' | 'action' | 'askAi' | 'noControl' | 'pending';

/**
 * Typed over every key that the catalog leaves out, so a new `UserSettings`
 * key fails the type check here until it is classified.
 */
type HeadOf<P extends string> = P extends `${infer Head}.${string}` ? Head : P;
type CatalogHead = HeadOf<AppearanceSetting>;

const EXCLUDED: Record<Exclude<keyof UserSettings, CatalogHead>, Exclusion> = {
  defaultDrawerWidth: 'pending',
  defaultDrawerDepth: 'pending',
  defaultDrawerHeight: 'pending',
  defaultLayerHeight: 'pending',
  defaultPrintBedSize: 'pending',
  defaultPrintBedDepth: 'pending',
  defaultGridUnitMm: 'pending',
  defaultHeightUnitMm: 'action',
  defaultZoom: 'noControl',
  rememberPanelState: 'noControl',
  lastLeftPanelCollapsed: 'noControl',
  lastRightPanelCollapsed: 'noControl',
  lastStashCollapsed: 'noControl',
  stashMaxHeight: 'noControl',
  layoutManagerViewMode: 'noControl',
  designListViewMode: 'noControl',
  wallCutoutsLinked: 'noControl',
  handlesLinked: 'noControl',
  accentBandUnit: 'noControl',
  angledDividersEnabled: 'noControl',
  printViewSettings: 'noControl',
  stlSearchSites: 'pending',
  analyticsEnabled: 'consent',
  locale: 'pending',
  defaultCategories: 'pending',
  showBananaScale: 'noControl',
  showAssembledHeightBreakdown: 'noControl',
  showAskAi: 'askAi',
  baseplateFilamentColor: 'noControl',
  dismissedHints: 'noControl',
  savedColorPalettes: 'noControl',
  exportUrlEnabled: 'consent',
  exportUrl: 'consent',
  exportUrlHeaderName: 'consent',
  exportUrlHeaderValue: 'consent',
  exportFolderName: 'action',
};

/** `UserSettings` keys that DEFAULT_SETTINGS leaves out, because they are optional. */
const OPTIONAL_KEYS: readonly (keyof UserSettings)[] = ['defaultPrintBedDepth'];

const TAB_IDS_MATCH: [SettingsCatalogTab, SettingsTabId] extends [SettingsTabId, SettingsCatalogTab]
  ? true
  : false = true;

describe('the settings catalog', () => {
  it('classifies each setting: in the catalog, or left out with a reason', () => {
    const known = new Set<string>([...HEADS, ...Object.keys(EXCLUDED)]);
    const keys = [...Object.keys(DEFAULT_SETTINGS), ...OPTIONAL_KEYS];
    expect(keys.filter((key) => !known.has(key))).toEqual([]);
    expect(Object.keys(EXCLUDED).filter((key) => !keys.includes(key))).toEqual([]);
  });

  it('never both holds a setting and leaves it out', () => {
    expect(HEADS.filter((head) => Object.hasOwn(EXCLUDED, head))).toEqual([]);
  });

  it('reads each catalog path from the settings', () => {
    for (const path of APPEARANCE_SETTINGS) {
      expect(catalogSettingOf(DEFAULT_SETTINGS, path), path).not.toBeUndefined();
    }
  });

  it('takes each print setting within the bounds and steps of the Print tab', () => {
    const c = PRINT_SETTINGS_CONSTRAINTS;
    const bounds = (path: AppearanceSetting) => {
      const entry = catalogEntry(path);
      return entry.kind === 'number'
        ? { min: entry.min, max: entry.max, step: entry.step, nullable: entry.nullable ?? false }
        : null;
    };
    expect(bounds('printSettings.filamentCostPerKg')).toEqual({
      min: c.COST_MIN,
      max: c.COST_MAX,
      step: c.COST_STEP,
      nullable: true,
    });
    expect(bounds('printSettings.layerHeightMm')).toEqual({
      min: c.LAYER_HEIGHT_MIN,
      max: c.LAYER_HEIGHT_MAX,
      step: c.LAYER_HEIGHT_STEP,
      nullable: false,
    });
    expect(bounds('printSettings.infillPercent')).toEqual({
      min: c.INFILL_MIN,
      max: c.INFILL_MAX,
      step: c.INFILL_STEP,
      nullable: false,
    });
    expect(bounds('printSettings.nozzleSizeMm')).toEqual({
      min: c.NOZZLE_SIZE_MIN,
      max: c.NOZZLE_SIZE_MAX,
      step: c.NOZZLE_SIZE_STEP,
      nullable: false,
    });
    expect(catalogEntry('splitMode')).toMatchObject({ kind: 'enum', values: SPLIT_MODES });
    expect(catalogEntry('printSettings.currency')).toMatchObject({
      kind: 'string',
      nullable: true,
      format: 'currency',
    });
  });

  it('puts the print settings on the Print & material tab, under the labels of its controls', () => {
    const print = SETTINGS_CATALOG.filter((entry) => entry.tab === 'print');
    expect(Object.fromEntries(print.map((entry) => [entry.path, entry.label]))).toEqual({
      'printSettings.currency': 'settings.currency',
      'printSettings.filamentCostPerKg': 'settings.filamentCostPerKg',
      'printSettings.layerHeightMm': 'settings.printLayerHeight',
      'printSettings.infillPercent': 'settings.infillPercent',
      'printSettings.nozzleSizeMm': 'settings.nozzleSize',
      splitMode: 'splitMode.label',
    });
  });

  it('holds each setting once', () => {
    expect(new Set(APPEARANCE_SETTINGS).size).toBe(SETTINGS_CATALOG.length);
  });

  it('names a tab of the Settings dialog for each setting', () => {
    expect(TAB_IDS_MATCH).toBe(true);
    const tabs = new Set<string>(TAB_DEFINITIONS.map((tab) => tab.id));
    for (const entry of SETTINGS_CATALOG) expect(tabs.has(entry.tab)).toBe(true);
  });

  it('lists the tabs in the order of the Settings dialog', () => {
    expect(SETTINGS_TABS).toEqual(TAB_DEFINITIONS.map((tab) => tab.id));
  });

  it('holds the four appearance settings, previewable but for the density', () => {
    const appearance = SETTINGS_CATALOG.filter((entry) => entry.tab === 'appearance');
    expect(appearance.map((entry) => entry.path)).toEqual([
      'theme',
      'accentColor',
      'uiDensity',
      'previewBackground',
    ]);
    expect(appearance.filter((entry) => !isPreviewable(entry.path)).map((e) => e.path)).toEqual([
      'uiDensity',
    ]);
  });

  it('holds the General and Accessibility settings, each applied without a preview', () => {
    const outside = SETTINGS_CATALOG.filter(
      (entry) => entry.tab === 'general' || entry.tab === 'accessibility'
    );
    expect(outside.map((entry) => [entry.tab, entry.path])).toEqual([
      ['general', 'startIn'],
      ['general', 'measureUnit'],
      ['general', 'showUpdateSummaries'],
      ['accessibility', 'reduceMotion'],
      ['accessibility', 'highContrast'],
      ['accessibility', 'distinguishCategoriesByPattern'],
    ]);
    expect(outside.filter((entry) => isPreviewable(entry.path))).toEqual([]);
    expect(catalogEntry('measureUnit')).toMatchObject({ kind: 'enum', values: LENGTH_UNITS });
    expect(catalogEntry('startIn')).toMatchObject({ kind: 'enum', values: START_IN_OPTIONS });
  });

  it.each([
    ['general', 'GeneralTab/GeneralTab.tsx'],
    ['accessibility', 'AccessibilityTab/AccessibilityTab.tsx'],
  ])("labels each %s setting with the key of its own control's title", (tab, file) => {
    const source = readFileSync(join(TABS, file), 'utf8');
    const entries = SETTINGS_CATALOG.filter((entry) => entry.tab === tab);
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      expect(source).toContain(`title={t('${entry.label}')}`);
      expect(source).toContain(`'${entry.path}'`);
    }
  });

  it('shows no print setting before Apply', () => {
    const print = SETTINGS_CATALOG.filter((entry) => entry.tab === 'print');
    expect(print.filter((entry) => isPreviewable(entry.path))).toEqual([]);
  });
});
