import { PanelSection } from '@/shared/components/PanelSection';
import { TopRimSection } from '@/features/bin-designer/components/panel/BaseSection';
import { LidSection } from '@/features/bin-designer/components/panel/LidSection';

export function TopGroup() {
  return (
    <div className="divide-y divide-stroke-subtle/50">
      <PanelSection helpTarget="bd-top-rim">
        <TopRimSection />
      </PanelSection>
      <PanelSection helpTarget="bd-lid">
        <LidSection />
      </PanelSection>
    </div>
  );
}
