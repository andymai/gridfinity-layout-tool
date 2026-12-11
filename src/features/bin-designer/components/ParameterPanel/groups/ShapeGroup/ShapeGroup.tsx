import { useTranslation } from '@/i18n';
import { PanelSection } from '@/shared/components/PanelSection';
import { DimensionsSection } from '../../../panel/DimensionsSection';
import { OverhangSection } from '../../../panel/OverhangSection';
import { ShapeSection } from '../../../panel/ShapeSection';
import { SlantSection } from '../../../panel/SlantSection';
import { WallThicknessSection } from '../../../panel/WallsSection';
import { WallCutoutsSection } from '../../../panel/WallCutoutsSection';
import { SplitOptionsSection } from '../../../panel/SplitOptionsSection';
import { useSplitOptionsSection } from '../../../panel/SplitOptionsSection/useSplitOptionsSection';
import { SlantTooLargeNotice } from '../../../panel/shared';

export function ShapeGroup() {
  const t = useTranslation();
  const { bedFitShown, slantTooLarge, fitsDiagonally, printBedSize } = useSplitOptionsSection();

  return (
    <div className="divide-y divide-stroke-subtle/50">
      <PanelSection helpTarget="bd-dimensions">
        <DimensionsSection />
      </PanelSection>
      <PanelSection className="space-y-3">
        <div data-help-target="bd-overhang">
          <OverhangSection />
        </div>
        <div data-help-target="bd-shape">
          <ShapeSection />
        </div>
        <div data-help-target="bd-slant">
          <SlantSection />
        </div>
      </PanelSection>
      <PanelSection className="space-y-3">
        <div data-help-target="bd-walls">
          <WallThicknessSection />
        </div>
        <div data-help-target="bd-wall-cutouts">
          <WallCutoutsSection />
        </div>
      </PanelSection>
      {/* No all-clear row when the bin fits: shown when it overruns the bed
          square-on, or while the design's split switch is off. */}
      {(bedFitShown || slantTooLarge || fitsDiagonally) && (
        <PanelSection helpTarget="bd-print-fit" className="space-y-3">
          {slantTooLarge ? (
            <SlantTooLargeNotice width={printBedSize.width} depth={printBedSize.depth} />
          ) : (
            <>
              {fitsDiagonally && (
                <p className="text-label text-content-tertiary">
                  {t('binDesigner.printFit.fitsDiagonally', {
                    width: printBedSize.width,
                    depth: printBedSize.depth,
                  })}
                </p>
              )}
              {bedFitShown && <SplitOptionsSection />}
            </>
          )}
        </PanelSection>
      )}
    </div>
  );
}
