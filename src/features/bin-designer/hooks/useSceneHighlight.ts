import { useDisplayedDesigner } from '@/features/bin-designer/store/displayedDesign';
import type { BinParams } from '@/features/bin-designer/types';
import { isMultiColorDesign } from '@/features/bin-designer/utils/multiColorDesign';
import { usePreviewBackgroundSwatch } from '@/shared/components/preview/usePreviewBackgroundSwatch';
import { sceneHighlight } from '@/shared/utils/sceneHighlight';
import { usePreviewColor } from './usePreviewColor';

function paintedColors({ featureColors, cutouts, compartments }: BinParams): string[] {
  const { body, labelTab, base, scoop, dividers, text, lid, lip, lidLip } = featureColors;
  const bands = [featureColors.topAccent, featureColors.bottomAccent];
  return [
    ...[body, labelTab, base, scoop, dividers, text, lid],
    ...Object.values(lip.cells),
    ...Object.values(lidLip?.cells ?? {}),
    ...bands.flatMap((band) => (band?.enabled ? [band.color] : [])),
    ...cutouts.flatMap((cutout) => cutout.color ?? []),
    ...(compartments.compartmentColors ?? []).flatMap((color) => color ?? []),
  ];
}

/**
 * The highlight for ghosts and markers over the 3D bin. They cross several parts
 * and reach past the bin, so it has to stand out from every one and the backdrop.
 */
export function useSceneHighlight(): string {
  const previewColor = usePreviewColor();
  const backdrop = usePreviewBackgroundSwatch();
  return useDisplayedDesigner(({ params }) =>
    sceneHighlight(
      backdrop,
      ...(isMultiColorDesign(params) ? paintedColors(params) : [previewColor])
    )
  );
}
