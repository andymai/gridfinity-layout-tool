import { useCallback } from 'react';
import { useToastStore } from '@/core/store/toast';
import type { BinId } from '@/core/types';
import { useTranslation } from '@/i18n';
import type { DeleteMethod } from '@/shared/analytics/useMLTracking';
import { useMutations } from '@/shared/contexts/MutationsContext';
import { removeBins } from '@/shared/utils/removeBins';

/** `removeBins` for components: one action for every way to delete bins. */
export function useBinRemoval(): (ids: readonly BinId[], method: DeleteMethod) => void {
  const t = useTranslation();
  const addToast = useToastStore((s) => s.addToast);
  const { deleteBins } = useMutations();

  return useCallback(
    (ids, method) => removeBins(ids, method, { deleteBins, addToast, t }),
    [deleteBins, addToast, t]
  );
}
