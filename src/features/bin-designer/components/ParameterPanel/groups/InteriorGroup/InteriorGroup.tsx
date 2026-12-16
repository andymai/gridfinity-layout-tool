import { useShallow } from 'zustand/react/shallow';
import { useTranslation } from '@/i18n';
import { PanelSection } from '@/shared/components/PanelSection';
import { useDesignerStore } from '@/features/bin-designer/store';
import { jumpToDesignerControl } from '@/features/bin-designer/settingsManifest';
import { FeatureGate } from '@/features/bin-designer/components/panel/FeatureGate';
import { DependencyHint } from '@/features/bin-designer/components/panel/shared';
import { InteriorSection } from '@/features/bin-designer/components/panel/InteriorSection';
import { LabelTabsSection } from '@/features/bin-designer/components/panel/LabelTabsSection';
import { LabelSlotsSection } from '@/features/bin-designer/components/panel/WallsSection';
import { InteriorFilletSection } from '@/features/bin-designer/components/panel/InteriorFilletSection';
import { ScoopSection } from '@/features/bin-designer/components/panel/ScoopSection';
import { KnifeRestSection } from '@/features/bin-designer/components/panel/KnifeRestSection';
import { SlideTraySection } from '@/features/bin-designer/components/panel/SlideTraySection';
import { customShapeGate } from '@/features/bin-designer/utils/controlLocks';

export function InteriorGroup() {
  const t = useTranslation();
  const { showLabelTabs, footprintGate } = useDesignerStore(
    useShallow((s) => ({
      showLabelTabs: s.params.style === 'standard',
      footprintGate: customShapeGate(s.params, t),
    }))
  );

  const footprintFix =
    footprintGate !== undefined ? (
      <DependencyHint
        reason={footprintGate}
        actionLabel={t('binDesigner.dependency.editFootprint')}
        onAction={() => jumpToDesignerControl('bd-shape')}
      />
    ) : null;

  return (
    <div className="divide-y divide-stroke-subtle/50">
      <PanelSection helpTarget="bd-interior">
        {/* Per-mode gating lives inside InteriorSection: Solid (cutouts) stays
            interactive on custom shapes; Standard/Slotted remain gated. */}
        <InteriorSection />
      </PanelSection>
      {showLabelTabs && (
        <PanelSection helpTarget="bd-label-tabs">
          {footprintFix}
          <FeatureGate disabled={footprintGate !== undefined} reason={footprintGate ?? ''}>
            <LabelTabsSection />
          </FeatureGate>
        </PanelSection>
      )}
      <PanelSection helpTarget="bd-label-slots">
        <LabelSlotsSection />
      </PanelSection>
      <PanelSection helpTarget="bd-interior-fillet">
        <InteriorFilletSection />
      </PanelSection>
      <PanelSection helpTarget="bd-scoop">
        {footprintFix}
        <FeatureGate disabled={footprintGate !== undefined} reason={footprintGate ?? ''}>
          <ScoopSection />
        </FeatureGate>
      </PanelSection>
      <PanelSection helpTarget="bd-knife-rest">
        <KnifeRestSection />
      </PanelSection>
      <SlideTraySection />
    </div>
  );
}
