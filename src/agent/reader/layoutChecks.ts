import { STAGING_ID } from '@/core/constants';
import type { Bin, Layout } from '@/core/types';
import { placedSlant, slantConflicts } from '@/shared/utils/placedSlant';
import { findStackViolations, getRestingStack } from '@/shared/utils/restingStack';
import { canPlaceBin, insideDrawer } from '@/shared/utils/validationPlacement';
import { CHECK_LIMITS } from '@/agent/contract';
import type { CheckCode, CheckFinding } from '@/agent/contract';

const NAME_MAX = 48;

function finding(code: CheckCode, severity: CheckFinding['severity'], bins: readonly Bin[]) {
  return {
    code,
    severity,
    count: bins.length,
    names: bins.slice(0, CHECK_LIMITS.NAMES).map((bin) => bin.label.slice(0, NAME_MAX)),
  };
}

/**
 * The layout's own placement rules, run on every placed bin as if it were
 * placed again: what overlaps, what sits off the drawer or on a blocked area,
 * what is taller than the drawer, and what waits in the stash.
 */
export function checkLayout(layout: Layout): CheckFinding[] {
  const layers = new Set(layout.layers.map((layer) => layer.id));
  const overlap: Bin[] = [];
  const outside: Bin[] = [];
  const tall: Bin[] = [];
  for (const bin of layout.bins) {
    if (!layers.has(bin.layerId)) continue;
    const placed = canPlaceBin(
      { x: bin.x, y: bin.y, width: bin.width, depth: bin.depth, height: bin.height },
      bin.layerId,
      layout,
      bin.id
    );
    if (placed.valid) continue;
    if (placed.reason === 'collision') overlap.push(bin);
    else if (placed.reason !== 'invalid_layer' && placed.reason !== 'exceeds_height') {
      outside.push(bin);
    }
  }
  // The edit check passes a slanted bin's problems that are there already, so
  // its end support and what it leans over are checked as they stand.
  for (const bin of layout.bins) {
    if (!layers.has(bin.layerId)) continue;
    const slant = placedSlant(bin, layout);
    if (slant === null) continue;
    if (slant.support && !insideDrawer(slant.support, layout).valid && !outside.includes(bin)) {
      outside.push(bin);
    }
    for (const conflict of slantConflicts(bin, slant, layout)) {
      const list = conflict.kind === 'collision' ? overlap : outside;
      if (!list.includes(bin)) list.push(bin);
    }
  }
  // Placement reports only heights that a move would add, so the stack as it stands says which are too tall.
  const byId = new Map(layout.bins.map((bin) => [bin.id, bin]));
  const violations = findStackViolations(
    getRestingStack(layout.bins, layout.layers),
    layout.drawer.height
  );
  for (const violation of violations) {
    const bin = byId.get(violation.binId);
    if (bin === undefined) continue;
    if (violation.kind === 'exceeds_height') tall.push(bin);
    else if (!outside.includes(bin)) outside.push(bin);
  }
  const stashed = layout.bins.filter((bin) => bin.layerId === STAGING_ID);
  return [
    ...(overlap.length > 0 ? [finding('binsOverlap', 'problem', overlap)] : []),
    ...(outside.length > 0 ? [finding('binOutOfDrawer', 'problem', outside)] : []),
    ...(tall.length > 0 ? [finding('binTooTall', 'problem', tall)] : []),
    ...(stashed.length > 0 ? [finding('binsInStash', 'warning', stashed)] : []),
  ];
}
