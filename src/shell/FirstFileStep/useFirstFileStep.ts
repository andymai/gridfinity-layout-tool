import { useCallback, useEffect, useState } from 'react';
import { useInteractionStore } from '@/core/store/interaction';
import { useLayoutStore } from '@/core/store/layout';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { useViewStore } from '@/core/store/view';
import { trackEvent } from '@/shared/analytics/posthog';
import { readExportCount } from '@/shared/components/ExportDialog/exportSupportGate';
import { createLocalStorageFlagStore } from '@/shared/hooks/createLocalStorageFlagStore';
import { getGridBins } from '@/shared/utils/bins';
import { getFirstFileStepVariant } from './firstFileStepFlag';

export const FIRST_FILE_MIN_BINS = 5;
export const FIRST_FILE_PAUSE_MS = 20_000;

const store = createLocalStorageFlagStore({ seen: 'gridfinity-first-file-step-seen' });

export const syncFirstFileStepFlags = store.sync;

export interface UseFirstFileStepReturn {
  visible: boolean;
  openExport: () => void;
  dismiss: () => void;
}

export function useFirstFileStep(): UseFirstFileStepReturn {
  const layout = useLayoutStore((s) => s.layout);
  const interacting = useInteractionStore((s) => s.interaction !== null || s.placement !== null);
  const previewing = useSharedPreviewStore((s) => s.sharedPreview !== null);
  const dialogOpen = useViewStore((s) => s.layoutExportOpen || s.printModalOpen);
  const { seen } = store.useFlags();
  const [phase, setPhase] = useState<'waiting' | 'shown' | 'done'>('waiting');

  const enoughBins = getGridBins(layout.bins).length >= FIRST_FILE_MIN_BINS;
  const waiting =
    phase === 'waiting' && !seen && enoughBins && !interacting && !previewing && !dialogOpen;

  // `layout` restarts the wait at each edit, so the card comes at a pause in the work.
  useEffect(() => {
    if (!waiting) return;
    let active = true;
    const timer = window.setTimeout(() => {
      // The lookup counts the person in the test, so it comes after the last condition.
      if (readExportCount() > 0) {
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
  if (phase === 'shown' && dialogOpen) setPhase('done');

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
    visible: phase === 'shown' && enoughBins && !interacting && !previewing && !dialogOpen,
    openExport,
    dismiss,
  };
}
