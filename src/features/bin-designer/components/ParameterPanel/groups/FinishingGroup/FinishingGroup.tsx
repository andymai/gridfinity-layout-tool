import { PanelSection } from '@/shared/components/PanelSection';
import { useDesignHasText } from '@/features/bin-designer/hooks/useDesignHasText';
import { TypeSection } from '@/features/bin-designer/components/panel/TypeSection';
import { ColorsSection } from '@/features/bin-designer/components/panel/ColorsSection';
import { WallSurfaceSection } from '@/features/bin-designer/components/panel/WallsSection';
import { FloorPatternSection } from '@/features/bin-designer/components/panel/BaseSection';
import { FloorTextSection } from '@/features/bin-designer/components/panel/FloorTextSection';
import { PhysicalUnitsSection } from '@/features/bin-designer/components/panel/PhysicalUnitsSection';

export function FinishingGroup() {
  const hasText = useDesignHasText();

  return (
    <div className="divide-y divide-stroke-subtle/50">
      {hasText && (
        <PanelSection helpTarget="bd-type">
          <TypeSection />
        </PanelSection>
      )}
      <PanelSection helpTarget="bd-colors">
        <ColorsSection />
      </PanelSection>
      <PanelSection helpTarget="bd-wall-style">
        <WallSurfaceSection />
      </PanelSection>
      <PanelSection helpTarget="bd-floor-pattern" className="space-y-4">
        <FloorPatternSection />
        <FloorTextSection />
      </PanelSection>
      <PanelSection helpTarget="bd-physical-units">
        <PhysicalUnitsSection />
      </PanelSection>
    </div>
  );
}
