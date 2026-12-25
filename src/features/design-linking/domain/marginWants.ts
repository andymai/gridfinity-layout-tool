import { STAGING_ID } from '@/core/constants';
import type { BinId, DesignId, Layout, OverhangConfig } from '@/core/types';
import { DESIGNER_CONSTRAINTS } from '@/shared/constants/bin';
import {
  designKindExtendsToMargin,
  explicitBinOverhang,
  resolveBinOverhang,
} from '@/shared/utils/drawerMargin';
import { linkedDesignFacts } from '@/shared/utils/linkedDesignFacts';
import { overhangBaseSides, resolveOverhang } from '@/shared/utils/overhang';
import { overhangInDesign } from '@/shared/utils/placementTurn';
import { stableJson } from '@/shared/utils/stableJson';

export interface MarginWant {
  readonly binId: BinId;
  /** In the design's own frame. Null: this bin needs no margin from the design. */
  readonly overhang: OverhangConfig | null;
  /** The bin takes a margin that no design can store, so the design keeps its own overhang. */
  readonly tooWide?: true;
}

/** What the bins of a layout want from each design that they link to. */
export type MarginWants = ReadonlyMap<DesignId, readonly MarginWant[]>;

/** Sync drops an overhang past this, and the design's own panel cannot show it. */
const fitsDesign = (overhang: OverhangConfig): boolean =>
  Object.values(overhangBaseSides(resolveOverhang(overhang))).every(
    (side) => side <= DESIGNER_CONSTRAINTS.MAX_OVERHANG
  );

export function marginWants(layout: Layout): MarginWants {
  const wants = new Map<DesignId, MarginWant[]>();
  for (const bin of layout.bins) {
    const id = bin.linkedDesignId;
    if (id === undefined || bin.pairRole === 'rest') continue;
    const stashed = bin.layerId === STAGING_ID;
    // It extends again when it leaves the stash, so its design keeps what it has until then.
    if (stashed && bin.extendToMargin === true) continue;
    const facts = linkedDesignFacts(id);
    if (facts === undefined || !designKindExtendsToMargin(facts.kind)) continue;
    const reach =
      stashed || explicitBinOverhang(bin) !== null
        ? null
        : resolveBinOverhang(bin, layout, facts.kind);
    const size = { width: facts.width ?? bin.width, depth: facts.depth ?? bin.depth };
    const tooWide = reach !== null && !fitsDesign(reach);
    const want: MarginWant = {
      binId: bin.id,
      overhang: reach === null || tooWide ? null : overhangInDesign(reach, bin, size),
      ...(tooWide ? { tooWide } : {}),
    };
    const listed = wants.get(id);
    if (listed) listed.push(want);
    else wants.set(id, [want]);
  }
  return wants;
}

/** The different margins that a design's bins want, without how many bins want each. */
export const marginsKey = (wants: readonly MarginWant[] | undefined): string =>
  [...new Set((wants ?? []).map((want) => (want.tooWide ? 'wide' : stableJson(want.overhang))))]
    .sort()
    .join('|');

/** The designs whose bins want another margin than before, or whose last extended bin left. */
export function movedDesigns(before: MarginWants, after: MarginWants): DesignId[] {
  const left = [...before]
    .filter(([id, wants]) => !after.has(id) && wants.some((want) => want.overhang !== null))
    .map(([id]) => id);
  return [
    ...[...after.keys()].filter((id) => marginsKey(before.get(id)) !== marginsKey(after.get(id))),
    ...left,
  ];
}
