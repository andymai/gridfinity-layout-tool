import { useShallow } from 'zustand/react/shallow';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useTranslation } from '@/i18n';
import { lidValueSummary } from '../panel/LidSection/useLidSection';

/** The rail's summary of the Top group: the lid when there is one, else the stacking lip. */
export function useTopGroupSummary(): string {
  const t = useTranslation();
  const { lid, stackingLip } = useDesignerStore(
    useShallow((s) => ({
      lid: s.params.lid,
      stackingLip: s.params.base.stackingLip,
    }))
  );
  // A lid needs the lip to seat on, so without the lip there is neither.
  if (!stackingLip) return t('binDesigner.lid.summaryDisabled');
  return lid.enabled ? lidValueSummary(lid, t) : t('assembledHeight.stackingLip');
}
