import { useDisplayedDesigner } from '@/features/bin-designer/store/displayedDesign';
import type { BinParams } from '@/features/bin-designer/types';
import {
  collapseLipCell,
  getZoneColor,
  LIP_CELL_ZONES,
  parseLipCell,
} from '@/features/bin-designer/types/featureColors';
import { sceneHighlight } from '@/shared/utils/color';
import { usePreviewColor } from './usePreviewColor';

type MarkedPart = 'body' | 'labelTab' | 'dividers' | 'scoop' | 'lip' | 'lid';

function lipColors({ base, featureColors }: BinParams): string[] {
  if (!base.stackingLip) return [];
  const { lip } = featureColors;
  return LIP_CELL_ZONES.flatMap((zone) => {
    const cell = parseLipCell(zone);
    // Cells outside the active grid keep a color that nothing is painted in.
    if (!cell || cell.band >= lip.bands) return [];
    return [getZoneColor(featureColors, collapseLipCell(cell.corner, cell.band, lip))];
  });
}

/** Every color a mark on this part can cross. The lid is an object of its own. */
function colorsUnder(params: BinParams, part: MarkedPart): string[] {
  const { featureColors } = params;
  if (part === 'lid') return [featureColors.lid];
  const bands = [featureColors.topAccent, featureColors.bottomAccent];
  return [
    featureColors.body,
    ...bands.flatMap((band) => (band?.enabled ? [band.color] : [])),
    ...(part === 'lip' ? lipColors(params) : [getZoneColor(featureColors, part)]),
  ];
}

/** The highlight for ghosts and markers drawn over one part of the 3D bin. */
export function useSceneHighlight(part: MarkedPart = 'body'): string {
  const previewColor = usePreviewColor();
  return useDisplayedDesigner((s) =>
    sceneHighlight(
      ...(s.params.featureColors.enabled ? colorsUnder(s.params, part) : [previewColor])
    )
  );
}
