/**
 * Command registry for the command palette.
 *
 * Commands are defined separately from their handlers to allow
 * the registry to be built at runtime with access to stores and actions.
 */

import type { CommandCategory } from './types';
import { SHORTCUTS } from '@/core/constants';
import { formatShortcutKeys } from '@/shared/utils/shortcutKeys';

/** Category labels (i18n keys) */
export const CATEGORY_LABELS: Record<CommandCategory, string> = {
  navigation: 'commandPalette.category.navigation',
  edit: 'commandPalette.category.edit',
  layers: 'commandPalette.category.layers',
  view: 'commandPalette.category.view',
  preview: 'commandPalette.category.preview',
  bins: 'commandPalette.category.bins',
  tools: 'commandPalette.category.tools',
  export: 'commandPalette.category.export',
};

/** Category display order */
export const CATEGORY_ORDER: CommandCategory[] = [
  'navigation',
  'edit',
  'layers',
  'view',
  'preview',
  'bins',
  'tools',
  'export',
];

/**
 * Command definition (without action, which is wired up at runtime).
 * This allows the registry to be type-safe while actions are provided by the component.
 */
export interface CommandDefinition {
  id: string;
  labelKey: string;
  category: CommandCategory;
  shortcut?: {
    keys: string | string[];
    modifier?: boolean;
    shift?: boolean;
  };
  keywords?: string[];
  /** The row leaves the list while its action is null: the feature behind it is off. */
  hideWhenUnavailable?: boolean;
}

/**
 * Static command definitions.
 * Actions are wired up in the CommandPalette component where stores are available.
 */
export const COMMAND_DEFINITIONS: CommandDefinition[] = [
  {
    id: 'open-layout-manager',
    labelKey: 'commandPalette.openLayoutManager',
    category: 'navigation',
    shortcut: { keys: formatShortcutKeys(SHORTCUTS.LAYOUT_MANAGER), modifier: true },
    keywords: ['layouts', 'switch', 'browse'],
  },
  {
    id: 'open-baseplate-library',
    labelKey: 'commandPalette.openBaseplateLibrary',
    category: 'navigation',
    keywords: ['baseplate', 'baseplates', 'library', 'grid', 'designs'],
  },
  {
    id: 'open-settings',
    labelKey: 'commandPalette.openSettings',
    category: 'navigation',
    keywords: ['preferences', 'options', 'configure'],
  },
  {
    id: 'switch-to-designer',
    labelKey: 'commandPalette.switchToDesigner',
    category: 'navigation',
    shortcut: { keys: formatShortcutKeys(SHORTCUTS.TOOL_SWITCH), shift: true },
    keywords: ['designer', 'bin', 'cad', 'stl', '3d'],
  },
  {
    id: 'view-supporters',
    labelKey: 'commandPalette.viewSupporters',
    category: 'navigation',
    keywords: ['supporters', 'donate', 'kofi', 'ko-fi', 'thanks', 'sponsor', 'support'],
  },
  {
    id: 'open-whats-new',
    labelKey: 'commandPalette.openWhatsNew',
    category: 'navigation',
    keywords: ['changelog', 'updates', 'release', 'notes', 'new', 'recent', 'changes'],
  },
  {
    id: 'open-bin-examples',
    labelKey: 'commandPalette.openBinExamples',
    category: 'navigation',
    keywords: ['examples', 'inspiration', 'templates', 'bin', 'designs'],
  },
  {
    id: 'scan-tool',
    labelKey: 'commandPalette.scanTool',
    category: 'navigation',
    keywords: ['scan', 'trace', 'photo', 'picture', 'camera', 'phone', 'outline', 'cutout'],
  },
  {
    id: 'open-help',
    labelKey: 'commandPalette.openHelp',
    category: 'navigation',
    shortcut: { keys: formatShortcutKeys(SHORTCUTS.HELP) },
    keywords: ['shortcuts', 'keyboard', 'documentation'],
  },
  {
    id: 'ask-ai',
    labelKey: 'askAi.title',
    category: 'navigation',
    shortcut: { keys: SHORTCUTS.ASK_AI.toUpperCase(), modifier: true },
    keywords: ['assistant', 'chat', 'question'],
    hideWhenUnavailable: true,
  },
  {
    id: 'open-print',
    labelKey: 'commandPalette.openPrint',
    category: 'navigation',
    keywords: ['export', 'pdf'],
  },
  {
    id: 'send-feedback',
    labelKey: 'commandPalette.sendFeedback',
    category: 'navigation',
    keywords: ['feedback', 'report', 'bug', 'suggestion', 'contact', 'feature'],
  },

  {
    id: 'undo',
    labelKey: 'common.undo',
    category: 'edit',
    shortcut: { keys: formatShortcutKeys(SHORTCUTS.UNDO), modifier: true },
  },
  {
    id: 'redo',
    labelKey: 'commandPalette.redo',
    category: 'edit',
    shortcut: { keys: formatShortcutKeys(SHORTCUTS.REDO), modifier: true },
  },
  {
    id: 'delete-selected',
    labelKey: 'commandPalette.deleteSelected',
    category: 'edit',
    shortcut: { keys: formatShortcutKeys(SHORTCUTS.DELETE) },
    keywords: ['remove', 'trash'],
  },
  {
    id: 'duplicate-selected',
    labelKey: 'commandPalette.duplicateSelected',
    category: 'edit',
    shortcut: { keys: formatShortcutKeys(SHORTCUTS.DUPLICATE), modifier: true },
    keywords: ['copy', 'clone'],
  },
  {
    id: 'rotate-bin',
    labelKey: 'commandPalette.rotateBin',
    category: 'edit',
    shortcut: { keys: formatShortcutKeys(SHORTCUTS.ROTATE) },
    keywords: ['flip', 'turn', 'swap'],
  },
  {
    id: 'quick-label',
    labelKey: 'commandPalette.quickLabel',
    category: 'edit',
    shortcut: { keys: formatShortcutKeys(SHORTCUTS.QUICK_LABEL) },
    keywords: ['name', 'rename', 'text'],
  },
  {
    id: 'clear-selection',
    labelKey: 'commandPalette.clearSelection',
    category: 'edit',
    shortcut: { keys: formatShortcutKeys(SHORTCUTS.ESCAPE) },
    keywords: ['deselect', 'none'],
  },
  {
    id: 'align-left',
    labelKey: 'commandPalette.alignLeft',
    category: 'edit',
    keywords: ['align', 'left', 'edge'],
  },
  {
    id: 'align-right',
    labelKey: 'commandPalette.alignRight',
    category: 'edit',
    keywords: ['align', 'right', 'edge'],
  },
  {
    id: 'align-top',
    labelKey: 'commandPalette.alignTop',
    category: 'edit',
    keywords: ['align', 'top', 'edge'],
  },
  {
    id: 'align-bottom',
    labelKey: 'commandPalette.alignBottom',
    category: 'edit',
    keywords: ['align', 'bottom', 'edge'],
  },
  {
    id: 'rotate-all',
    labelKey: 'commandPalette.rotateAll',
    category: 'edit',
    keywords: ['flip', 'turn', 'swap', 'all', 'rotate'],
  },
  {
    id: 'match-height',
    labelKey: 'commandPalette.matchHeight',
    category: 'edit',
    keywords: ['height', 'equalize', 'normalize', 'tallest'],
  },
  {
    id: 'expand-to-fit',
    labelKey: 'commandPalette.expandToFit',
    category: 'edit',
    keywords: ['expand', 'fit', 'fill', 'grow', 'stretch', 'gap', 'overhang'],
  },
  {
    id: 'extend-edge-bins',
    labelKey: 'commandPalette.extendEdgeBins',
    category: 'edit',
    keywords: ['extend', 'margin', 'padding', 'edge', 'drawer', 'fill', 'overhang'],
  },

  {
    id: 'add-layer',
    labelKey: 'commandPalette.addLayer',
    category: 'layers',
    keywords: ['new', 'create'],
  },
  {
    id: 'layer-up',
    labelKey: 'commandPalette.layerUp',
    category: 'layers',
    shortcut: { keys: formatShortcutKeys(SHORTCUTS.LAYER_UP) },
    keywords: ['next', 'above'],
  },
  {
    id: 'layer-down',
    labelKey: 'commandPalette.layerDown',
    category: 'layers',
    shortcut: { keys: formatShortcutKeys(SHORTCUTS.LAYER_DOWN) },
    keywords: ['previous', 'below'],
  },
  {
    id: 'clear-layer',
    labelKey: 'commandPalette.clearLayer',
    category: 'layers',
    keywords: ['remove all', 'empty'],
  },

  {
    id: 'zoom-in',
    labelKey: 'commandPalette.zoomIn',
    category: 'view',
    shortcut: { keys: formatShortcutKeys(SHORTCUTS.ZOOM_IN) },
    keywords: ['magnify', 'bigger'],
  },
  {
    id: 'zoom-out',
    labelKey: 'commandPalette.zoomOut',
    category: 'view',
    shortcut: { keys: formatShortcutKeys(SHORTCUTS.ZOOM_OUT) },
    keywords: ['shrink', 'smaller'],
  },
  {
    id: 'fit-to-screen',
    labelKey: 'commandPalette.fitToScreen',
    category: 'view',
    keywords: ['reset zoom', 'center'],
  },
  {
    id: 'toggle-other-layers',
    labelKey: 'commandPalette.toggleOtherLayers',
    category: 'view',
    keywords: ['show', 'hide', 'visibility'],
  },

  {
    id: 'toggle-preview',
    labelKey: 'commandPalette.togglePreview',
    category: 'preview',
    shortcut: { keys: formatShortcutKeys(SHORTCUTS.PREVIEW_TOGGLE) },
    keywords: ['3d', 'isometric'],
  },
  {
    id: 'expand-preview',
    labelKey: 'commandPalette.expandPreview',
    category: 'preview',
    shortcut: { keys: 'Space' },
    keywords: ['fullscreen', 'maximize'],
  },

  {
    id: 'prev-bin',
    labelKey: 'commandPalette.prevBin',
    category: 'bins',
    shortcut: { keys: formatShortcutKeys(SHORTCUTS.SELECT_PREV_BIN) },
    keywords: ['previous', 'back'],
  },
  {
    id: 'next-bin',
    labelKey: 'commandPalette.nextBin',
    category: 'bins',
    shortcut: { keys: formatShortcutKeys(SHORTCUTS.SELECT_NEXT_BIN) },
    keywords: ['forward'],
  },
  {
    id: 'prev-category',
    labelKey: 'commandPalette.prevCategory',
    category: 'bins',
    shortcut: { keys: formatShortcutKeys(SHORTCUTS.CATEGORY_PREV) },
  },
  {
    id: 'next-category',
    labelKey: 'commandPalette.nextCategory',
    category: 'bins',
    shortcut: { keys: formatShortcutKeys(SHORTCUTS.CATEGORY_NEXT) },
  },
  {
    id: 'move-to-stash',
    labelKey: 'commandPalette.moveToStash',
    category: 'bins',
    keywords: ['staging', 'temporary', 'hold'],
  },
  {
    id: 'set-bin-default',
    labelKey: 'commandPalette.setBinDefault',
    category: 'bins',
    keywords: ['default', 'defaults', 'preferences', 'template', 'new bins', 'starting'],
  },
  {
    id: 'reset-bin-default',
    labelKey: 'commandPalette.resetBinDefault',
    category: 'bins',
    keywords: ['default', 'defaults', 'factory', 'reset', 'revert', 'new bins'],
  },
  {
    id: 'copy-settings-to',
    labelKey: 'binDesigner.settingsSync.title',
    category: 'bins',
    keywords: ['copy', 'paste', 'apply', 'match', 'sync', 'properties', 'style', 'bulk'],
  },
  {
    id: 'copy-settings-from',
    labelKey: 'binDesigner.settingsSync.titleFrom',
    category: 'bins',
    keywords: ['copy', 'paste', 'apply', 'match', 'sync', 'properties', 'style', 'import'],
  },

  {
    id: 'toggle-half-bin',
    labelKey: 'commandPalette.toggleHalfBin',
    category: 'tools',
    shortcut: { keys: formatShortcutKeys(SHORTCUTS.HALF_BIN_TOGGLE) },
    keywords: ['0.5', 'fractional', 'precision'],
  },
  {
    id: 'fill-gaps',
    labelKey: 'commandPalette.fillGaps',
    category: 'tools',
    keywords: ['auto', 'complete'],
  },
  {
    id: 'export-layout-3d',
    labelKey: 'commandPalette.exportLayout3D',
    category: 'export',
    keywords: ['zip', '3d', 'stl', 'step', 'model', 'print', 'download'],
  },
  {
    id: 'make-labels',
    labelKey: 'commandPalette.makeLabels',
    category: 'export',
    keywords: ['label maker', 'p-touch', 'dymo', 'niimbot', 'phomemo', 'mcmaster'],
  },
  {
    id: 'download-layout',
    labelKey: 'commandPalette.downloadLayout',
    category: 'export',
    keywords: ['save', 'file', 'json'],
  },
  {
    id: 'copy-share-link',
    labelKey: 'commandPalette.copyShareLink',
    category: 'export',
    keywords: ['url', 'share'],
  },
  {
    id: 'select-all',
    labelKey: 'commandPalette.selectAll',
    category: 'edit',
    shortcut: { keys: formatShortcutKeys(SHORTCUTS.SELECT_ALL), modifier: true },
    keywords: ['all', 'layer', 'bins'],
  },
  {
    id: 'select-none',
    labelKey: 'commandPalette.selectNone',
    category: 'edit',
    keywords: ['deselect', 'clear', 'none'],
  },
  {
    id: 'invert-selection',
    labelKey: 'commandPalette.invertSelection',
    category: 'edit',
    keywords: ['reverse', 'opposite', 'toggle'],
  },
  {
    id: 'select-by-category',
    labelKey: 'commandPalette.selectByCategory',
    category: 'edit',
    keywords: ['filter', 'group', 'same category'],
  },

  {
    id: 'new-layout',
    labelKey: 'commandPalette.newLayout',
    category: 'navigation',
    shortcut: { keys: formatShortcutKeys(SHORTCUTS.NEW_LAYOUT), shift: true },
    keywords: ['create', 'blank', 'fresh'],
  },
  {
    id: 'duplicate-layout',
    labelKey: 'commandPalette.duplicateLayout',
    category: 'navigation',
    keywords: ['copy', 'clone', 'layout'],
  },

  {
    id: 'toggle-paint-mode',
    labelKey: 'commandPalette.togglePaintMode',
    category: 'tools',
    shortcut: { keys: formatShortcutKeys(SHORTCUTS.TOGGLE_PAINT_MODE) },
    keywords: ['paint', 'brush', 'fill', 'rapid'],
  },
  {
    id: 'fill-layer',
    labelKey: 'commandPalette.fillLayer',
    category: 'tools',
    keywords: ['fill', 'uniform', 'complete', 'auto'],
  },

  {
    id: 'clear-staging',
    labelKey: 'commandPalette.clearStaging',
    category: 'bins',
    keywords: ['stash', 'empty', 'remove'],
  },
  {
    id: 'restore-from-staging',
    labelKey: 'commandPalette.restoreFromStaging',
    category: 'bins',
    keywords: ['unstash', 'bring back', 'recover'],
  },
];

/** The commands the bin designer offers. The others edit the layout, which it does not show. */
export const DESIGNER_COMMAND_IDS: ReadonlySet<string> = new Set([
  'set-bin-default',
  'reset-bin-default',
  'copy-settings-to',
  'copy-settings-from',
  'scan-tool',
  'open-bin-examples',
  'open-settings',
  'open-help',
  'open-whats-new',
  'ask-ai',
  'send-feedback',
  'view-supporters',
]);
