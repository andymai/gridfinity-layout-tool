import { useCallback } from 'react';
import { batch } from '@/core/cqrs';
import { isOk } from '@/core/result';
import { useToastStore } from '@/core/store/toast';
import type { BinId, LayerId } from '@/core/types';
import { useMutations } from '@/shared/contexts/MutationsContext';
import { useTranslation } from '@/i18n';

/** Puts stashed bins back where they were, on `layerId`, and says how many fit. */
export function useRestoreFromStash(): (ids: readonly BinId[], layerId: LayerId) => void {
  const t = useTranslation();
  const addToast = useToastStore((s) => s.addToast);
  const { restoreBinsFromStaging } = useMutations();

  return useCallback(
    (ids, layerId) => {
      const total = ids.length;
      const result = batch(() => restoreBinsFromStaging([...ids], layerId));
      const restored = isOk(result) ? result.value : 0;
      if (restored === total) {
        addToast(t('toast.restoredFromStaging', { count: restored }), 'success');
      } else {
        addToast(
          t('toast.restoredFromStagingPartial', { restored, total, skipped: total - restored }),
          'info'
        );
      }
    },
    [restoreBinsFromStaging, addToast, t]
  );
}
