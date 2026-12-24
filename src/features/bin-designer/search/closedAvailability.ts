import { useLabsStore, useSettingsStore } from '@/core/store';
import { resolveFeatureEnabled } from '@/core/store/labs';
import { useLayoutStore } from '@/core/store/layout';
import { useDesignerStore } from '@/features/bin-designer/store';
import { designHasText } from '@/features/bin-designer/utils/binText';
import { selectCanStartScan } from '@/features/bin-designer/utils/startScan';
import type { ControlAvailabilityContext } from './controlAvailability';

/**
 * The search bar's context for the design that the designer opens to, while no
 * panel shows; null when the designer holds an item that has no bin settings.
 * The split controls follow the print fit that the panel works out, and the
 * tool set entry follows the screen, so this context mounts neither.
 */
export function closedAvailability(): ControlAvailabilityContext | null {
  const state = useDesignerStore.getState();
  const { params, currentDesignId } = state;
  if (state.itemKind !== 'bin') return null;
  const labels =
    currentDesignId === null
      ? []
      : useLayoutStore
          .getState()
          .layout.bins.filter((bin) => bin.linkedDesignId === currentDesignId)
          .map((bin) => bin.label);
  const nozzleSizeMm = useSettingsStore.getState().settings.printSettings.nozzleSizeMm;
  return {
    style: params.style,
    hasText: designHasText(params, labels, nozzleSizeMm),
    splitOptionsShown: false,
    slideTrayEnabled: resolveFeatureEnabled(useLabsStore.getState().preferences, 'sliding_tray'),
    lidEnabled: params.lid.enabled,
    scanAvailable: selectCanStartScan(state),
    toolSetAvailable: false,
  };
}
