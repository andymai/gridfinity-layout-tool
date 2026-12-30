/**
 * What the Help search lists: the help entries, and the settings of every page
 * and of the Settings window, taken from the lists that their own searches use.
 * Apart from `helpEntryAggregator`, which is on first paint; this file loads
 * with the Help window.
 */

import type { PLATE_CONTROL } from '@/features/baseplate/components/BaseplatePanel/plateControls';
import { PANEL_GROUPS } from '@/features/bin-designer/components/ParameterPanel/panelGroups';
import {
  DESIGNER_CONTROL_SEARCH,
  DESIGNER_OPTION_RECORDS,
} from '@/features/bin-designer/search/designerControlRegistry';
import { groupForControl } from '@/features/bin-designer/settingsManifest';
import type { Locale } from '@/i18n';
import { isSnowSeason } from '@/shared/components/preview/Snow/season';
import type { HelpEntry, HelpRoute } from '@/shared/help/helpEntry';
import { SETTINGS_REGISTRY } from '@/shell/Modals/SettingsModal/settingsRegistry';
import { getAllHelpEntries } from './helpEntryAggregator';
import searchWords from './searchWords.json';

const PAGE_LABEL: Readonly<Record<HelpRoute, string>> = {
  layout: 'toolSwitcher.layout',
  designer: 'toolSwitcher.binDesigner',
  baseplate: 'toolSwitcher.baseplateGenerator',
};

export const SETTINGS_SURFACE = 'settings:';

const TWINS: Readonly<Record<string, string>> = {
  'feature/grid-editor/print-bed-size': 'bed',
  'feature/bin-designer/print-bed-size': 'bed',
  'feature/baseplate/print-bed-size': 'bed',
  'opt-print-bed': 'bed',
  'feature/grid-editor/grid-unit': 'grid-unit',
  'opt-grid-unit': 'grid-unit',
  'feature/grid-editor/height-unit': 'height-unit',
  'opt-height-unit': 'height-unit',
  'feature/shell/half-bin-mode': 'half-grid',
  'opt-half-grid': 'half-grid',
};

const WORDS: Readonly<Partial<Record<string, Readonly<Record<Locale, string>>>>> = searchWords;

function binPlace(controlId: string): readonly string[] {
  const group = PANEL_GROUPS.find(({ id }) => id === groupForControl(controlId));
  return group ? [PAGE_LABEL.designer, group.labelKey] : [PAGE_LABEL.designer];
}

function designerEntries(known: ReadonlySet<string>): HelpEntry[] {
  const sections = DESIGNER_CONTROL_SEARCH.filter(({ titleKey }) => !known.has(titleKey)).map(
    ({ controlId, ...text }): HelpEntry => ({
      ...text,
      id: controlId,
      kind: 'feature',
      routes: ['designer'],
      place: binPlace(controlId),
      target: { surface: 'binDesigner', controlId },
    })
  );
  const options = DESIGNER_OPTION_RECORDS.map(
    ({ id, labelKey, section, target, keywords }): HelpEntry => ({
      id,
      kind: 'feature',
      titleKey: labelKey,
      descriptionKey: labelKey,
      words: keywords.join('|'),
      routes: ['designer'],
      place: binPlace(section),
      target: { surface: 'binDesigner', controlId: section, mark: target },
    })
  );
  return [...sections, ...options];
}

const PLATE_BASE = 'baseplate.sectionBase';
// Types only: the file of these ids brings the split planner with it.
type PlateControlId = (typeof PLATE_CONTROL)[keyof typeof PLATE_CONTROL];
const PLATE_SETTINGS: readonly (readonly [
  id: PlateControlId,
  titleKey: string,
  section?: string,
])[] = [
  ['bp-sync', 'baseplate.syncWithLayout', 'baseplate.sectionDimensions'],
  ['bp-size', 'baseplate.sectionDimensions'],
  ['bp-padding', 'baseplate.padding', 'baseplate.sectionDimensions'],
  ['bp-stack', 'baseplate.stackPrint.enable'],
  ['bp-connectors', 'baseplate.connectors.label', PLATE_BASE],
  ['bp-eco-plate', 'baseplate.ecoPlate', PLATE_BASE],
  ['bp-magnet-holes', 'baseplate.magnetHoles', PLATE_BASE],
  ['bp-solid-floor', 'baseplate.solidFloor', PLATE_BASE],
  ['bp-screws', 'baseplate.screwHoles.label', PLATE_BASE],
  ['bp-mount-magnets', 'baseplate.mountMagnets.label', PLATE_BASE],
  ['bp-corner-radius', 'baseplate.cornerRadius', PLATE_BASE],
];

const plateEntries = (): HelpEntry[] =>
  PLATE_SETTINGS.map(([controlId, titleKey, section]) => ({
    id: controlId,
    kind: 'feature',
    titleKey,
    descriptionKey: titleKey,
    routes: ['baseplate'],
    place: section ? [PAGE_LABEL.baseplate, section] : [PAGE_LABEL.baseplate],
    target: { surface: 'baseplate', controlId },
  }));

const settingsWindowEntries = (askAi: boolean): HelpEntry[] =>
  SETTINGS_REGISTRY.filter(({ needsAskAi }) => askAi || !needsAskAi).map(
    ({ id, tabId, labelKey, keywordsKey }) => ({
      id: `settings/${id}`,
      kind: 'feature',
      titleKey: labelKey,
      descriptionKey: labelKey,
      keywordsKey,
      place: ['settings.title', `settings.tabs.${tabId}`],
      target: { surface: `${SETTINGS_SURFACE}${tabId}`, controlId: id },
    })
  );

const CUTOUT_PROPERTIES = [
  PAGE_LABEL.designer,
  'binDesigner.interior.solid.title',
  'binDesigner.cutoutEditor.inspectorTitle',
];

const cutoutEntries = (desktop: boolean): HelpEntry[] =>
  [
    { id: 'place/center-in-bin', titleKey: 'binDesigner.cutouts.centerInBin', opens: desktop },
    { id: 'place/cut-depth', titleKey: 'binDesigner.cutouts.cutDepth', opens: true },
  ].map(({ id, titleKey, opens }): HelpEntry => {
    const entry = {
      id,
      titleKey,
      descriptionKey: titleKey,
      routes: ['designer'],
      place: CUTOUT_PROPERTIES,
    } as const;
    return opens
      ? { ...entry, kind: 'feature', target: { surface: 'binDesigner', controlId: 'bd-interior' } }
      : { ...entry, kind: 'tip' };
  });

/** Controls that no jump reaches, because they show with a selection or outside a panel. */
const PLACES: readonly (Omit<HelpEntry, 'kind' | 'descriptionKey'> & {
  readonly descriptionKey?: string;
})[] = [
  {
    id: 'place/compartment-sizes',
    titleKey: 'previewBar.compartmentSizes',
    routes: ['designer'],
    place: [PAGE_LABEL.designer, 'previewBar.viewTools', 'previewBar.display'],
  },
  {
    id: 'place/snow',
    titleKey: 'previewSnow.title',
    descriptionKey: 'previewSnow.turnOff',
    routes: ['designer'],
    place: [PAGE_LABEL.designer, 'previewBar.viewTools'],
  },
  {
    id: 'place/saved-designs',
    titleKey: 'binDesigner.savedDesigns',
    descriptionKey: 'help.place.savedDesigns',
    routes: ['designer'],
    place: [PAGE_LABEL.designer],
  },
  {
    id: 'place/import-design',
    titleKey: 'common.import',
    routes: ['designer'],
    place: [PAGE_LABEL.designer, 'binDesigner.savedDesigns'],
  },
  {
    id: 'place/import-layout',
    titleKey: 'common.import',
    routes: ['layout'],
    place: [PAGE_LABEL.layout, 'layouts.layouts'],
  },
  {
    id: 'place/bin-properties',
    titleKey: 'binDesigner.cutoutEditor.inspectorTitle',
    descriptionKey: 'help.place.binProperties',
    routes: ['layout'],
    place: [PAGE_LABEL.layout],
  },
  {
    id: 'place/rename',
    titleKey: 'common.rename',
    descriptionKey: 'help.place.rename',
    routes: ['layout'],
    place: [PAGE_LABEL.layout],
  },
];

const placeEntries = (): HelpEntry[] =>
  PLACES.filter(({ id }) => id !== 'place/snow' || isSnowSeason()).map((entry) => ({
    ...entry,
    kind: 'tip',
    descriptionKey: entry.descriptionKey ?? entry.titleKey,
  }));

export interface SettingEntryFacts {
  readonly page: HelpRoute;
  readonly locale: Locale;
  readonly askAi: boolean;
  /** Ask AI can show for this reader, also while its switch is off. */
  readonly askAiSetting: boolean;
  /** The labs switch of the sliding tray, whose section shows only while it is on. */
  readonly slideTray: boolean;
  readonly desktop: boolean;
}

function placeOf(entry: HelpEntry): readonly string[] | undefined {
  if (entry.place || entry.kind !== 'feature' || !entry.routes) return entry.place;
  const [page] = entry.routes;
  return page === 'designer' ? binPlace(entry.target.controlId) : [PAGE_LABEL[page]];
}

/** The entries of this page, and the settings of the others. */
export function settingEntries({
  page,
  locale,
  askAi,
  askAiSetting,
  slideTray,
  desktop,
}: SettingEntryFacts): HelpEntry[] {
  const help = getAllHelpEntries(undefined, askAi).filter(
    ({ kind, routes }) => kind === 'feature' || !routes || routes.includes(page)
  );
  const known = new Set(help.map(({ titleKey }) => titleKey));
  return [
    ...help,
    ...placeEntries(),
    ...cutoutEntries(desktop),
    ...designerEntries(known),
    ...plateEntries(),
    ...settingsWindowEntries(askAiSetting),
  ]
    .filter(({ id }) => slideTray || id !== 'bd-slide-tray')
    .filter(({ id }) => desktop || id !== 'opt-tool-set')
    .map((entry) => {
      const words = WORDS[entry.id];
      const more = [entry.words, words?.en, locale === 'en' ? undefined : words?.[locale]];
      return {
        ...entry,
        place: placeOf(entry),
        twin: TWINS[entry.id],
        words: more.filter(Boolean).join('|'),
      };
    });
}
