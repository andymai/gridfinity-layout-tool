import { useShallow } from 'zustand/react/shallow';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useTranslation } from '@/i18n';
import { isSlideLid } from '@/features/bin-designer/types';
import { lidValueSummary } from '../panel/LidSection/useLidSection';

export function useTopGroupSummary(): string {
  const t = useTranslation();
  const { lid, stackingLip } = useDesignerStore(
    useShallow((s) => ({
      lid: s.params.lid,
      stackingLip: s.params.base.stackingLip,
    }))
  );
  // A sliding lid runs in its own channel; every other lid seats on the lip.
  if (lid.enabled && (stackingLip || isSlideLid(lid))) return lidValueSummary(lid, t);
  return stackingLip ? t('assembledHeight.stackingLip') : t('binDesigner.lid.summaryDisabled');
}
