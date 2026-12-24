/**
 * How people use the bin designer and the baseplate generator. Import it from
 * here, not from the barrel: the barrel is in the startup bundle and these pages
 * are not.
 */

import { trackEvent } from './trackEvent';

export type EditorSurface = 'designer' | 'baseplate';

export type ViewTool =
  | 'camera_preset'
  | 'reset'
  | 'wireframe'
  | 'xray'
  | 'projection'
  | 'measure'
  | 'sizes'
  | 'color'
  | 'exploded'
  | 'parts_apart';

export type SizeField = 'width' | 'depth' | 'height' | 'extra_wall_height' | 'padding';

export type SizeInput = 'typed' | 'stepped';

const usedTools = new Set<string>();

/** Sent once per page load for each tool: the question is who uses it, not how often. */
export function trackViewToolUsed(surface: EditorSurface, tool: ViewTool): void {
  const key = `${surface}:${tool}`;
  if (usedTools.has(key)) return;
  usedTools.add(key);
  trackEvent('view_tool_used', { surface, tool });
}

const SIZE_RUN_IDLE_MS = 5000;

interface SizeRun {
  readonly surface: EditorSurface;
  readonly fields: Set<SizeField>;
  readonly counts: Record<SizeInput, number>;
  timer: ReturnType<typeof setTimeout>;
}

let run: SizeRun | null = null;

function sendRun(): void {
  if (!run) return;
  const { surface, fields, counts, timer } = run;
  run = null;
  clearTimeout(timer);
  document.removeEventListener('visibilitychange', sendRunWhenHidden);
  trackEvent('size_edited', { surface, fields: [...fields].sort().join(','), ...counts });
}

function sendRunWhenHidden(): void {
  if (document.visibilityState === 'hidden') sendRun();
}

/** Sums a run of edits into one event, because every click on a stepper is an edit. */
export function trackSizeEdit(surface: EditorSurface, field: SizeField, input: SizeInput): void {
  if (run && run.surface !== surface) sendRun();
  if (run) {
    clearTimeout(run.timer);
  } else {
    document.addEventListener('visibilitychange', sendRunWhenHidden);
  }
  const timer = setTimeout(sendRun, SIZE_RUN_IDLE_MS);
  run = run ?? { surface, fields: new Set(), counts: { typed: 0, stepped: 0 }, timer };
  run.timer = timer;
  run.fields.add(field);
  run.counts[input] += 1;
}
