import { Suspense, useEffect, useState } from 'react';
import { useAskAiStore } from '@/features/ask-ai/store/askAiStore';
import { changeLinkFromURL } from '@/shared/changes/changeLinkFragment';
import { PanelErrorBoundary } from '@/shared/components/PanelErrorBoundary';
import { lazyWithRetry, namedExport } from '@/shared/utils/lazyWithRetry';
import { BackgroundMountBoundary } from '@/shell/BackgroundMountBoundary';
import type { AskAiMountProps } from './AskAiMount';

const AskAiMount = lazyWithRetry(() => import('./AskAiMount').then(namedExport('AskAiMount')));

/**
 * Loads the Ask AI mount only when it can show something: the server turned
 * Ask AI in the app on, or the page opened with a `#changes=` link from the
 * docs. Until then nothing of Ask AI's mount runs, and its code stays out of
 * the startup chunk.
 */
export function LazyAskAiMount(props: AskAiMountProps) {
  const available = useAskAiStore((s) => s.available);
  const [changesLink] = useState(() => changeLinkFromURL() !== null);

  // The mount loads the changes dialog lazily too: start both loads together.
  useEffect(() => {
    if (changesLink) void import('@/features/ask-ai/components/AskAiChangesLink').catch(() => {});
  }, [changesLink]);

  if (!available && !changesLink) return null;
  const mount = (
    <Suspense fallback={null}>
      <AskAiMount {...props} />
    </Suspense>
  );
  // A changes link waits on a dialog, so a miss shows the panel error with its retry.
  // Without one, the closed mount renders nothing, and so does a miss.
  return changesLink ? (
    <PanelErrorBoundary panelName="Ask AI changes">{mount}</PanelErrorBoundary>
  ) : (
    <BackgroundMountBoundary mountName="AskAiMount">{mount}</BackgroundMountBoundary>
  );
}
