import { useLayoutStore } from '@/core/store/layout';
import { useSettingsStore } from '@/core/store/settings';
import { effectiveGridUnitMmY } from '@/core/types';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import type { StoredBaseplateParams } from '@/core/types';
import { buildFullParams } from '../utils/buildFullParams';
import { useBaseplatePageStore } from '../store/baseplatePageStore';

export interface StoredGenerationInput {
  readonly params: ResolvedBaseplateParams;
  readonly bedWidthMm: number;
  readonly bedDepthMm: number;
}

/**
 * The settings that the plate builds from: a preview of proposed settings
 * while one shows, or the layout's own. The triggers follow the preview too,
 * so its end with the same values builds nothing.
 */
export function shownBaseplateParams(): StoredBaseplateParams {
  return (
    useBaseplatePageStore.getState().previewParams ??
    useLayoutStore.getState().layout.baseplateParams ??
    DEFAULT_BASEPLATE_PARAMS
  );
}

/** The generation input of the shown settings, or of the given ones. */
export function storedGenerationInput(
  stored: StoredBaseplateParams = shownBaseplateParams()
): StoredGenerationInput {
  const { layout } = useLayoutStore.getState();
  const bedWidthMm = layout.printBedSize;
  const bedDepthMm = layout.printBedDepth ?? layout.printBedSize;
  const params = buildFullParams(
    stored,
    layout.drawer.width,
    layout.drawer.depth,
    layout.gridUnitMm,
    layout.drawer.fractionalEdgeX ?? 'end',
    layout.drawer.fractionalEdgeY ?? 'end',
    useSettingsStore.getState().settings.printSettings.nozzleSizeMm,
    layout.drawer.outline,
    layout.magnetAnchor,
    effectiveGridUnitMmY(layout),
    layout.drawer.gridShiftX ?? 0,
    layout.drawer.gridShiftY ?? 0,
    layout.lowProfileBase,
    { widthMm: bedWidthMm, depthMm: bedDepthMm }
  );
  return { params, bedWidthMm, bedDepthMm };
}
