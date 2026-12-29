import { createElement, useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { PlanView } from '@/agent/contract';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { isErr } from '@/core/result';
import { leaveOpenLayout, useLayoutStore } from '@/core/store';
import { clearCloudShareFromURL } from '@/core/storage';
import { isPlanPreview, useSharedPreviewStore } from '@/core/store/sharedPreview';
import { useToastStore } from '@/core/store/toast';
import { ConfirmDialog } from '@/design-system';
import { useLayoutActivation } from '@/shared/hooks/useLayoutActivation';
import { useTranslation } from '@/i18n';
import { mayLeavePreview, previewEdited, withEditsDropped } from '@/shared/utils/previewEdits';
import { addPreviewEntry } from '@/shared/utils/previewEntry';
import { useAskAiPrefs } from '../store/askAiPrefs';
import { offerUpdate } from '../utils/offerUpdate';

const PLAN_HASH = '#plan=';

export interface OpenPlan {
  readonly openPlan: (plan: PlanView) => Promise<boolean>;
  readonly replaceDialog: ReactNode;
}

const openPlanEdited = (): boolean =>
  isPlanPreview(useLayoutStore.getState().activeLayoutId) && previewEdited();

/**
 * Opens a plan in the editor as a shared preview, as its `#plan=` link does
 * in a new tab, so the reader's own layouts do not change until they save it.
 * The open layout saves first: the preview clears Undo, and to leave the
 * preview loads the stored copy.
 */
export function useOpenPlan(): OpenPlan {
  const t = useTranslation();
  const { activateLayout } = useLayoutActivation();
  const setSharedLayoutPreview = useSharedPreviewStore((s) => s.setSharedLayoutPreview);
  const addToast = useToastStore((s) => s.addToast);
  const [asking, setAsking] = useState<{ readonly answer: (replace: boolean) => void } | null>(
    null
  );

  useEffect(() => () => asking?.answer(false), [asking]);

  const confirmReplace = useCallback(
    (): Promise<boolean> => new Promise<boolean>((answer) => setAsking({ answer })),
    []
  );

  const settle = (replace: boolean): void => {
    asking?.answer(replace);
    setAsking(null);
  };

  const openPlan = useCallback(
    async (plan: PlanView) => {
      const at = plan.link.indexOf(PLAN_HASH);
      if (at < 0) return false;
      const { importPlanLink } = await import('@/core/storage/planLinkImport');
      const { layout, problem, unlinked, noLipBins } = await importPlanLink(
        plan.link.slice(at + PLAN_HASH.length)
      );
      if (layout === null) {
        if (problem === 'newer-version') offerUpdate(t);
        else addToast(t('askAi.plan.failed'), 'error');
        return false;
      }
      if (!(await (openPlanEdited() ? confirmReplace() : mayLeavePreview()))) return false;
      const preview = { isOpen: false };
      const open = (): void => {
        if (previewEdited()) return;
        preview.isOpen = true;
        // The importer loads a cloud share from its /l/{id} address again
        // when the app remounts it, which would replace the plan.
        if (useSharedPreviewStore.getState().sharedPreview?.cloudShareId) clearCloudShareFromURL();
        addPreviewEntry();
        activateLayout(layout, SHARED_PREVIEW_ID, t('askAi.plan.opened', { name: layout.name }));
        setSharedLayoutPreview(
          layout,
          layout.name,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          'plan',
          noLipBins
        );
      };
      const left = await withEditsDropped(() => leaveOpenLayout(open));
      if (isErr(left)) {
        addToast(t('toast.layoutSaveFailed'), 'error');
        return false;
      }
      if (!preview.isOpen) return false;
      if (unlinked > 0) addToast(t('askAi.plan.unlinked'), 'info');
      useAskAiPrefs.getState().markPlanOpened();
      return true;
    },
    [activateLayout, setSharedLayoutPreview, addToast, t, confirmReplace]
  );

  const replaceDialog = createElement(ConfirmDialog, {
    isOpen: asking !== null,
    title: t('askAi.plan.replace.title'),
    message: t('askAi.plan.replace.message'),
    confirmText: t('askAi.plan.replace.confirm'),
    cancelText: t('askAi.plan.replace.keep'),
    destructive: true,
    onConfirm: () => settle(true),
    onCancel: () => settle(false),
  });

  return { openPlan, replaceDialog };
}
