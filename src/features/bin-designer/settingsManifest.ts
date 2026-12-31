/**
 * The one table mapping designer controls to their panel group.
 *
 * Every view reads it: a help deep link opens the owning group (the rail's page
 * or the list's section) before the dispatcher scrolls to the
 * control, and search names the group of each result. controlIds are the
 * `data-help-target` markers set by PanelSection and individual sections; a
 * control that moves to another group must move here too.
 */

import type { PanelGroup } from '@/features/bin-designer/components/ParameterPanel/groupModified';
import { DETACHABLE_FEET_TARGET } from '@/features/bin-designer/search/controlAvailability';
import type { JumpOptions } from '@/shared/help/helpJumpDispatcher';
import { helpTargetSelector, jumpToHelpTarget } from '@/shared/help/helpJumpDispatcher';

export interface DesignerSettingEntry {
  readonly controlId: string;
  readonly group: PanelGroup;
}

export const DESIGNER_SETTINGS: readonly DesignerSettingEntry[] = [
  { controlId: 'bd-dimensions', group: 'shape' },
  { controlId: 'bd-overhang', group: 'shape' },
  { controlId: 'bd-shape', group: 'shape' },
  { controlId: 'bd-slant', group: 'shape' },
  { controlId: 'bd-walls', group: 'shape' },
  { controlId: 'bd-wall-cutouts', group: 'shape' },
  { controlId: 'bd-low-front', group: 'shape' },
  { controlId: 'bd-handles', group: 'shape' },
  { controlId: 'bd-pull-tab', group: 'shape' },
  { controlId: 'bd-print-fit', group: 'shape' },
  { controlId: 'bd-top-rim', group: 'top' },
  { controlId: 'bd-lid', group: 'top' },
  { controlId: 'bd-lid-grip', group: 'top' },
  { controlId: 'bd-lid-texture', group: 'top' },
  { controlId: 'bd-interior', group: 'interior' },
  { controlId: 'bd-label-tabs', group: 'interior' },
  { controlId: 'bd-label-slots', group: 'interior' },
  { controlId: 'bd-interior-fillet', group: 'interior' },
  { controlId: 'bd-scoop', group: 'interior' },
  { controlId: 'bd-knife-rest', group: 'interior' },
  { controlId: 'bd-slide-tray', group: 'interior' },
  { controlId: 'bd-base', group: 'base' },
  { controlId: 'bd-floor-pattern', group: 'base' },
  { controlId: 'bd-floor-texture', group: 'base' },
  { controlId: 'bd-wall-text', group: 'text' },
  { controlId: 'bd-lid-text', group: 'text' },
  { controlId: 'bd-floor-text', group: 'text' },
  { controlId: 'bd-type', group: 'text' },
  { controlId: 'bd-wall-style', group: 'appearance' },
  { controlId: 'bd-wall-texture', group: 'appearance' },
  { controlId: 'bd-colors', group: 'appearance' },
];

/**
 * Retired controlIds that a saved link or an older help entry can still name,
 * mapped to the control that took their place.
 */
const RETIRED_CONTROLS: Readonly<Record<string, string>> = {
  'bd-physical-units': 'bd-dimensions',
};

export function currentControlId(controlId: string): string {
  return RETIRED_CONTROLS[controlId] ?? controlId;
}

/** The help surfaces the panel listens on, plus the umbrella surface. */
export const DESIGNER_HELP_SURFACES = [
  'binDesigner',
  'binDesigner:shape',
  'binDesigner:interior',
  'binDesigner:base',
  'binDesigner:lid',
  'binDesigner:text',
  'binDesigner:appearance',
  // Saved links still name the group's old surface.
  'binDesigner:finishing',
] as const;

export function groupForControl(controlId: string): PanelGroup | undefined {
  const current = currentControlId(controlId);
  return DESIGNER_SETTINGS.find((entry) => entry.controlId === current)?.group;
}

/**
 * A jump to a retired controlId waits for a marker that no longer renders, so
 * the panel re-sends it to the control that replaced it. Returns whether it did.
 */
export function redirectRetiredJump(controlId: string): boolean {
  const current = currentControlId(controlId);
  if (current === controlId) return false;
  jumpToDesignerControl(current);
  return true;
}

/** All of their settings are in a fold, so a jump opens it even if it leaves other folds shut. */
const SETTINGS_IN_FOLD: ReadonlySet<string> = new Set(['bd-scoop', DETACHABLE_FEET_TARGET]);

/**
 * Jump the panel to a designer control: opens its group (the panel listens for
 * the dispatched event), opens enclosing disclosures, then scrolls and pulses
 * the marker. A `target` inside it takes the scroll and the pulse instead.
 */
export function jumpToDesignerControl(
  controlId: string,
  target?: string,
  options?: JumpOptions
): void {
  const shows = (): boolean =>
    target !== undefined && document.querySelector(helpTargetSelector(target)) !== null;
  const jump = (to: string, how?: JumpOptions): Promise<boolean> =>
    jumpToHelpTarget(
      { surface: 'binDesigner', controlId: to },
      SETTINGS_IN_FOLD.has(to) ? { ...how, opensFolds: true } : how
    );
  void jump(controlId, { ...options, passesOver: shows }).then((landed) => {
    if (landed && target) void jump(target, options);
  });
}
