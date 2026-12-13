import { useLayoutStore } from '@/core/store/layout';
import { useSettingsStore } from '@/core/store/settings';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import type { StoredBaseplateParams } from '@/core/types';
import { layoutGenerationInput } from '../utils/layoutGenerationInput';
import type { StoredGenerationInput } from '../utils/layoutGenerationInput';
import { useBaseplatePageStore } from '../store/baseplatePageStore';

export type { StoredGenerationInput };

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

/**
 * The generation input of the shown plate, with a previewed grid shift while
 * one shows. Given settings build on the drawer's live shift instead, since a
 * caller that names settings asks about the layout's own plate.
 */
export function storedGenerationInput(stored?: StoredBaseplateParams): StoredGenerationInput {
  const page = useBaseplatePageStore.getState();
  return layoutGenerationInput(
    useLayoutStore.getState().layout,
    stored ?? shownBaseplateParams(),
    useSettingsStore.getState().settings.printSettings.nozzleSizeMm,
    stored === undefined ? page.previewGridShift : null,
    stored === undefined ? page.previewLowProfile : null
  );
}
