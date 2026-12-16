import { addedFindings } from '@/agent/changes/findingDiff';
import { checkOpenLayoutMembers, finding } from '@/agent/changes/layoutChecks';
import { CHECK_LIMITS } from '@/agent/contract';
import type { ChangeChecks, CheckCode, CheckFinding, MemberedFinding } from '@/agent/contract';
import type { LayoutScreen } from '@/agent/contract/layoutScreen';
import type { OnScreen } from '@/agent/contract/onScreen';
import { isRealLayoutId } from '@/core/constants';
import { effectiveGridUnitMmY } from '@/core/types';
import type { Bin, DesignId, Layout, LayoutId } from '@/core/types';
import { loadRegistry, subscribeToRegistry } from '@/features/bin-designer';
import type { CustomBinRef } from '@/features/bin-designer';
import { differsFromDesign } from '@/features/design-linking';
import { linkedDesignKindsOf } from '@/shared/hooks/useLinkedDesignKinds';
import { linkedDesignOverhangsOf } from '@/shared/hooks/useLinkedDesignOverhangs';
import { keptWholeDesigns } from '@/shared/hooks/useLinkedDesignsKeptWhole';
import { layoutCeilingFit } from '@/shared/hooks/useDrawerCeiling';
import { subscribeLinkedExcess } from '@/shared/utils/collision';
import { hasFractionalEdgeMismatch } from '@/shared/utils/fractionalEdge';
import { fitsDrawer, tightestFit } from '@/shared/utils/drawerFit';
import { gridOverflowMm } from '@/shared/utils/gridOverflow';
import { isStandardStackHeight } from '@/shared/utils/heightUnits';
import { isSteepSlant } from '@/shared/utils/placedSlant';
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
  ['binOverCeiling', 'problem'],
  ['binSlantPastDrawer', 'problem'],
  ['binSlantMismatch', 'warning'],
  ['binSlantUnsupported', 'warning'],
  ['binSlantSteep', 'warning'],
  ['binBaseUnsupported', 'warning'],
  ['binHeightNonStandard', 'warning'],
  ['binDesignDeleted', 'warning'],
  ['binDesignSizeMismatch', 'warning'],
  ['binDesignEdgeMismatch', 'warning'],
];

const tenth = (value: number): number => Math.round(value * 10) / 10;

// A change that makes an overflow larger reads as added: each member's margin is the overflow, negated.
function gridOverDrawer(layout: Layout): MemberedFinding[] {
  const measured = layout.drawer.measuredMm;
  if (measured === undefined) return [];
  const pitchY = effectiveGridUnitMmY(layout);
  const gridMm = {
    width: layout.drawer.width * layout.gridUnitMm,
    depth: layout.drawer.depth * pitchY,
  };
  // The drawer panel shows this in place of the overflow. The half-grid mode
  // does not change it: in either mode the smallest grid is half a unit.
  const noFit = !fitsDrawer(tightestFit(measured, layout.gridUnitMm, pitchY, true));
  const over = gridOverflowMm(gridMm, measured);
  if (over === null && !noFit) return [];
  const most = Math.max(gridMm.width - measured.width, gridMm.depth - measured.depth);
  return [
    {
      finding: {
        code: 'gridOverDrawer',
        severity: 'problem',
        ...(over === null ? {} : { mm: tenth(Math.max(over.width, over.depth)) }),
        ...(noFit ? { key: 'noGridFits' } : {}),
      },
      members: [{ id: 'grid', mm: -most }],
    },
  ];
}

/** The warnings that the editor's panels show, which placement allows. */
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
  const overCeiling = new Map<string, number>(
    (layoutCeilingFit(layout, registry)?.overflowing ?? []).map((one) => [
      one.binId,
      one.overflowMm,
    ])
  );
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
    if (overCeiling.has(bin.id)) add('binOverCeiling', bin);
    if (!isStandardStackHeight(bin.height, layout.heightUnitMm)) add('binHeightNonStandard', bin);
    if (isSteepSlant(bin, layout)) add('binSlantSteep', bin);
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
  const ceilingMm = overCeiling.size > 0 ? tenth(Math.max(...overCeiling.values())) : undefined;
  return [
    ...gridOverDrawer(layout),
    ...SCREEN_CODES.flatMap(([code, severity]) => {
      const bins = found.get(code);
      if (bins === undefined) return [];
      if (code !== 'binOverCeiling') return [finding(code, severity, bins)];
      const one = finding(code, severity, bins, ceilingMm);
      const members = one.members.map((member) => ({
        ...member,
        mm: -(overCeiling.get(member.id) ?? 0),
      }));
      return [{ ...one, members }];
    }),
  ];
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
// The checks read only the layout and the design registry, and a large layout
// takes long to check, so the hint and the read with each question share one run.
let registryVersion = 0;
const registryChanged = (): void => {
  registryVersion += 1;
};
subscribeToRegistry(registryChanged);
subscribeLinkedExcess(registryChanged);
let lastScreen: {
  readonly id: LayoutId;
  readonly layout: Layout;
  readonly version: number;
  readonly screen: LayoutScreen;
} | null = null;

export function layoutScreenOf(
  activeLayoutId: LayoutId | null,
  layout: Layout
): LayoutScreen | null {
  if (!isRealLayoutId(activeLayoutId)) return null;
  const last = lastScreen;
  if (
    last !== null &&
    last.id === activeLayoutId &&
    last.layout === layout &&
    last.version === registryVersion
  ) {
    return last.screen;
  }
  // The hint runs as each question goes, so a throw here would stop the question.
  try {
    const screen = { findings: checkLayoutOnScreen(layout).slice(0, CHECK_LIMITS.FINDINGS) };
    lastScreen = { id: activeLayoutId, layout, version: registryVersion, screen };
    return screen;
  } catch {
    return null;
  }
}

export function layoutOnScreen(screen: LayoutScreen | null): OnScreen | undefined {
  return screen !== null && screen.findings.length > 0 ? 'warnings' : undefined;
}
