import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FEATURE_FLAGS } from '@/core/labs';
import type { FeatureId } from '@/core/labs';
import { DEFAULT_SETTINGS, START_IN_OPTIONS } from '@/core/store/settings.types';
import type { UserSettings } from '@/core/store/settings.types';
import { KERNEL_FEATURE_IDS } from '@/features/labs';
import { SUPPORTED_LOCALES } from '@/i18n/types';
import { TAB_DEFINITIONS } from '@/shell/Modals/SettingsModal/tabDefinitions';
import type { SettingsTabId } from '@/shell/Modals/SettingsModal/types';
import { PRINT_SETTINGS_CONSTRAINTS } from '@/shared/printSettings';
import { CATALOG_KEYS, catalogValues } from '@/shared/schema/settingsCatalog';
import { spaceMouseCatalogValues } from '@/shared/spacemouse/catalogSettings';
import {
  DEFAULT_SETTINGS as SPACE_MOUSE_DEFAULTS,
  SENSITIVITY_RANGE,
  SPEED_RANGE,
} from '@/shared/spacemouse/constants';
import { LENGTH_UNITS } from '@/shared/utils/lengthUnit';
import { SPLIT_MODES } from '@/shared/utils/splitPositions';
import {
  APPEARANCE_SETTINGS,
  CATALOG_PLACES,
  HALF_GRID_SETTING,
  LABS_SETTINGS,
  SETTINGS_CATALOG,
  SETTINGS_TABS,
  SPACE_MOUSE_SETTINGS,
  USER_SETTINGS_PATHS,
  catalogEntry,
  isLayoutDefault,
  isPreviewable,
  isSpaceMouseSetting,
  labsFeatureOf,
} from './appearanceChanges';
import type {
  AppearanceSetting,
  SettingsCatalogEntry,
  SettingsCatalogTab,
  UserSettingsPath,
} from './appearanceChanges';

const TABS = join(__dirname, '../../shell/Modals/SettingsModal/tabs');
const SPACE_MOUSE = join(__dirname, '../../shared/spacemouse');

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
type CatalogHead = HeadOf<UserSettingsPath>;

const EXCLUDED: Record<Exclude<keyof UserSettings, CatalogHead>, Exclusion> = {
  defaultHeightUnitMm: 'action',
  defaultZoom: 'noControl',
  rememberPanelState: 'noControl',
  lastLeftPanelCollapsed: 'noControl',
  lastRightPanelCollapsed: 'noControl',
  lastStashCollapsed: 'noControl',
  lastLayoutStripTab: 'noControl',
  stashMaxHeight: 'noControl',
  layoutManagerViewMode: 'noControl',
  designListViewMode: 'noControl',
  wallCutoutsLinked: 'noControl',
  handlesLinked: 'noControl',
  accentBandUnit: 'noControl',
  angledDividersEnabled: 'noControl',
  printViewSettings: 'noControl',
  analyticsEnabled: 'consent',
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
  labelSheets: 'noControl',
  extendLipColorAcrossSplits: 'noControl',
};

type CatalogFeature = Extract<
  (typeof SETTINGS_CATALOG)[number],
  { readonly kind: 'labsFeature' }
>['feature'];

/**
 * Typed over every Labs feature that the catalog leaves out, so a new entry
 * in `FEATURE_FLAGS` fails the type check here until it is classified.
 * - `reload`: the kernel switch takes effect only after a reload
 *   (`EngineSelector`), which the card can neither preview nor undo.
 * - `consent`: turning it on lets a photo leave the device, which is the
 *   reader's own choice to make in Labs.
 */
const LABS_EXCLUDED: Record<Exclude<FeatureId, CatalogFeature>, 'reload' | 'consent'> = {
  brepkit_kernel: 'reload',
  ai_trace: 'consent',
};

/** `UserSettings` keys that DEFAULT_SETTINGS leaves out, because they are optional. */
const OPTIONAL_KEYS: readonly (keyof UserSettings)[] = ['defaultPrintBedDepth'];

const TAB_IDS_MATCH: [SettingsCatalogTab, SettingsTabId] extends [SettingsTabId, SettingsCatalogTab]
  ? true
  : false = true;

describe('the settings catalog', () => {
  it('classifies each setting: in the catalog, or left out with a reason', () => {
    const known = new Set<string>([...CATALOG_KEYS, ...Object.keys(EXCLUDED)]);
    const keys = [...Object.keys(DEFAULT_SETTINGS), ...OPTIONAL_KEYS];
    expect(keys.filter((key) => !known.has(key))).toEqual([]);
    expect(Object.keys(EXCLUDED).filter((key) => !keys.includes(key))).toEqual([]);
  });

  it('classifies each Labs feature: in the catalog as labs.<id>, or left out with a reason', () => {
    const ids: readonly string[] = FEATURE_FLAGS.map((flag) => flag.id);
    const held = LABS_SETTINGS.map(labsFeatureOf);
    const known = new Set<string>([...held, ...Object.keys(LABS_EXCLUDED)]);
    expect(ids.filter((id) => !known.has(id))).toEqual([]);
    expect([...known].filter((id) => !ids.includes(id))).toEqual([]);
    expect(held.filter((id) => Object.hasOwn(LABS_EXCLUDED, id))).toEqual([]);
    expect(LABS_SETTINGS.filter((path, i) => path !== `labs.${held[i]}`)).toEqual([]);
    expect(LABS_SETTINGS).not.toContain('labs.brepkit_kernel');
  });

  it('holds the Labs switches on the Labs tab, applied without a preview', () => {
    const labs = SETTINGS_CATALOG.filter((entry) => entry.tab === 'labs');
    expect(labs.map((entry) => entry.path)).toEqual([
      'labs.show_generation_perf',
      'labs.sliding_tray',
      'labs.places',
    ]);
    expect(labs.every((entry) => entry.kind === 'labsFeature' && !entry.previewable)).toBe(true);
    const held = new Set<string>(LABS_SETTINGS.map(labsFeatureOf));
    expect(KERNEL_FEATURE_IDS.filter((id) => held.has(id))).toEqual([]);
  });

  it('never both holds a setting and leaves it out', () => {
    expect(CATALOG_KEYS.filter((key) => Object.hasOwn(EXCLUDED, key))).toEqual([]);
  });

  it('reads each catalog path from the settings, but for one that null clears', () => {
    const values = catalogValues(
      DEFAULT_SETTINGS,
      spaceMouseCatalogValues({ enabled: false, settings: SPACE_MOUSE_DEFAULTS })
    );
    for (const path of [...USER_SETTINGS_PATHS, ...SPACE_MOUSE_SETTINGS]) {
      const entry = catalogEntry(path);
      if (entry.kind === 'number' && entry.unset !== undefined) continue;
      expect(values[path], path).not.toBeUndefined();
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
      'printSettings.maxPrintHeightMm': 'baseplate.maxPrintHeight',
      splitMode: 'splitMode.label',
    });
  });

  it('holds each setting once', () => {
    expect(new Set(APPEARANCE_SETTINGS).size).toBe(SETTINGS_CATALOG.length);
  });

  it('names a tab of the Settings dialog for each setting but half-grid mode, which the layout sidebar holds', () => {
    expect(TAB_IDS_MATCH).toBe(true);
    const tabs = new Set<string>(TAB_DEFINITIONS.map((tab) => tab.id));
    for (const entry of SETTINGS_CATALOG) {
      expect(tabs.has(entry.tab)).toBe(entry.path !== HALF_GRID_SETTING);
    }
    expect(catalogEntry(HALF_GRID_SETTING)).toMatchObject({
      kind: 'halfGridMode',
      tab: 'layout',
      label: 'sidebar.halfBinMode',
      previewable: false,
    });
    expect(CATALOG_PLACES).toEqual([...SETTINGS_TABS, 'layout']);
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
      (entry) =>
        entry.tab !== 'appearance' &&
        entry.tab !== 'defaults' &&
        entry.tab !== 'print' &&
        entry.tab !== 'labs' &&
        entry.tab !== 'layout'
    );
    expect(outside.map((entry) => [entry.tab, entry.path])).toEqual([
      ['general', 'startIn'],
      ['general', 'locale'],
      ['general', 'measureUnit'],
      ['general', 'showUpdateSummaries'],
      ['general', 'spaceMouse.enabled'],
      ['general', 'spaceMouse.sensitivity'],
      ['general', 'spaceMouse.translateSpeed'],
      ['general', 'spaceMouse.rotateSpeed'],
      ['general', 'spaceMouse.invert.panX'],
      ['general', 'spaceMouse.invert.panY'],
      ['general', 'spaceMouse.invert.zoom'],
      ['general', 'spaceMouse.invert.orbitH'],
      ['general', 'spaceMouse.invert.orbitV'],
      ['accessibility', 'reduceMotion'],
      ['accessibility', 'highContrast'],
      ['accessibility', 'distinguishCategoriesByPattern'],
    ]);
    expect(outside.filter((entry) => isPreviewable(entry.path))).toEqual([]);
    expect(catalogEntry('measureUnit')).toMatchObject({ kind: 'enum', values: LENGTH_UNITS });
    expect(catalogEntry('startIn')).toMatchObject({ kind: 'enum', values: START_IN_OPTIONS });
  });

  it('takes each supported locale, or auto, for the language', () => {
    expect(catalogEntry('locale')).toMatchObject({
      kind: 'enum',
      values: ['auto', ...SUPPORTED_LOCALES.map((info) => info.code)],
      label: 'settings.language',
      previewable: false,
      valueNames: Object.fromEntries(SUPPORTED_LOCALES.map((info) => [info.code, info.nativeName])),
    });
  });

  it.each([
    ['general', 'GeneralTab/GeneralTab.tsx'],
    ['accessibility', 'AccessibilityTab/AccessibilityTab.tsx'],
  ])("labels each %s setting with the key of its own control's title", (tab, file) => {
    const source = readFileSync(join(TABS, file), 'utf8');
    const entries = SETTINGS_CATALOG.flatMap((entry) =>
      entry.tab === tab && entry.kind !== 'labsFeature' && !isSpaceMouseSetting(entry.path)
        ? [entry]
        : []
    );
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

  it('holds the new-layout defaults with the bounds of the Defaults tab, none previewable', () => {
    const defaults = SETTINGS_CATALOG.filter((entry) => entry.tab === 'defaults');
    expect(
      defaults.map((entry) => [entry.path, entry.kind === 'number' && [entry.min, entry.max]])
    ).toEqual([
      ['defaultDrawerWidth', [0.5, 50]],
      ['defaultDrawerDepth', [0.5, 50]],
      ['defaultDrawerHeight', [2, 50]],
      ['defaultLayerHeight', [2, 50]],
      ['defaultGridUnitMm', [20, 60]],
      ['defaultPrintBedSize', [42, 3000]],
      ['defaultPrintBedDepth', [42, 3000]],
    ]);
    for (const entry of defaults) {
      expect(isPreviewable(entry.path)).toBe(false);
      expect(isLayoutDefault(entry.path)).toBe(true);
    }
    expect(isLayoutDefault('theme')).toBe(false);
  });

  it('lets null clear only the print bed depth, which makes the bed square', () => {
    expect(
      SETTINGS_CATALOG.filter(
        (entry: SettingsCatalogEntry) => entry.kind === 'number' && entry.unset !== undefined
      ).map((entry) => entry.path)
    ).toEqual(['defaultPrintBedDepth']);
  });

  it('labels each default with the key of its own control on the Defaults tab', () => {
    const labels = Object.fromEntries(
      SETTINGS_CATALOG.filter((entry) => entry.tab === 'defaults').map((entry) => [
        entry.path,
        entry.label,
      ])
    );
    expect(labels).toEqual({
      defaultDrawerWidth: 'common.width',
      defaultDrawerDepth: 'common.depth',
      defaultDrawerHeight: 'common.height',
      defaultLayerHeight: 'settings.defaultLayerHeight',
      defaultGridUnitMm: 'settings.defaultGridUnit',
      defaultPrintBedSize: 'printBedInput.widthAriaLabel',
      defaultPrintBedDepth: 'printBedInput.depthAriaLabel',
    });
  });
});

describe('the SpaceMouse settings in the catalog', () => {
  const entries = (SETTINGS_CATALOG as readonly SettingsCatalogEntry[]).flatMap((entry) =>
    entry.kind !== 'labsFeature' && isSpaceMouseSetting(entry.path) ? [entry] : []
  );
  const controls = [
    readFileSync(join(TABS, 'GeneralTab/GeneralTab.tsx'), 'utf8'),
    readFileSync(join(SPACE_MOUSE, 'components/SpaceMouseSettings/SpaceMouseSettings.tsx'), 'utf8'),
  ].join('\n');

  it('holds each durable value of the SpaceMouse store, under its General section', () => {
    const durable = spaceMouseCatalogValues({ enabled: false, settings: SPACE_MOUSE_DEFAULTS });
    expect(entries.map((entry) => entry.path)).toEqual(Object.keys(durable));
    expect(SPACE_MOUSE_SETTINGS).toEqual(Object.keys(durable));
    for (const entry of entries) {
      expect(entry).toMatchObject({ tab: 'general', previewable: false });
      expect(entry.within?.[0]).toBe('settings.spacemouse');
    }
    expect(
      SPACE_MOUSE_SETTINGS.length + USER_SETTINGS_PATHS.length + LABS_SETTINGS.length + 1
    ).toBe(SETTINGS_CATALOG.length);
    expect(USER_SETTINGS_PATHS).not.toContain(HALF_GRID_SETTING);
  });

  it('takes the bounds of the sliders', () => {
    expect(catalogEntry('spaceMouse.sensitivity')).toMatchObject({
      kind: 'number',
      ...SENSITIVITY_RANGE,
    });
    expect(SENSITIVITY_RANGE).toMatchObject({ min: 0.1, max: 5 });
    for (const path of ['spaceMouse.translateSpeed', 'spaceMouse.rotateSpeed'] as const) {
      expect(catalogEntry(path)).toMatchObject({ kind: 'number', ...SPEED_RANGE });
    }
    expect(SPEED_RANGE).toMatchObject({ min: 0, max: 3 });
    expect(entries.filter((entry) => entry.kind === 'boolean').map((e) => e.path)).toEqual([
      'spaceMouse.enabled',
      'spaceMouse.invert.panX',
      'spaceMouse.invert.panY',
      'spaceMouse.invert.zoom',
      'spaceMouse.invert.orbitH',
      'spaceMouse.invert.orbitV',
    ]);
  });

  it('labels each setting, and its headings, with the keys of its own control', () => {
    for (const entry of entries) {
      for (const key of [...(entry.within ?? []), entry.label]) {
        expect(controls).toContain(`t('${key}')`);
      }
    }
  });
});
