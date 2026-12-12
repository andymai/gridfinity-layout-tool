/**
 * Wall thickness: discrete options (multiples of common FDM nozzle sizes) on a
 * snapping slider with tick marks. The wall surface styling (patterns, text)
 * lives in the Finishing group.
 */

import { SnappingSlider } from '../../controls/SnappingSlider';
import { SubHeader } from '../shared';
import { useWallsSection } from './useWallsSection';

export function WallThicknessSection() {
  const { state, handlers, t } = useWallsSection();
  return (
    <div className="space-y-2">
      <SubHeader>{t('binDesigner.style.section.walls')}</SubHeader>
      <SnappingSlider
        label={t('binDesigner.wallThickness')}
        value={state.wallThickness}
        onChange={handlers.handleChange}
        options={state.options}
        unit="mm"
        tip={t('binDesigner.wallThickness.nozzleTip')}
      />
    </div>
  );
}
