import { Suspense, useCallback, useEffect, useState } from 'react';
import { useAskAiStore } from '@/features/ask-ai/store/askAiStore';
import { changeLinkFromURL } from '@/shared/changes/changeLinkFragment';
import { PanelErrorBoundary } from '@/shared/components/PanelErrorBoundary';
import { lazyWithRetry, namedExport } from '@/shared/utils/lazyWithRetry';
import type { AskAiMountProps } from './AskAiMount';

const AskAiMount = lazyWithRetry(() => import('./AskAiMount').then(namedExport('AskAiMount')));

// Commits only together with the mount beside it in one Suspense, so its effect
// tells that the mount rendered.
function OnMounted({ onMounted }: { readonly onMounted: () => void }) {
  useEffect(onMounted, [onMounted]);
  return null;
}

/**
 * Loads the Ask AI mount only when it can show something: the server turned
 * Ask AI in the app on, or the page opened with a `#changes=` link from the
 * docs. Until then nothing of Ask AI's mount runs, and its code stays out of
 * the startup chunk.
 */
export function LazyAskAiMount(props: AskAiMountProps) {
  const available = useAskAiStore((s) => s.available);
  const open = useAskAiStore((s) => s.open);
  const [changesLink] = useState(() => changeLinkFromURL() !== null);
  const [failed, setFailed] = useState(false);
  const recovered = useCallback(() => setFailed(false), []);

  // The mount loads the changes dialog lazily too: start both loads together.
  useEffect(() => {
    if (changesLink) void import('@/features/ask-ai/components/AskAiChangesLink').catch(() => {});
  }, [changesLink]);

  if (!available && !changesLink) return null;
  // A closed mount shows nothing, so a failed one stays out of sight until Ask AI opens.
  if (failed && !open && !changesLink) return null;
  return (
    <PanelErrorBoundary
      panelName={changesLink ? 'Ask AI changes' : 'Ask AI'}
      onError={() => setFailed(true)}
    >
      <Suspense fallback={null}>
        <AskAiMount {...props} />
        <OnMounted onMounted={recovered} />
      </Suspense>
    </PanelErrorBoundary>
  );
}
