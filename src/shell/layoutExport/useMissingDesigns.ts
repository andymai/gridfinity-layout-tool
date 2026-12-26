import { useCallback, useState } from 'react';
import { useToastStore } from '@/core/store/toast';
import { useTranslation } from '@/i18n';
import { captureException, trackEvent } from '@/shared/analytics/posthog';
import { useMutations } from '@/shared/contexts';
import { createBinDesigns } from './createBinDesigns';
import type { BinDesignsOutcome } from './createBinDesigns';

interface MissingDesigns {
  readonly isCreating: boolean;
  /** Bins that the last run could make no design for. */
  readonly left: number;
  readonly createMissing: () => Promise<void>;
}

export function useMissingDesigns(): MissingDesigns {
  const t = useTranslation();
  const mutations = useMutations();
  const [isCreating, setIsCreating] = useState(false);
  const [left, setLeft] = useState(0);

  const createMissing = useCallback(async (): Promise<void> => {
    const { addToast } = useToastStore.getState();
    setIsCreating(true);
    const outcome: BinDesignsOutcome = await createBinDesigns(mutations, (name) =>
      t('designLinking.marginCopyName', { name })
    ).catch((error: unknown) => {
      captureException(error instanceof Error ? error : new Error(String(error)), {
        source: 'bin_designs',
      });
      return { kind: 'failed' };
    });
    setIsCreating(false);
    if (outcome.kind === 'failed') {
      addToast(t('layoutExport.designsFailed'), 'error');
      return;
    }
    if (outcome.kind === 'linked') {
      const { designs, bins } = outcome;
      trackEvent('bin_designs_created', { source: 'layout_export', designs, bins });
      addToast(t('layoutExport.designsLinked', { count: designs }), 'success');
    }
    setLeft(outcome.left);
    if (outcome.left > 0) addToast(t('layoutExport.designsLeft', { count: outcome.left }), 'info');
  }, [mutations, t]);

  return { isCreating, left, createMissing };
}
