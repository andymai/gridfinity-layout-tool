import { PanelSection } from '@/shared/components/PanelSection';
import { useDesignHasText } from '@/features/bin-designer/hooks/useDesignHasText';
import { TypeSection } from '@/features/bin-designer/components/panel/TypeSection';
import { WallTextSection } from '@/features/bin-designer/components/panel/WallTextSection';
import { LidTextSection } from '@/features/bin-designer/components/panel/LidTextSection';
import { FloorTextSection } from '@/features/bin-designer/components/panel/FloorTextSection';
import { TextLinksSection } from '@/features/bin-designer/components/panel/TextLinksSection';
import { useDesignerStore } from '@/features/bin-designer/store';

export function TextGroup() {
  const hasText = useDesignHasText();
  const lidOn = useDesignerStore((s) => s.params.lid.enabled);

  return (
    <div className="divide-y divide-stroke-subtle/50">
      <PanelSection helpTarget="bd-wall-text">
        <WallTextSection />
      </PanelSection>
      {lidOn && (
        <PanelSection helpTarget="bd-lid-text">
          <LidTextSection />
        </PanelSection>
      )}
      <PanelSection helpTarget="bd-floor-text">
        <FloorTextSection />
      </PanelSection>
      <TextLinksSection />
      {hasText && (
        <PanelSection helpTarget="bd-type">
          <TypeSection />
        </PanelSection>
      )}
    </div>
  );
}
