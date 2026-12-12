import { PanelSection } from '@/shared/components/PanelSection';
import {
  BaseSection,
  FloorPatternSection,
} from '@/features/bin-designer/components/panel/BaseSection';

export function BaseGroup() {
  return (
    <div className="divide-y divide-stroke-subtle/50">
      <BaseSection />
      <PanelSection helpTarget="bd-floor-pattern">
        <FloorPatternSection />
      </PanelSection>
    </div>
  );
}
