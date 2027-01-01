/**
 * Two-stage per-surface conversion funnel.
 *
 * `tool_activated` fires once per browser per surface (localStorage-guarded
 * like the engagement milestones) on the first meaningful edit in a tool.
 * `tool_converted` fires on every printable-file download and only for file
 * downloads — placing a designer bin into a layout counts as layout
 * activation, never as designer conversion.
 *
 * Leaf-tier module: only `./identity` and `./trackEvent` imports so Zustand
 * store code can deep-import it without re-opening the chunk cycle.
 */

import { loadAnalyticsData, saveAnalyticsData } from './identity';
import { trackEvent } from './trackEvent';

export type ToolSurface = 'layout' | 'designer' | 'baseplate';

export function trackToolActivated(surface: ToolSurface, action: string): void {
  try {
    const data = loadAnalyticsData();
    const milestoneKey = `tool_activated_${surface}`;
    if (data.milestones[milestoneKey]) return;
    data.milestones[milestoneKey] = new Date().toISOString();
    saveAnalyticsData(data);
    trackEvent('tool_activated', { surface, action });
  } catch {
    // Analytics should never break the app
  }
}

export interface ToolConvertedProperties {
  format: string;
  split?: boolean;
  piece_count?: number;
}

const CONVERTED_MILESTONE = 'tool_converted';

export function trackToolConverted(surface: ToolSurface, props: ToolConvertedProperties): void {
  try {
    const data = loadAnalyticsData();
    if (!data.milestones[CONVERTED_MILESTONE]) {
      data.milestones[CONVERTED_MILESTONE] = new Date().toISOString();
      saveAnalyticsData(data);
    }
    trackEvent('tool_converted', {
      surface,
      format: props.format,
      split: props.split ?? false,
      piece_count: props.piece_count ?? 1,
    });
  } catch {
    // Analytics should never break the app
  }
}

export function hasToolConverted(): boolean {
  return CONVERTED_MILESTONE in loadAnalyticsData().milestones;
}

export function trackExportOpened(surface: ToolSurface): void {
  try {
    trackEvent('export_opened', { surface });
  } catch {
    return;
  }
}

/**
 * A plan link from an AI agent became a saved layout: the conversion that the
 * agent tools aim at. Fires on Save to My Layouts in a plan's preview.
 */
export function trackPlanLinkSaved(binCount: number): void {
  try {
    trackEvent('plan_link_saved', { bin_count: binCount });
  } catch {
    // Analytics should never break the app
  }
}
