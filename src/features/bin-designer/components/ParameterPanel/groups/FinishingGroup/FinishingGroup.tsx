import { PanelSection } from '@/shared/components/PanelSection';
import { ColorsSection } from '@/features/bin-designer/components/panel/ColorsSection';
import { WallSurfaceSection } from '@/features/bin-designer/components/panel/WallsSection';
import { PhysicalUnitsSection } from '@/features/bin-designer/components/panel/PhysicalUnitsSection';

export function FinishingGroup() {
  return (
    <div className="divide-y divide-stroke-subtle/50">
      <PanelSection helpTarget="bd-colors">
        <ColorsSection />
      </PanelSection>
      <PanelSection helpTarget="bd-wall-style">
        <WallSurfaceSection />
      </PanelSection>
      <PanelSection helpTarget="bd-physical-units">
        <PhysicalUnitsSection />
      </PanelSection>
    </div>
  );
}
