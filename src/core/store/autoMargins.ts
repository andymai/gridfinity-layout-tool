import { create } from 'zustand';
import type { StoredBaseplateParams } from '@/core/types';

/**
 * The baseplate margins that the app set by itself in this session. A plate with such margins
 * keeps following its drawer, also while they do not meet it, as after a typo in the size.
 */
interface AutoMarginsState {
  readonly marks: ReadonlySet<string>;
}

interface AutoMarginsActions {
  mark: (layoutId: string, ...plates: readonly StoredBaseplateParams[]) => void;
}

export type AutoMarginsStore = AutoMarginsState & AutoMarginsActions;

export const INITIAL_AUTO_MARGINS_STATE: AutoMarginsState = { marks: new Set() };

const markOf = (layoutId: string, plate: StoredBaseplateParams): string =>
  [
    layoutId,
    plate.paddingLeft,
    plate.paddingRight,
    plate.paddingFront,
    plate.paddingBack,
    plate.paddingAnchor ?? '',
  ].join('|');

export const isMarked = (
  marks: ReadonlySet<string>,
  layoutId: string,
  plate: StoredBaseplateParams
): boolean => marks.has(markOf(layoutId, plate));

export const useAutoMarginsStore = create<AutoMarginsStore>((set) => ({
  ...INITIAL_AUTO_MARGINS_STATE,
  mark: (layoutId, ...plates) => {
    set(({ marks }) =>
      plates.every((plate) => isMarked(marks, layoutId, plate))
        ? {}
        : { marks: new Set([...marks, ...plates.map((plate) => markOf(layoutId, plate))]) }
    );
  },
}));
