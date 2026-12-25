import { useLayoutStore } from '@/core/store';
import type { DesignId, LayoutId } from '@/core/types';
import { migrateParams } from '@/features/bin-designer';
import type { BinParams, SavedDesign } from '@/features/bin-designer';
import { marginWants, marginsKey } from '../domain/marginWants';
import type { MarginWant } from '../domain/marginWants';

export type BinDesign = SavedDesign & { readonly params: BinParams };

/** One design that must follow what its bins in the open layout want. */
export interface MarginTask {
  readonly design: BinDesign;
  /** As the design stores them, see {@link heldBy}. */
  readonly wants: readonly MarginWant[];
  /** Names what the bins wanted when the task started. */
  readonly key: string;
  readonly layoutId: LayoutId;
  readonly nameCopy: (name: string) => string;
}

/** What the bins on screen want from the design now, or null once its layout closed. */
export function liveWants(layoutId: LayoutId, id: DesignId): readonly MarginWant[] | null {
  const { activeLayoutId, layout } = useLayoutStore.getState();
  return activeLayoutId === layoutId ? (marginWants(layout).get(id) ?? []) : null;
}

export function stillWanted({ design, key, layoutId }: MarginTask): boolean {
  const live = liveWants(layoutId, design.id);
  return live !== null && marginsKey(live) === key;
}

/**
 * The margins as a load of the design gives them back: a draft gets its width from the design's own
 * walls, so the width that the layout reads would never compare equal.
 */
export const heldBy = (design: BinDesign, wants: readonly MarginWant[]): readonly MarginWant[] =>
  wants.map((want) =>
    want.overhang === null
      ? want
      : {
          ...want,
          overhang:
            migrateParams({ ...design.params, overhang: want.overhang }).overhang ?? want.overhang,
        }
  );
