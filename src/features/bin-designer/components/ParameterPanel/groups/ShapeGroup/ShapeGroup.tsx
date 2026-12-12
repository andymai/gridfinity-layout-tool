import { useTranslation } from '@/i18n';
import { PanelSection } from '@/shared/components/PanelSection';
import { DimensionsSection } from '@/features/bin-designer/components/panel/DimensionsSection';
import { OverhangSection } from '@/features/bin-designer/components/panel/OverhangSection';
import { ShapeSection } from '@/features/bin-designer/components/panel/ShapeSection';
import { SlantSection } from '@/features/bin-designer/components/panel/SlantSection';
import { WallThicknessSection } from '@/features/bin-designer/components/panel/WallsSection';
import { WallCutoutsSection } from '@/features/bin-designer/components/panel/WallCutoutsSection';
import { HandleSection } from '@/features/bin-designer/components/panel/HandleSection';
import { PullTabSection } from '@/features/bin-designer/components/panel/PullTabSection';
import { SplitOptionsSection } from '@/features/bin-designer/components/panel/SplitOptionsSection';
import { useSplitOptionsSection } from '@/features/bin-designer/components/panel/SplitOptionsSection/useSplitOptionsSection';
import { SlantTooLargeNotice } from '@/features/bin-designer/components/panel/shared';

export function ShapeGroup() {
  const t = useTranslation();
  const { bedFitShown, printFitShown, slantTooLarge, fitsDiagonally, printBedSize } =
    useSplitOptionsSection();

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
      <PanelSection helpTarget="bd-handles">
        <HandleSection />
      </PanelSection>
      <PanelSection helpTarget="bd-pull-tab">
        <PullTabSection />
      </PanelSection>
      {/* No all-clear row when the bin fits: shown when it overruns the bed
          square-on, or while the design's split switch is off. */}
      {printFitShown && (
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
