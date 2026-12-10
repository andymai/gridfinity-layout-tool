import type { SettingsTabId } from './types';

/**
 * A searchable settings section. `id` must match the DOM `id` of the section's
 * anchor element so search results can scroll it into view. That anchor is
 * usually a `<SettingSection id=...>`, but any element with a matching `id`
 * works too (e.g. AccountTab's wrapper `<div id="account">`).
 */
export interface SettingsRegistryEntry {
  id: string;
  tabId: SettingsTabId;
  /** i18n key for the section's display label (its title). */
  labelKey: string;
  /**
   * i18n key for a comma-separated list of extra search terms (synonyms users
   * might type that don't appear in the label). Optional.
   */
  keywordsKey?: string;
  /** The section shows only while Ask AI can show for this reader, and search lists it only then. */
  needsAskAi?: boolean;
}

/**
 * Flat index of every searchable settings section, grouped conceptually by tab.
 * Keep `id` values in sync with the `<SettingSection id=...>` anchors.
 */
export const SETTINGS_REGISTRY: SettingsRegistryEntry[] = [
  // General
  {
    id: 'start-in',
    tabId: 'general',
    labelKey: 'settings.general.startIn',
    keywordsKey: 'settings.search.keywords.startIn',
  },
  {
    id: 'language',
    tabId: 'general',
    labelKey: 'settings.language',
    keywordsKey: 'settings.search.keywords.language',
  },
  {
    id: 'measure-unit',
    tabId: 'general',
    labelKey: 'settings.measureUnit',
    keywordsKey: 'settings.search.keywords.measureUnit',
  },
  {
    id: 'update-summaries',
    tabId: 'general',
    labelKey: 'settings.general.showUpdateSummaries',
    keywordsKey: 'settings.search.keywords.updateSummaries',
  },
  {
    id: 'ask-ai',
    tabId: 'general',
    labelKey: 'settings.askAi.show',
    keywordsKey: 'settings.search.keywords.askAi',
    needsAskAi: true,
  },
  {
    id: 'install-app',
    tabId: 'general',
    labelKey: 'settings.general.installApp',
    keywordsKey: 'settings.search.keywords.installApp',
  },
  {
    id: 'spacemouse',
    tabId: 'general',
    labelKey: 'settings.spacemouse',
    keywordsKey: 'settings.search.keywords.spacemouse',
  },
  // Appearance
  {
    id: 'theme',
    tabId: 'appearance',
    labelKey: 'settings.theme',
    keywordsKey: 'settings.search.keywords.theme',
  },
  { id: 'accent', tabId: 'appearance', labelKey: 'settings.accentColor' },
  { id: 'density', tabId: 'appearance', labelKey: 'settings.uiDensity' },
  {
    id: 'preview-background',
    tabId: 'appearance',
    labelKey: 'settings.previewBackground',
    keywordsKey: 'settings.search.keywords.previewBackground',
  },
  // Accessibility
  {
    id: 'motion',
    tabId: 'accessibility',
    labelKey: 'settings.reduceMotion',
    keywordsKey: 'settings.search.keywords.motion',
  },
  {
    id: 'high-contrast',
    tabId: 'accessibility',
    labelKey: 'settings.highContrast',
    keywordsKey: 'settings.search.keywords.highContrast',
  },
  {
    id: 'category-patterns',
    tabId: 'accessibility',
    labelKey: 'settings.categoryPatterns',
    keywordsKey: 'settings.search.keywords.categoryPatterns',
  },
  // Layout Defaults
  {
    id: 'layout-dimensions',
    tabId: 'defaults',
    labelKey: 'settings.defaultPreferences',
    keywordsKey: 'settings.search.keywords.layout',
  },
  // Print & Material
  {
    id: 'print-estimates',
    tabId: 'print',
    labelKey: 'settings.printEstimates',
    keywordsKey: 'settings.search.keywords.print',
  },
  {
    id: 'print-splitting',
    tabId: 'print',
    labelKey: 'settings.splitting',
    keywordsKey: 'settings.search.keywords.splitting',
  },
  // Categories & Bins
  { id: 'default-categories', tabId: 'categories', labelKey: 'settings.defaultCategories' },
  { id: 'bin-defaults', tabId: 'categories', labelKey: 'settings.binDefaults.title' },
  // Account
  {
    id: 'account',
    tabId: 'account',
    labelKey: 'settings.tabs.account',
    keywordsKey: 'settings.search.keywords.account',
  },
  // Privacy
  {
    id: 'privacy-analytics',
    tabId: 'privacy',
    labelKey: 'settings.privacy',
    keywordsKey: 'settings.search.keywords.privacy',
  },
  { id: 'storage-status', tabId: 'storage', labelKey: 'settings.storage.status' },
  {
    id: 'storage-danger',
    tabId: 'storage',
    labelKey: 'settings.storage.dangerZone',
    keywordsKey: 'settings.search.keywords.storageDanger',
  },
  {
    id: 'export-destination',
    tabId: 'exports',
    labelKey: 'settings.exportDestination',
    keywordsKey: 'settings.search.keywords.exportDestination',
  },
  // Integrations
  {
    id: 'stl-search',
    tabId: 'integrations',
    labelKey: 'settings.stlSearch',
    keywordsKey: 'settings.search.keywords.stl',
  },
  // Labs
  {
    id: 'labs',
    tabId: 'labs',
    labelKey: 'settings.labs',
    keywordsKey: 'settings.search.keywords.labs',
  },
];
