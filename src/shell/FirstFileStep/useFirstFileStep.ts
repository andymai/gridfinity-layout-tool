import { useCallback, useEffect, useState } from 'react';
import { useInteractionStore } from '@/core/store/interaction';
import { useLayoutStore } from '@/core/store/layout';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { useViewStore } from '@/core/store/view';
import { trackEvent } from '@/shared/analytics/posthog';
import { hasOpenedExport, hasToolConverted } from '@/shared/analytics/posthog/conversionEvents';
import { readExportCount } from '@/shared/components/ExportDialog/exportCount';
import { createLocalStorageFlagStore } from '@/shared/hooks/createLocalStorageFlagStore';
import { getGridBins } from '@/shared/utils/bins';
import { getFirstFileStepVariant } from './firstFileStepFlag';

export const FIRST_FILE_MIN_BINS = 5;
export const FIRST_FILE_PAUSE_MS = 20_000;

const store = createLocalStorageFlagStore({ seen: 'gridfinity-first-file-step-seen' });

export const syncFirstFileStepFlags = store.sync;

// A quick download opens no window, and the export count also knows downloads from before the milestones.
function knowsAboutFiles(): boolean {
  return hasOpenedExport() || hasToolConverted() || readExportCount() > 0;
}

export interface UseFirstFileStepReturn {
  visible: boolean;
  openExport: () => void;
  dismiss: () => void;
}

export function useFirstFileStep(): UseFirstFileStepReturn {
  const layout = useLayoutStore((s) => s.layout);
  const interacting = useInteractionStore((s) => s.interaction !== null || s.placement !== null);
  const previewing = useSharedPreviewStore((s) => s.sharedPreview !== null);
  const exportOpen = useViewStore((s) => s.layoutExportOpen);
  const paperPlanOpen = useViewStore((s) => s.printModalOpen);
  const { seen } = store.useFlags();
  const [phase, setPhase] = useState<'waiting' | 'shown' | 'done'>('waiting');

  const enoughBins = getGridBins(layout.bins).length >= FIRST_FILE_MIN_BINS;
  const clear = enoughBins && !interacting && !previewing && !exportOpen && !paperPlanOpen;
  const waiting = phase === 'waiting' && !seen && clear;

  // `layout` restarts the wait at each edit, so the card comes at a pause in the work.
  useEffect(() => {
    if (!waiting) return;
    let active = true;
    const timer = window.setTimeout(() => {
      // The lookup counts the person in the test, so it comes after the last condition.
      // Another tab can set the flag after this one read it.
      store.sync();
      if (store.get().seen || knowsAboutFiles()) {
        setPhase('done');
        return;
      }
      void getFirstFileStepVariant().then((variant) => {
        if (!active) return;
        if (variant === 'control') {
          setPhase('done');
          return;
        }
        store.setFlag('seen');
        setPhase('shown');
        trackEvent('first_file_step', { action: 'shown' });
      });
    }, FIRST_FILE_PAUSE_MS);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [waiting, layout]);

  // The person found the export without the card.
  if (phase === 'shown' && exportOpen) setPhase('done');

  const openExport = useCallback(() => {
    setPhase('done');
    trackEvent('first_file_step', { action: 'opened' });
    useViewStore.getState().setLayoutExportOpen(true);
  }, []);

  const dismiss = useCallback(() => {
    setPhase('done');
    trackEvent('first_file_step', { action: 'dismissed' });
  }, []);

  return {
    visible: phase === 'shown' && clear,
    openExport,
    dismiss,
  };
}
