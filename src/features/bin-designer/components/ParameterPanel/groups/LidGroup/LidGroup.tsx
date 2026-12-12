import { PanelSection } from '@/shared/components/PanelSection';
import { LidSection } from '@/features/bin-designer/components/panel/LidSection';
import { PullTabSection } from '@/features/bin-designer/components/panel/PullTabSection';
import { HandleSection } from '@/features/bin-designer/components/panel/HandleSection';

export function LidGroup() {
  return (
    <div className="divide-y divide-stroke-subtle/50">
      <PanelSection helpTarget="bd-lid">
        <LidSection />
      </PanelSection>
      <PanelSection helpTarget="bd-pull-tab">
        <PullTabSection />
      </PanelSection>
      <PanelSection helpTarget="bd-handles">
        <HandleSection />
      </PanelSection>
    </div>
  );
}
