import { addedFindings } from '@/agent/changes/findingDiff';
import { checkOpenLayoutMembers, finding } from '@/agent/changes/layoutChecks';
import { CHECK_LIMITS } from '@/agent/contract';
import type { ChangeChecks, CheckCode, CheckFinding, MemberedFinding } from '@/agent/contract';
import type { LayoutScreen } from '@/agent/contract/layoutScreen';
import type { OnScreen } from '@/agent/contract/onScreen';
import { isRealLayoutId } from '@/core/constants';
import type { Bin, DesignId, Layout, LayoutId } from '@/core/types';
import { loadRegistry } from '@/features/bin-designer';
import type { CustomBinRef } from '@/features/bin-designer';
import { differsFromDesign } from '@/features/design-linking';
import { linkedDesignKindsOf } from '@/shared/hooks/useLinkedDesignKinds';
import { linkedDesignOverhangsOf } from '@/shared/hooks/useLinkedDesignOverhangs';
import { keptWholeDesigns } from '@/shared/hooks/useLinkedDesignsKeptWhole';
import { hasFractionalEdgeMismatch } from '@/shared/utils/fractionalEdge';
import { getRestingStack, getUnevenlySupported } from '@/shared/utils/restingStack';
import { getSlantIssues } from '@/shared/utils/slantRow';
import type { SlantIssue } from '@/shared/utils/slantRow';

// Placement refuses a blocked slant, so the layout's own checks find it as an
// overlap or as a bin outside the drawer.
const SLANT_CODES: Readonly<Record<Exclude<SlantIssue, 'blocked'>, CheckCode>> = {
  mismatch: 'binSlantMismatch',
  pastDrawer: 'binSlantPastDrawer',
  unsupported: 'binSlantUnsupported',
};

const SCREEN_CODES: readonly (readonly [CheckCode, CheckFinding['severity']])[] = [
  ['binSlantPastDrawer', 'problem'],
  ['binSlantMismatch', 'warning'],
  ['binSlantUnsupported', 'warning'],
  ['binBaseUnsupported', 'warning'],
  ['binDesignDeleted', 'warning'],
  ['binDesignSizeMismatch', 'warning'],
  ['binDesignEdgeMismatch', 'warning'],
];

/** The warnings that the grid and the bin panel show, which placement allows. */
function shownMembers(layout: Layout, registry: readonly CustomBinRef[]): MemberedFinding[] {
  const found = new Map<CheckCode, Bin[]>();
  const add = (code: CheckCode, bin: Bin): void => {
    const bins = found.get(code);
    if (bins === undefined) found.set(code, [bin]);
    else bins.push(bin);
  };
  const slants = getSlantIssues(layout);
  const uneven = getUnevenlySupported(layout.bins, getRestingStack(layout.bins, layout.layers));
  const designs = new Map(registry.map((ref) => [ref.id, ref]));
  // The bin panel reads the half-unit edge over every placement of the design.
  const edgeOff = new Map<DesignId, boolean>();
  const edgeOffOf = (design: CustomBinRef): boolean => {
    const known = edgeOff.get(design.id);
    if (known !== undefined) return known;
    const placements = layout.bins
      .filter((bin) => bin.linkedDesignId === design.id)
      .map((bin) => ({ x: bin.x, y: bin.y }));
    const off = hasFractionalEdgeMismatch(design, layout.drawer, placements);
    edgeOff.set(design.id, off);
    return off;
  };
  for (const bin of layout.bins) {
    const slant = slants.get(bin.id);
    if (slant !== undefined && slant !== 'blocked') add(SLANT_CODES[slant], bin);
    if (uneven.has(bin.id)) add('binBaseUnsupported', bin);
    if (bin.linkedDesignId === undefined) continue;
    const design = designs.get(bin.linkedDesignId);
    if (design === undefined) {
      add('binDesignDeleted', bin);
      continue;
    }
    const size = { width: design.width, depth: design.depth, height: design.height };
    if (differsFromDesign(bin, size)) add('binDesignSizeMismatch', bin);
    if (edgeOffOf(design)) add('binDesignEdgeMismatch', bin);
  }
  return SCREEN_CODES.flatMap(([code, severity]) => {
    const bins = found.get(code);
    return bins === undefined ? [] : [finding(code, severity, bins)];
  });
}

function membersOnScreen(layout: Layout): MemberedFinding[] {
  const registry = loadRegistry();
  const kinds = linkedDesignKindsOf(registry);
  const overhangs = linkedDesignOverhangsOf(registry);
  const keptWhole = keptWholeDesigns();
  return [
    ...checkOpenLayoutMembers(layout, (design) => ({
      kind: kinds.get(design),
      keptWhole: keptWhole.has(design),
      overhang: overhangs.get(design),
    })),
    ...shownMembers(layout, registry),
  ];
}

export function checkLayoutOnScreen(layout: Layout): CheckFinding[] {
  return membersOnScreen(layout).map((one) => one.finding);
}

export function checkLayoutChange(proposed: Layout, live: Layout): ChangeChecks {
  const found = membersOnScreen(proposed);
  const added = new Set(addedFindings(membersOnScreen(live), found));
  return {
    findings: found
      .slice(0, CHECK_LIMITS.FINDINGS)
      .map((one) => ({ ...one.finding, added: added.has(one) })),
  };
}

/** The layout editor's warnings, for read_my_layout; null while a plan or a shared layout shows. */
export function layoutScreenOf(
  activeLayoutId: LayoutId | null,
  layout: Layout
): LayoutScreen | null {
  if (!isRealLayoutId(activeLayoutId)) return null;
  // The hint runs as each question goes, so a throw here would stop the question.
  try {
    return { findings: checkLayoutOnScreen(layout).slice(0, CHECK_LIMITS.FINDINGS) };
  } catch {
    return null;
  }
}

export function layoutOnScreen(screen: LayoutScreen | null): OnScreen | undefined {
  return screen !== null && screen.findings.length > 0 ? 'warnings' : undefined;
}
