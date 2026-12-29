import { useCallback } from 'react';
import { trackEvent } from '@/shared/analytics/posthog';
import { createLocalStorageFlagStore } from '@/shared/hooks/createLocalStorageFlagStore';
import { isDevRuntime } from '@/shared/utils/devRuntime';

export type QuickstartDismissMethod = 'got_it' | 'first_edit' | 'escape' | 'chooser';

const store = createLocalStorageFlagStore({
  quickstartSeen: 'gridfinity-designer-quickstart-seen',
});

/**
 * Re-read flags from localStorage into the module cache and notify subscribers.
 * @internal — test utility only
 */
export const syncDesignerFirstRunFlags = store.sync;

export interface UseDesignerFirstRunReturn {
  /** Whether the quickstart card should be shown */
  shouldShowQuickstart: boolean;
  /** Dismiss the quickstart card — records how it was dismissed */
  markQuickstartSeen: (method: QuickstartDismissMethod) => void;
}

export function useDesignerFirstRun(): UseDesignerFirstRunReturn {
  const flags = store.useFlags();

  const isDev = isDevRuntime();

  const shouldShowQuickstart = !isDev && !flags.quickstartSeen;

  const markQuickstartSeen = useCallback(
    (method: QuickstartDismissMethod) => {
      if (flags.quickstartSeen) return;
      store.setFlag('quickstartSeen');
      trackEvent('designer_quickstart_dismissed', { method });
    },
    [flags.quickstartSeen]
  );

  return {
    shouldShowQuickstart,
    markQuickstartSeen,
  };
}
