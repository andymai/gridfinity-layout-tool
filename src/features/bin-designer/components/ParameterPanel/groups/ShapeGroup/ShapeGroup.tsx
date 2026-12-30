import { PanelSection } from '@/shared/components/PanelSection';
import { DimensionsSection } from '@/features/bin-designer/components/panel/DimensionsSection';
import { OverhangSection } from '@/features/bin-designer/components/panel/OverhangSection';
import { ShapeSection } from '@/features/bin-designer/components/panel/ShapeSection';
import { SlantSection } from '@/features/bin-designer/components/panel/SlantSection';
import { WallThicknessSection } from '@/features/bin-designer/components/panel/WallsSection';
import { WallCutoutsSection } from '@/features/bin-designer/components/panel/WallCutoutsSection';
import { LowFrontSection } from '@/features/bin-designer/components/panel/LowFrontSection';
import { HandleSection } from '@/features/bin-designer/components/panel/HandleSection';
import { PullTabSection } from '@/features/bin-designer/components/panel/PullTabSection';
import { PrintFitSection } from '@/features/bin-designer/components/panel/PrintFitSection';

export function ShapeGroup() {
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
        <div data-help-target="bd-low-front">
          <LowFrontSection />
        </div>
      </PanelSection>
      <PanelSection helpTarget="bd-handles">
        <HandleSection />
      </PanelSection>
      <PanelSection helpTarget="bd-pull-tab">
        <PullTabSection />
      </PanelSection>
      <PanelSection helpTarget="bd-print-fit">
        <PrintFitSection />
      </PanelSection>
    </div>
  );
}
