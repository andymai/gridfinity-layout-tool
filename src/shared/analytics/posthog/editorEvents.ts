/**
 * How people use the bin designer and the baseplate generator. Import it from
 * here, not from the barrel: the barrel is in the startup bundle and these pages
 * are not.
 */

import { useSettingsStore } from '@/core/store/settings';
import { trackEvent } from './trackEvent';

/** `designer` is bins only: assemblies, tool racks and imported models send nothing. */
export type EditorSurface = 'designer' | 'baseplate';

export type ViewTool =
  | 'camera_preset'
  | 'reset'
  | 'fit_view'
  | 'select_part'
  /** A click on a model whose parts can't be selected. */
  | 'pick_hint'
  /** A size set in the toolbar of the selected part. */
  | 'part_number'
  | 'part_ask'
  | 'view_cube'
  | 'wireframe'
  | 'xray'
  | 'cut'
  | 'projection'
  | 'measure'
  | 'sizes'
  | 'supports'
  | 'color'
  | 'split_assembled'
  | 'split_exploded'
  | 'parts_apart'
  | 'hide_part'
  | 'features';

export type SizeField = 'width' | 'depth' | 'height' | 'extra_wall_height' | 'padding';

/** Arrow keys count as in the field: the browser steps the number there itself. */
export type SizeInput = 'in_field' | 'by_button';

/** Checked here because `trackEvent` can hold an event until after an opt-in. */
const mayRecord = (): boolean => useSettingsStore.getState().settings.analyticsEnabled;

const usedTools = new Set<string>();

/** Sent once per page load for each tool: the question is who uses it, not how often. */
export function trackViewToolUsed(surface: EditorSurface, tool: ViewTool): void {
  if (!mayRecord()) return;
  const key = `${surface}:${tool}`;
  if (usedTools.has(key)) return;
  usedTools.add(key);
  trackEvent('view_tool_used', { surface, tool });
}

type SplitView = 'assembled' | 'exploded';

/** Pages open exploded, so which way someone switched is the whole answer. */
export function trackSplitView(surface: EditorSurface, from: SplitView, to: SplitView): void {
  if (from !== to) trackViewToolUsed(surface, `split_${to}`);
}

export function trackPanelView(from: string, to: string): void {
  if (from !== to && mayRecord()) trackEvent('designer_panel_view', { from, to });
}

/** A pause this long ends a run of edits. */
const SIZE_RUN_IDLE_MS = 5000;

/** The size edits on one surface since the page was last shown. */
interface SizeEdits {
  readonly surface: EditorSurface;
  readonly fields: Record<SizeInput, Set<SizeField>>;
  readonly counts: Record<SizeInput, number>;
  readonly stopWatchingConsent: () => void;
  runs: number;
  lastEditAt: number;
}

let edits: SizeEdits | null = null;

function takeEdits(): SizeEdits | null {
  const taken = edits;
  edits = null;
  taken?.stopWatchingConsent();
  document.removeEventListener('visibilitychange', sendEditsWhenHidden, { capture: true });
  window.removeEventListener('pagehide', sendEdits, { capture: true });
  return taken;
}

const fieldList = (...sets: ReadonlySet<SizeField>[]): string =>
  [...new Set(sets.flatMap((set) => [...set]))].sort().join(',');

function sendEdits(): void {
  const taken = takeEdits();
  if (!taken) return;
  const { surface, fields, counts, runs } = taken;
  trackEvent('size_edited', {
    surface,
    fields: fieldList(fields.in_field, fields.by_button),
    fields_in_field: fieldList(fields.in_field),
    fields_by_button: fieldList(fields.by_button),
    ...counts,
    runs,
  });
}

function sendEditsWhenHidden(): void {
  if (document.visibilityState === 'hidden') sendEdits();
}

/**
 * Sums the edits into one event, sent when the page is hidden or closed:
 * people change sizes in many short runs, and an event for each run bills as
 * much as all other editor events together.
 */
export function trackSizeEdit(surface: EditorSurface, field: SizeField, input: SizeInput): void {
  if (!mayRecord()) return;
  if (edits && edits.surface !== surface) sendEdits();
  if (!edits) {
    // PostHog empties its queue on both of these events, and a phone can end a
    // hidden page before the next time. Capture puts the edits into that queue first.
    document.addEventListener('visibilitychange', sendEditsWhenHidden, { capture: true });
    window.addEventListener('pagehide', sendEdits, { capture: true });
    edits = {
      surface,
      fields: { in_field: new Set(), by_button: new Set() },
      counts: { in_field: 0, by_button: 0 },
      // At once, so that turning it off and on again does not bring the edits back.
      stopWatchingConsent: useSettingsStore.subscribe(() => {
        if (!mayRecord()) takeEdits();
      }),
      runs: 0,
      lastEditAt: -Infinity,
    };
  }
  const now = Date.now();
  if (now - edits.lastEditAt >= SIZE_RUN_IDLE_MS) edits.runs += 1;
  edits.lastEditAt = now;
  edits.fields[input].add(field);
  edits.counts[input] += 1;
}
