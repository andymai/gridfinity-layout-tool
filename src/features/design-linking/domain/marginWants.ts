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
  readonly tooWide?: true;
  readonly wideOverhang?: OverhangConfig;
  /** The bin extends again when it leaves the stash, so until then it asks for no change. */
  readonly stashed?: true;
}

/** What the bins of a layout want from each design that they link to. */
export type MarginWants = ReadonlyMap<DesignId, readonly MarginWant[]>;

const fitsDesign = (overhang: OverhangConfig): boolean =>
  Object.values(overhangBaseSides(resolveOverhang(overhang))).every(
    (side) => side <= DESIGNER_CONSTRAINTS.MAX_OVERHANG
  );

export function marginWants(layout: Layout): MarginWants {
  const wants = new Map<DesignId, MarginWant[]>();
  for (const bin of layout.bins) {
    const id = bin.linkedDesignId;
    if (id === undefined || bin.pairRole === 'rest') continue;
    const facts = linkedDesignFacts(id);
    if (facts === undefined || !designKindExtendsToMargin(facts.kind)) continue;
    const stashed = bin.layerId === STAGING_ID;
    const reach =
      stashed || explicitBinOverhang(bin) !== null
        ? null
        : resolveBinOverhang(bin, layout, facts.kind);
    const size = { width: facts.width ?? bin.width, depth: facts.depth ?? bin.depth };
    const tooWide = reach !== null && !fitsDesign(reach);
    const overhang = reach === null ? null : overhangInDesign(reach, bin, size);
    const want: MarginWant = {
      binId: bin.id,
      overhang: tooWide ? null : overhang,
      ...(tooWide && overhang !== null ? { tooWide, wideOverhang: overhang } : {}),
      ...(stashed && bin.extendToMargin === true ? { stashed } : {}),
    };
    const listed = wants.get(id);
    if (listed) listed.push(want);
    else wants.set(id, [want]);
  }
  return wants;
}

export const withoutStashed = (wants: readonly MarginWant[] = []): readonly MarginWant[] =>
  wants.filter((want) => want.stashed !== true);

/** The different margins that a design's bins want, without how many bins want each. */
export const marginsKey = (wants: readonly MarginWant[] | undefined): string =>
  [
    ...new Set(
      withoutStashed(wants).map((want) =>
        want.wideOverhang ? `wide ${stableJson(want.wideOverhang)}` : stableJson(want.overhang)
      )
    ),
  ]
    .sort()
    .join('|');

/** The designs whose bins want another margin than before, or whose last extended bin left. */
export function movedDesigns(before: MarginWants, after: MarginWants): DesignId[] {
  const left = [...before]
    .filter(
      ([id, wants]) =>
        !after.has(id) &&
        wants.some(({ overhang, tooWide, stashed }) => overhang !== null || tooWide || stashed)
    )
    .map(([id]) => id);
  const changed = [...after]
    .filter(
      ([id, wants]) =>
        withoutStashed(wants).length > 0 && marginsKey(before.get(id)) !== marginsKey(wants)
    )
    .map(([id]) => id);
  return [...changed, ...left];
}
