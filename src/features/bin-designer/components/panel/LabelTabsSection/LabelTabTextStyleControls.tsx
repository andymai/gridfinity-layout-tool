/** The collapsed "tab text" group: the shared size control and a link to Typography. */

import { MoreDisclosure } from '@/shared/components/MoreDisclosure';
import { LabelSizeControl } from '../../controls';
import { jumpToDesignerControl } from '@/features/bin-designer/settingsManifest';
import { DependencyHint } from '../shared';
import type { useLabelTabsSection } from './useLabelTabsSection';
import type { useTranslation } from '@/i18n';

interface LabelTabTextStyleControlsProps {
  state: ReturnType<typeof useLabelTabsSection>['state'];
  handlers: ReturnType<typeof useLabelTabsSection>['handlers'];
  t: ReturnType<typeof useTranslation>;
  title: string;
  summary: string;
  expanded: boolean;
  onExpandedChange: (open: boolean) => void;
}

export function LabelTabTextStyleControls({
  state,
  handlers,
  t,
  title,
  summary,
  expanded,
  onExpandedChange,
}: LabelTabTextStyleControlsProps) {
  return (
    <MoreDisclosure label={title} summary={summary} open={expanded} onOpenChange={onExpandedChange}>
      <div className="space-y-2">
        <LabelSizeControl
          labelClassName="text-xs text-content-tertiary"
          value={state.label.textStyle?.fontSizeOverride}
          onChange={handlers.setTextSize}
          min={state.textDefaults.minFontSize}
          max={state.textDefaults.maxFontSize}
          explainShared
        />
        <DependencyHint
          reason={t('binDesigner.tabText.sharedTypeNote')}
          actionLabel={t('binDesigner.tabText.editTypography')}
          onAction={() => jumpToDesignerControl('bd-type')}
        />
      </div>
    </MoreDisclosure>
  );
}
