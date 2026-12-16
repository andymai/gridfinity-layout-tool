import { useShallow } from 'zustand/react/shallow';
import { useLayoutStore } from '@/core/store/layout';
import type { PlateLayout } from '../utils/layoutGenerationInput';

/** The layout fields that the plate builds from; a change to any other field keeps the reference. */
export function usePlateLayout(): PlateLayout {
  return useLayoutStore(
    useShallow((s): PlateLayout => ({
      drawer: s.layout.drawer,
      gridUnitMm: s.layout.gridUnitMm,
      gridUnitMmY: s.layout.gridUnitMmY,
      magnetAnchor: s.layout.magnetAnchor,
      lowProfileBase: s.layout.lowProfileBase,
      printBedSize: s.layout.printBedSize,
      printBedDepth: s.layout.printBedDepth,
      baseplateParams: s.layout.baseplateParams,
    }))
  );
}
