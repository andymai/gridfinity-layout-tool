import { Suspense, useCallback, useEffect, useState } from 'react';
import { Button } from '@/design-system';
import { useAskAiStore } from '@/features/ask-ai/store/askAiStore';
import { useTranslation } from '@/i18n';
import { changeLinkFromURL, settleChangeLink } from '@/shared/changes/changeLinkFragment';
import { useProposalReviewStore } from '@/shared/changes/proposalReview';
import { PanelErrorBoundary } from '@/shared/components/PanelErrorBoundary';
import { lazyWithRetry, namedExport } from '@/shared/utils/lazyWithRetry';
import type { AskAiMountProps } from './AskAiMount';

const AskAiMount = lazyWithRetry(() => import('./AskAiMount').then(namedExport('AskAiMount')));

// A phone or a tablet shows the mount below the full-height page, where an
// inline error is out of sight, so the error sits at the bottom of the screen.
const FAILED_SHEET =
  'fixed inset-x-0 bottom-0 z-50 flex flex-col items-center border-t border-stroke-subtle bg-surface pb-4 shadow-[var(--shadow-floating)]';

// Commits only together with the mount beside it in one Suspense, so its effect
// tells that the mount rendered.
function OnMounted({ onMounted }: { readonly onMounted: () => void }) {
  useEffect(onMounted, [onMounted]);
  return null;
}

/**
 * Loads the Ask AI mount only when it can show something: Ask AI is on for
 * this reader (the server's app door and the Show Ask AI setting), or the page opened
 * with a `#changes=` link from the docs, or the maker reviews a proposal. Until then nothing of Ask AI's mount
 * runs, and its code stays out of the startup chunk.
 */
export function LazyAskAiMount(props: AskAiMountProps) {
  const t = useTranslation();
  const available = useAskAiStore((s) => s.available);
  const open = useAskAiStore((s) => s.open);
  const setOpen = useAskAiStore((s) => s.setOpen);
  const [changesLink] = useState(() => changeLinkFromURL() !== null);
  const reviewing = useProposalReviewStore((s) => s.review !== null);
  // Changes that wait for the reader, from a link of the docs or from the proposal inbox.
  const changes = changesLink || reviewing;
  const [failed, setFailed] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const recovered = useCallback(() => setFailed(false), []);

  // A failed mount that the reader closed gets a new try with each review.
  useEffect(
    () =>
      useProposalReviewStore.subscribe((state, before) => {
        if (state.review === null || state.review === before.review) return;
        setFailed(false);
        setDismissed(false);
      }),
    []
  );

  // The mount loads the changes dialog lazily too: start both loads together.
  useEffect(() => {
    if (changesLink) void import('@/features/ask-ai/components/AskAiChangesLink').catch(() => {});
  }, [changesLink]);

  if (!available && !changes) return null;
  // A closed mount shows nothing, so a failed one stays out of sight until Ask AI opens.
  // A failed changes link shows until the reader closes it.
  if (failed && !open && (!changes || dismissed)) return null;
  const sheet = failed && (props.variant === 'phone' || props.variant === 'tablet');
  return (
    // One element in both states, so the boundary keeps its state when the class changes.
    <div className={sheet ? FAILED_SHEET : 'contents'}>
      <PanelErrorBoundary
        panelName={changes ? 'Ask AI changes' : 'Ask AI'}
        onError={() => setFailed(true)}
      >
        <Suspense fallback={null}>
          <AskAiMount {...props} />
          <OnMounted onMounted={recovered} />
        </Suspense>
      </PanelErrorBoundary>
      {sheet && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setOpen(false);
            setDismissed(true);
            // As the changes dialog's own Close does, so a remount does not offer the link again.
            if (changesLink) settleChangeLink();
            useProposalReviewStore.getState().endReview();
          }}
        >
          {t('common.close')}
        </Button>
      )}
    </div>
  );
}
