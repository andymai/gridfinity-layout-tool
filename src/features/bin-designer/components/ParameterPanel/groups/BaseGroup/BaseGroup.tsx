import { PanelSection } from '@/shared/components/PanelSection';
import {
  BaseSection,
  FloorPatternSection,
} from '@/features/bin-designer/components/panel/BaseSection';
import { FloorTextureSection } from '@/features/bin-designer/components/panel/FloorTextureSection';

export function BaseGroup() {
  return (
    <div className="divide-y divide-stroke-subtle/50">
      <BaseSection />
      <PanelSection helpTarget="bd-floor-pattern">
        <FloorPatternSection />
      </PanelSection>
      <PanelSection helpTarget="bd-floor-texture">
        <FloorTextureSection />
      </PanelSection>
    </div>
  );
}
