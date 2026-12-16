import { useShallow } from 'zustand/react/shallow';
import { useLayoutStore } from '@/core/store/layout';
import type { LayoutUnits } from '@/shared/generation/layoutUnits';

/** The open layout's units, as one object that changes only with them. */
export function useLayoutUnits(): LayoutUnits {
  return useLayoutStore(
    useShallow((state) => ({
      gridUnitMm: state.layout.gridUnitMm,
      gridUnitMmY: state.layout.gridUnitMmY,
      heightUnitMm: state.layout.heightUnitMm,
      magnetAnchor: state.layout.magnetAnchor,
      lowProfileBase: state.layout.lowProfileBase,
    }))
  );
}
