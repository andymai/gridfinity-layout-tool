import type { LabelPlateExportOptions } from '@/shared/generation/bridge';
import type { TextStyleDefaults } from '@/shared/types/bin';
import {
  LABEL_PLATE_V1_CHANNELS,
  labelPlateTextMode,
  snapTextDepthToLayers,
} from '@/shared/constants/labelPlates';

export function labelPlateExportOptions(
  textDefaults: TextStyleDefaults,
  layerHeightMm: number,
  textSizeCaptions?: LabelPlateExportOptions['textSizeCaptions']
): LabelPlateExportOptions {
  return {
    textMode: labelPlateTextMode(textDefaults.mode),
    textDepthMm: snapTextDepthToLayers(textDefaults.depth, layerHeightMm),
    textDefaults,
    v1Channels: LABEL_PLATE_V1_CHANNELS,
    ...(textSizeCaptions ? { textSizeCaptions } : {}),
  };
}
