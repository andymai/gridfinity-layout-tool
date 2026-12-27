import { useMemo } from 'react';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { useSettingsStore } from '@/core/store/settings';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import { useBaseplatePageStore } from '../store/baseplatePageStore';
import { layoutGenerationInput } from '../utils/layoutGenerationInput';
import { usePlateLayout } from './usePlateLayout';

/**
 * `storedGenerationInput().params` for a component: what the plate on screen is built from.
 * `split` is false for the same plate as it exports in one piece.
 */
export function useShownPlateParams(split = true): ResolvedBaseplateParams {
  const layout = usePlateLayout();
  const nozzleSizeMm = useSettingsStore((s) => s.settings.printSettings.nozzleSizeMm);
  const previewParams = useBaseplatePageStore((s) => s.previewParams);
  const gridShift = useBaseplatePageStore((s) => s.previewGridShift);
  const lowProfile = useBaseplatePageStore((s) => s.previewLowProfile);
  return useMemo(() => {
    const stored = previewParams ?? layout.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS;
    return layoutGenerationInput(layout, stored, nozzleSizeMm, gridShift, lowProfile, split).params;
  }, [layout, previewParams, nozzleSizeMm, gridShift, lowProfile, split]);
}
