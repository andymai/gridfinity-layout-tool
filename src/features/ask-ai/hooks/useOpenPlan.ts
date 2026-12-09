import { useCallback } from 'react';
import type { PlanView } from '@/agent/contract';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { isErr } from '@/core/result';
import { leaveOpenLayout } from '@/core/store';
import { clearCloudShareFromURL } from '@/core/storage';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { useToastStore } from '@/core/store/toast';
import { useLayoutActivation } from '@/shared/hooks/useLayoutActivation';
import { useTranslation } from '@/i18n';
import { useAskAiPrefs } from '../store/askAiPrefs';

const PLAN_HASH = '#plan=';

/**
 * Opens a plan in the editor as a shared preview, as its `#plan=` link does
 * in a new tab, so the reader's own layouts do not change until they save it.
 * The open layout saves first: the preview clears Undo, and to leave the
 * preview loads the stored copy.
 */
export function useOpenPlan(): (plan: PlanView) => Promise<boolean> {
  const t = useTranslation();
  const { activateLayout } = useLayoutActivation();
  const setSharedLayoutPreview = useSharedPreviewStore((s) => s.setSharedLayoutPreview);
  const addToast = useToastStore((s) => s.addToast);
  return useCallback(
    async (plan: PlanView) => {
      const at = plan.link.indexOf(PLAN_HASH);
      if (at < 0) return false;
      const { importPlanLink } = await import('@/core/storage/planLinkImport');
      const { layout, unlinked } = await importPlanLink(plan.link.slice(at + PLAN_HASH.length));
      if (layout === null) {
        addToast(t('askAi.plan.failed'), 'error');
        return false;
      }
      const left = await leaveOpenLayout(() => {
        // The importer loads a cloud share from its /l/{id} address again
        // when the app remounts it, which would replace the plan.
        if (useSharedPreviewStore.getState().sharedPreview?.cloudShareId) clearCloudShareFromURL();
        activateLayout(layout, SHARED_PREVIEW_ID, t('askAi.plan.opened', { name: layout.name }));
        setSharedLayoutPreview(
          layout,
          layout.name,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          'plan'
        );
      });
      if (isErr(left)) {
        addToast(t('toast.layoutSaveFailed'), 'error');
        return false;
      }
      if (unlinked > 0) addToast(t('askAi.plan.unlinked'), 'info');
      useAskAiPrefs.getState().markPlanOpened();
      return true;
    },
    [activateLayout, setSharedLayoutPreview, addToast, t]
  );
}
