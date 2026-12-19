import type { FeatureHelpEntry, HelpRoute, HelpTarget } from '@/shared/help/helpEntry';
import {
  isDesignerControlAvailable,
  isDesignerOptionAvailable,
  shownAvailability,
} from '@/features/bin-designer/search/controlAvailability';
import {
  DESIGNER_CONTROL_SEARCH,
  DESIGNER_OPTION_RECORDS,
  type DesignerOptionRecord,
} from '@/features/bin-designer/search/designerControlRegistry';
import { closedAvailability } from '@/features/bin-designer/search/closedAvailability';
import { getAllHelpEntries } from '@/shell/Modals/HelpModal/helpEntryAggregator';

/**
 * Labels that Ask AI writes as [[ui:…]], by the i18n key of the text, mapped
 * to a help target that already exists in the layout editor. Only controls
 * that sit inside a target are here; a label without one stays plain text.
 * The help entries' own titles join these at run time.
 */
export const LAYOUT_LABEL_TARGETS: Readonly<Record<string, HelpTarget>> = {
  'sidebar.gridSize': { surface: 'sidebar:grid-size', controlId: 'drawer-size' },
  'sidebar.drawerHeight': { surface: 'sidebar:grid-size', controlId: 'drawer-size' },
  'sidebar.halfBinMode': { surface: 'sidebar:grid-size', controlId: 'half-bin-mode' },
  'common.physicalUnits': { surface: 'sidebar:physical-units', controlId: 'grid-unit' },
  'sidebar.gridUnit': { surface: 'sidebar:physical-units', controlId: 'grid-unit' },
  'sidebar.heightUnit': { surface: 'sidebar:physical-units', controlId: 'height-unit' },
  'sidebar.printBed': { surface: 'sidebar:physical-units', controlId: 'print-bed-size' },
  'common.layers': { surface: 'sidebar:layers', controlId: 'layers-panel' },
  'common.categories': { surface: 'sidebar:categories', controlId: 'categories-panel' },
};

export interface LabelTarget {
  readonly key: string;
  readonly target: HelpTarget;
  /** False while the target is not mounted, so a jump to it would find nothing. */
  readonly available?: () => boolean;
}

/** The checks of the designer's own search, on the panel as it shows now. */
function designerAvailable(controlId: string, option?: DesignerOptionRecord): () => boolean {
  return () => {
    const ctx = shownAvailability() ?? closedAvailability();
    if (ctx === null) return false;
    if (option === undefined) return isDesignerControlAvailable(controlId, ctx);
    return (
      isDesignerOptionAvailable(option, ctx) &&
      (option.target === undefined || isDesignerControlAvailable(option.target, ctx))
    );
  };
}

/** The designer's settings search: each section by its title, and each option by its label. */
function designerLabelTargets(): LabelTarget[] {
  const at = (controlId: string): HelpTarget => ({ surface: 'binDesigner', controlId });
  return [
    ...DESIGNER_CONTROL_SEARCH.map((s) => ({
      key: s.titleKey,
      target: at(s.controlId),
      available: designerAvailable(s.controlId),
    })),
    ...DESIGNER_OPTION_RECORDS.map((o) => ({
      key: o.labelKey,
      target: at(o.section),
      available: designerAvailable(o.section, o),
    })),
  ];
}

/**
 * Every label key with a target in a tool: its help entries, and the table
 * above for the layout editor or the settings search for the designer.
 */
export function labelTargetsFor(tool: HelpRoute): LabelTarget[] {
  const entries = getAllHelpEntries(tool).filter(
    (entry): entry is FeatureHelpEntry => entry.kind === 'feature'
  );
  const all = [
    ...(tool === 'layout'
      ? Object.entries(LAYOUT_LABEL_TARGETS).map(([key, target]) => ({ key, target }))
      : []),
    ...entries.map((entry) => ({
      key: entry.titleKey,
      target: entry.target,
      ...(tool === 'designer' ? { available: designerAvailable(entry.target.controlId) } : {}),
    })),
    ...(tool === 'designer' ? designerLabelTargets() : []),
  ];
  // A help entry can name a row inside the section that the search names, so
  // the first and finer target of a key wins.
  const seen = new Set<string>();
  return all.filter(({ key }) => !seen.has(key) && Boolean(seen.add(key)));
}

export const normalLabel = (text: string): string =>
  text
    .trim()
    .replace(/\s*[:：]$/u, '')
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase();
// One marker per control, so two surfaces that name one marker name one control.
const sameTarget = (a: HelpTarget, b: HelpTarget): boolean => a.controlId === b.controlId;

/**
 * The one target that a label names, by its text in the app's language or
 * in English. A text that two targets share is ambiguous, so it names none.
 */
export function findLabelTarget(
  label: string,
  targets: readonly LabelTarget[],
  textOf: (key: string) => readonly (string | undefined)[]
): HelpTarget | null {
  const wanted = normalLabel(label);
  if (wanted === '') return null;
  let found: HelpTarget | null = null;
  for (const { key, target, available } of targets) {
    if (!textOf(key).some((text) => text !== undefined && normalLabel(text) === wanted)) continue;
    if (available?.() === false) continue;
    if (found && !sameTarget(found, target)) return null;
    found = target;
  }
  return found;
}
