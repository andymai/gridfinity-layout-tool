import { PanelSection } from '@/shared/components/PanelSection';
import { LidSection } from '../../../panel/LidSection';
import { PullTabSection } from '../../../panel/PullTabSection';
import { HandleSection } from '../../../panel/HandleSection';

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
