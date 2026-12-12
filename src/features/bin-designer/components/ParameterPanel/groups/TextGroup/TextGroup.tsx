import { PanelSection } from '@/shared/components/PanelSection';
import { useDesignHasText } from '@/features/bin-designer/hooks/useDesignHasText';
import { TypeSection } from '@/features/bin-designer/components/panel/TypeSection';
import { FloorTextSection } from '@/features/bin-designer/components/panel/FloorTextSection';

export function TextGroup() {
  const hasText = useDesignHasText();

  return (
    <div className="divide-y divide-stroke-subtle/50">
      <PanelSection helpTarget="bd-floor-text">
        <FloorTextSection />
      </PanelSection>
      {hasText && (
        <PanelSection helpTarget="bd-type">
          <TypeSection />
        </PanelSection>
      )}
    </div>
  );
}
