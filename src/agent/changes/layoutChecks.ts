import { STAGING_ID } from '@/core/constants';
import { effectiveGridUnitMmY } from '@/core/types';
import type { Bin, DesignId, Layout } from '@/core/types';
import type { OverhangConfig } from '@/shared/types/bin';
import type { ItemKind } from '@/shared/types/item';
import { placedBedFit, placedBinBedCapacity } from '@/shared/utils/binSplitFit';
import { resolveBinOverhang } from '@/shared/utils/drawerMargin';
import { leanOverhang, placedSlant, slantConflicts } from '@/shared/utils/placedSlant';
import { findStackViolations, getRestingStack } from '@/shared/utils/restingStack';
import { canPlaceBin, insideDrawer } from '@/shared/utils/validationPlacement';
import { CHECK_LIMITS } from '@/agent/contract';
import type { CheckCode, CheckFinding, MemberedFinding } from '@/agent/contract';

const NAME_MAX = 48;

export function finding(
  code: CheckCode,
  severity: CheckFinding['severity'],
  bins: readonly Bin[],
  mm?: number
): MemberedFinding {
  return {
    finding: {
      code,
      severity,
      count: bins.length,
      ...(mm === undefined ? {} : { mm }),
      names: bins.slice(0, CHECK_LIMITS.NAMES).map((bin) => bin.label.slice(0, NAME_MAX)),
    },
    members: bins.map((bin) => ({ id: bin.id })),
  };
}

const findingsOf = (found: readonly MemberedFinding[]): CheckFinding[] =>
  found.map((one) => one.finding);

/** What the design of a placed bin decides about its fit on the print bed. */
export interface LinkedBedFacts {
  readonly kind?: ItemKind;
  /** The design prints in one piece, however large it is. */
  readonly keptWhole?: boolean;
  /** The design's own overhang, which a placement with none of its own keeps. */
  readonly overhang?: OverhangConfig;
}

/**
 * The layout's own placement rules, run on every placed bin as if it were
 * placed again: what overlaps, what sits off the drawer or on a blocked area,
 * what is taller than the drawer, and what waits in the stash.
 */
export function checkLayout(layout: Layout): CheckFinding[] {
  return findingsOf(checkLayoutMembers(layout));
}

/** {@link checkLayout} with the id of each bin in each finding. */
export function checkLayoutMembers(layout: Layout): MemberedFinding[] {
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

/**
 * The placed bins larger than the print bed, as the grid and the print list
 * read them: either way round or at an angle, with the overhang charged.
 */
function overBed(
  layout: Layout,
  linkedOf: (design: DesignId) => LinkedBedFacts | undefined
): MemberedFinding[] {
  const layers = new Set(layout.layers.map((layer) => layer.id));
  const whole: Bin[] = [];
  const split: Bin[] = [];
  for (const bin of layout.bins) {
    if (!layers.has(bin.layerId)) continue;
    const facts = bin.linkedDesignId === undefined ? undefined : linkedOf(bin.linkedDesignId);
    const slant = placedSlant(bin, layout);
    const capacity = placedBinBedCapacity(
      {
        width: bin.width,
        depth: bin.depth,
        gridUnitMm: layout.gridUnitMm,
        gridUnitMmY: effectiveGridUnitMmY(layout),
        // A slanted bin has no overhang: an overhang keeps the bin upright.
        overhang: slant
          ? leanOverhang(slant)
          : (resolveBinOverhang(bin, layout.drawer, layout.baseplateParams, facts?.kind) ??
            facts?.overhang),
        // The export never cuts a slanted bin into pieces.
        splitToFitBed: facts?.keptWhole !== true && slant === null,
      },
      layout.printBedSize,
      layout.printBedDepth
    );
    const fit = placedBedFit(bin, capacity);
    if (fit === 'keptWhole') whole.push(bin);
    else if (fit === 'split') split.push(bin);
  }
  // One number names a square bed; a bed with two sizes is named by neither.
  const depth = layout.printBedDepth ?? layout.printBedSize;
  const bedMm = depth === layout.printBedSize ? layout.printBedSize : undefined;
  return [
    ...(whole.length > 0 ? [finding('binsOverBed', 'problem', whole, bedMm)] : []),
    ...(split.length > 0 ? [finding('binsSplitForBed', 'warning', split, bedMm)] : []),
  ];
}

/**
 * The checks of a layout that is open in the app: its placement, then its fit
 * on the print bed, which needs the facts of each linked design. The problems
 * come first.
 */
export function checkOpenLayout(
  layout: Layout,
  linkedOf: (design: DesignId) => LinkedBedFacts | undefined
): CheckFinding[] {
  return findingsOf(checkOpenLayoutMembers(layout, linkedOf));
}

/** {@link checkOpenLayout} with the id of each bin in each finding. */
export function checkOpenLayoutMembers(
  layout: Layout,
  linkedOf: (design: DesignId) => LinkedBedFacts | undefined
): MemberedFinding[] {
  const found = [...checkLayoutMembers(layout), ...overBed(layout, linkedOf)];
  return [
    ...found.filter((one) => one.finding.severity === 'problem'),
    ...found.filter((one) => one.finding.severity === 'warning'),
  ];
}
