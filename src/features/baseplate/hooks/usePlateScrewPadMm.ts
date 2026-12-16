import { useMemo } from 'react';
import { useSettingsStore } from '@/core/store/settings';
import type { ExportFileFormat } from '@/shared/types/bin';
import { plateScrewPadMm } from '../utils/layoutGenerationInput';
import { exportedParams } from '../utils/plateWarnings';
import { usePlateLayout } from './usePlateLayout';

/**
 * The mount-down screw pad the current plate prints with (see
 * `plateScrewPadMm`). Pass `lowProfileBase` to ask about the plate with the
 * layout's low-profile setting toggled, and `format` to ask about the plate
 * that an export in that format builds.
 */
export function usePlateScrewPadMm(lowProfileBase?: boolean, format?: ExportFileFormat): number {
  const layout = usePlateLayout();
  const nozzleSizeMm = useSettingsStore((s) => s.settings.printSettings.nozzleSizeMm);
  return useMemo(
    () =>
      plateScrewPadMm(
        layout.baseplateParams === undefined
          ? layout
          : { ...layout, baseplateParams: exportedParams(layout.baseplateParams, format) },
        nozzleSizeMm,
        lowProfileBase
      ),
    [layout, nozzleSizeMm, lowProfileBase, format]
  );
}
