import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLayoutStore } from '@/core/store/layout';
import { useSettingsStore } from '@/core/store/settings';
import type { ExportFileFormat } from '@/shared/types/bin';
import { plateScrewPadMm, type PlateLayout } from '../utils/buildFullParams';
import { exportedParams } from '../utils/plateWarnings';

/**
 * The mount-down screw pad the current plate prints with (see
 * `plateScrewPadMm`). Pass `lowProfileBase` to ask about the plate with the
 * layout's low-profile setting toggled, and `format` to ask about the plate
 * that an export in that format builds.
 */
export function usePlateScrewPadMm(lowProfileBase?: boolean, format?: ExportFileFormat): number {
  const layout = useLayoutStore(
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
  const nozzleSizeMm = useSettingsStore((s) => s.settings.printSettings.nozzleSizeMm);
  return useMemo(
    () =>
      plateScrewPadMm(
        layout.baseplateParams === undefined
          ? layout
          : { ...layout, baseplateParams: exportedParams(layout.baseplateParams, format) },
        nozzleSizeMm,
        lowProfileBase ?? layout.lowProfileBase
      ),
    [layout, nozzleSizeMm, lowProfileBase, format]
  );
}
