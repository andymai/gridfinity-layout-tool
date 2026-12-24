import { useDisplayedDesigner } from '@/features/bin-designer/store/displayedDesign';
import type { BinParams } from '@/features/bin-designer/types';
import { isMultiColorDesign } from '@/features/bin-designer/utils/multiColorDesign';
import { useShownBackdrop } from '@/shared/components/preview/usePreviewBackgroundSwatch';
import { sceneHighlight, sceneWarning } from '@/shared/utils/sceneHighlight';
import { usePreviewColor } from './usePreviewColor';

/** Every color on the bin, the largest parts first. */
function paintedColors({ featureColors, cutouts, compartments }: BinParams): string[] {
  const { body, lid, base, lip, dividers, scoop, labelTab, text, lidLip } = featureColors;
  const bands = [featureColors.topAccent, featureColors.bottomAccent];
  return [
    ...[body, lid, base, dividers, scoop, labelTab],
    ...Object.values(lip.cells),
    ...cutouts.flatMap((cutout) => cutout.color ?? []),
    ...(compartments.compartmentColors ?? []).flatMap((color) => color ?? []),
    ...bands.flatMap((band) => (band?.enabled ? [band.color] : [])),
    ...Object.values(lidLip?.cells ?? {}),
    text,
  ];
}

function useColorOver(pick: (...around: readonly string[]) => string): string {
  const previewColor = usePreviewColor();
  const backdrop = useShownBackdrop();
  return useDisplayedDesigner(({ params }) =>
    // Slide trays, divider pieces and some lids keep the preview color even then.
    pick(...(isMultiColorDesign(params) ? paintedColors(params) : []), previewColor, backdrop)
  );
}

/**
 * The highlight for ghosts and markers over the 3D bin. They cross several parts
 * and reach past the bin, so it has to stand out from every one and the backdrop.
 */
export const useSceneHighlight = (): string => useColorOver(sceneHighlight);

/** The color for a problem on the 3D bin. */
export const useSceneWarning = (): string => useColorOver(sceneWarning);
