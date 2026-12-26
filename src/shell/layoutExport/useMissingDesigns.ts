import { useCallback, useMemo, useState } from 'react';
import { useLayoutStore } from '@/core/store/layout';
import { useToastStore } from '@/core/store/toast';
import { defaultsForNewDesign } from '@/features/bin-designer/store/helpers';
import { useTranslation } from '@/i18n';
import { captureException, trackEvent } from '@/shared/analytics/posthog';
import { useMutations } from '@/shared/contexts';
import { useCollabMode } from '@/shared/hooks/useCollabMode';
import { createBinDesigns } from './createBinDesigns';
import type { BinDesignsOutcome } from './createBinDesigns';
import { lacksDesigns } from './planBinDesigns';

interface MissingDesigns {
  readonly isCreating: boolean;
  /** Whether a bin has no design and can get one. */
  readonly canCreate: boolean;
  readonly createMissing: () => Promise<void>;
}

export function useMissingDesigns(open: boolean): MissingDesigns {
  const t = useTranslation();
  const mutations = useMutations();
  const [isCreating, setIsCreating] = useState(false);
  const layout = useLayoutStore((s) => s.layout);
  const { isCollaborative } = useCollabMode();
  const canCreate = useMemo(
    () => open && !isCollaborative && lacksDesigns(layout, defaultsForNewDesign()),
    [open, isCollaborative, layout]
  );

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
    if (outcome.left > 0) addToast(t('layoutExport.designsLeft', { count: outcome.left }), 'info');
  }, [mutations, t]);

  return { isCreating, canCreate, createMissing };
}
