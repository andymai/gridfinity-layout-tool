import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { Layout, Mm, GridUnits, HeightUnits } from '@/core/types';
import { createCoreActions } from './coreActions';
import type { LayoutState } from './types';

export type { EditSource } from './types';

/**
 * Empty placeholder layout used as the initial state.
 *
 * Pure literal — calls no imported functions. This matters because Zustand
 * runs the store creator eagerly at module-init, and any cross-module
 * function call there can hit undefined imported bindings under chunk-level
 * static-import cycles (see). The real layout is loaded via
 * `importLayout` during app bootstrap (main.tsx).
 *
 * Branded-type casts (Mm, GridUnits, HeightUnits) are used directly because
 * the branded-types module's runtime exports are identity functions; using
 * casts keeps this declaration a true literal with no function calls.
 */
const PLACEHOLDER_LAYOUT: Layout = {
  version: '1.0',
  name: '',
  drawer: { width: 0 as GridUnits, depth: 0 as GridUnits, height: 0 as HeightUnits },
  // Literal, not CONSTRAINTS.PRINT_BED_MM_DEFAULT: PLACEHOLDER_LAYOUT is built at
  // module-init, and reading an imported @/core/constants binding at init risks
  // the chunk static-import-cycle undefined read.
  printBedSize: 256 as Mm,
  gridUnitMm: 42 as Mm,
  heightUnitMm: 7 as Mm,
  categories: [],
  layers: [],
  bins: [],
};

/**
 * Layout store — the single source of truth for the active layout's data model.
 * Edits go through the command bus (`useMutations`), which the undo steps and
 * the events come from. The exceptions are the baseplate page's own writes,
 * which make no undo step.
 */
export const useLayoutStore = create<LayoutState>()(
  immer((set) => {
    const setLocal = (fn: (state: LayoutState) => void): void => {
      set((state) => {
        fn(state);
        state.lastEditSource = 'local';
      });
    };

    return {
      layout: PLACEHOLDER_LAYOUT,
      activeLayoutId: null,
      lastEditSource: null,
      plateLoads: 0,

      ...createCoreActions(setLocal, set),
    };
  })
);
