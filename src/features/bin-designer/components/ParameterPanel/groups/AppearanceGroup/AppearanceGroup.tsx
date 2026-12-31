import { PanelSection } from '@/shared/components/PanelSection';
import { ColorsSection } from '@/features/bin-designer/components/panel/ColorsSection';
import { WallSurfaceSection } from '@/features/bin-designer/components/panel/WallsSection';
import { WallTextureSection } from '@/features/bin-designer/components/panel/WallTextureSection';

export function AppearanceGroup() {
  return (
    <div className="divide-y divide-stroke-subtle/50">
      <PanelSection helpTarget="bd-wall-style">
        <WallSurfaceSection />
      </PanelSection>
      <PanelSection helpTarget="bd-wall-texture">
        <WallTextureSection />
      </PanelSection>
      <PanelSection helpTarget="bd-colors">
        <ColorsSection />
      </PanelSection>
    </div>
  );
}
