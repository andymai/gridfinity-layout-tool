import { Suspense, useState } from 'react';
import { useAskAiStore } from '@/features/ask-ai/store/askAiStore';
import { changeLinkFromURL } from '@/shared/changes/changeLinkFragment';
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
  if (!available && !changesLink) return null;
  return (
    <BackgroundMountBoundary mountName="AskAiMount">
      <Suspense fallback={null}>
        <AskAiMount {...props} />
      </Suspense>
    </BackgroundMountBoundary>
  );
}
