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

/** A new visitor starts with `one`, so a switch away from it is the answer. */
export function trackPanelView(from: string, to: string): void {
  if (from !== to && mayRecord()) trackEvent('designer_panel_view', { from, to });
}

const SIZE_RUN_IDLE_MS = 5000;

interface SizeRun {
  readonly surface: EditorSurface;
  readonly fields: Set<SizeField>;
  readonly counts: Record<SizeInput, number>;
  readonly stopWatchingConsent: () => void;
  timer: ReturnType<typeof setTimeout>;
}

let run: SizeRun | null = null;

function takeRun(): SizeRun | null {
  const taken = run;
  run = null;
  if (taken) {
    clearTimeout(taken.timer);
    taken.stopWatchingConsent();
  }
  document.removeEventListener('visibilitychange', sendRunWhenHidden);
  window.removeEventListener('pagehide', sendRun, { capture: true });
  return taken;
}

function sendRun(): void {
  const taken = takeRun();
  if (!taken) return;
  const { surface, fields, counts } = taken;
  trackEvent('size_edited', { surface, fields: [...fields].sort().join(','), ...counts });
}

function sendRunWhenHidden(): void {
  if (document.visibilityState === 'hidden') sendRun();
}

/** Sums a run of edits into one event, because every click on a stepper is an edit. */
export function trackSizeEdit(surface: EditorSurface, field: SizeField, input: SizeInput): void {
  if (!mayRecord()) return;
  if (run && run.surface !== surface) sendRun();
  if (run) {
    clearTimeout(run.timer);
  } else {
    document.addEventListener('visibilitychange', sendRunWhenHidden);
    // A closing tab fires this first, and PostHog empties its queue on it.
    // Capture puts the run into that queue in time.
    window.addEventListener('pagehide', sendRun, { capture: true });
  }
  const timer = setTimeout(sendRun, SIZE_RUN_IDLE_MS);
  run = run ?? {
    surface,
    fields: new Set(),
    counts: { in_field: 0, by_button: 0 },
    // At once, so that turning it off and on again does not bring the run back.
    stopWatchingConsent: useSettingsStore.subscribe(() => {
      if (!mayRecord()) takeRun();
    }),
    timer,
  };
  run.timer = timer;
  run.fields.add(field);
  run.counts[input] += 1;
}
