import { useLayoutStore } from '@/core/store';
import type { DesignId, LayoutId, OverhangConfig } from '@/core/types';
import { migrateStoredParams } from '@/features/bin-designer';
import type { BinParams, SavedDesign } from '@/features/bin-designer';
import { lentMargin } from '@/shared/utils/marginLedger';
import type { LentMargin } from '@/shared/utils/marginLedger';
import { sameJson } from '@/shared/utils/stableJson';
import { marginWants, marginsKey, withoutStashed } from '../domain/marginWants';
import type { MarginWant } from '../domain/marginWants';

export type BinDesign = SavedDesign & { readonly params: BinParams };

export type Library = Map<DesignId, SavedDesign>;

/** One design that must follow what its bins in the open layout want. */
export interface MarginTask {
  readonly design: BinDesign;
  /** As the design stores them, see {@link heldBy}. */
  readonly wants: readonly MarginWant[];
  /** An extended bin in the stash links to the design and extends again when it leaves. */
  readonly inStash: boolean;
  readonly layoutId: LayoutId;
  readonly nameCopy: (name: string) => string;
  /** Read once for all the designs that an edit moves, and kept up with what the edit writes. */
  readonly library: () => Promise<Library | null>;
}

/** What the bins on screen want from the design now, or null once its layout closed. */
export function liveWants(layoutId: LayoutId, id: DesignId): readonly MarginWant[] | null {
  const { activeLayoutId, layout } = useLayoutStore.getState();
  return activeLayoutId === layoutId ? withoutStashed(marginWants(layout).get(id)) : null;
}

/** `moved`: the margins whose bins this task linked to a copy, so they left the design. */
export function stillWanted(
  { design, wants, layoutId }: MarginTask,
  moved: readonly MarginWant['overhang'][] = []
): boolean {
  const live = liveWants(layoutId, design.id);
  if (live === null) return false;
  const left = wants.filter(({ overhang }) => !moved.some((margin) => sameJson(margin, overhang)));
  return marginsKey(heldBy(design, live)) === marginsKey(left);
}

/**
 * A margin as a load of the design gives it back: a draft gets its width from the design's own
 * walls, so the width that the layout reads, or that an older height gave, never compares equal.
 */
export const asHeld = (
  { params }: Pick<BinDesign, 'params'>,
  overhang: OverhangConfig
): OverhangConfig => migrateStoredParams({ ...params, overhang }).overhang ?? overhang;

/** The overhang that the margin wrote into this design, while the design still has it. */
export function notedMargin(design: Pick<BinDesign, 'id' | 'params'>): LentMargin | null {
  const own = design.params.overhang;
  const noted = lentMargin(design.id);
  return noted !== null && own !== undefined && sameJson(own, asHeld(design, noted.written))
    ? { written: own, previous: noted.previous }
    : null;
}

export const heldBy = (design: BinDesign, wants: readonly MarginWant[]): readonly MarginWant[] =>
  wants.map((want) => {
    const { tooWide: _tooWide, wideOverhang, ...rest } = want;
    if (wideOverhang !== undefined) {
      const overhang = asHeld(design, wideOverhang);
      return sameJson(design.params.overhang, overhang) ? { ...rest, overhang } : want;
    }
    return want.overhang === null ? want : { ...want, overhang: asHeld(design, want.overhang) };
  });
