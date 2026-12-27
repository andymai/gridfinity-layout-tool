import { useEffect, useRef, useState } from 'react';
import { useTranslation } from '@/i18n';
import { useProposalReviewStore } from '@/shared/changes/proposalReview';
import type { LayoutProposalReview } from '@/shared/changes/proposalReview';
import { useLayoutSwitcher } from '@/shared/hooks';
import { openChangeSet } from '../../utils/openChangeLink';
import { AskAiChangeSetDialog } from '../AskAiChangeSetDialog';
import type { ChangeSetSource } from '../AskAiChangeSetDialog';

/**
 * A proposal from an assistant that the maker reviews from the inbox. The app
 * opens the layout that it is for, shows the changes on it as it is now, and
 * applies them as one edit only when the maker says so.
 */
export function AskAiProposalReview() {
  const t = useTranslation();
  const current = useProposalReviewStore((s) => s.review);
  const review = current?.kind === 'layout' ? current : null;
  const endReview = useProposalReviewStore((s) => s.endReview);
  const { switchLayout } = useLayoutSwitcher();
  const switchRef = useRef(switchLayout);
  useEffect(() => {
    switchRef.current = switchLayout;
  }, [switchLayout]);
  const [opened, setOpened] = useState<{
    readonly review: LayoutProposalReview;
    readonly source: ChangeSetSource;
  } | null>(null);

  useEffect(() => {
    if (review === null) return;
    let live = true;
    void openChangeSet(review.changeSet, (id) => switchRef.current(id), 'proposalNoLayout').then(
      (source) => {
        if (!live || source.kind === 'reloading') return;
        if (source.kind === 'kept') endReview();
        else setOpened({ review, source });
      }
    );
    return () => {
      live = false;
    };
  }, [review, endReview]);

  // A layout that still opens belongs to no proposal on screen yet.
  if (review === null || opened?.review !== review) return null;
  return (
    <AskAiChangeSetDialog
      source={opened.source}
      open
      title={t('askAi.proposal.title')}
      appliedMessage={t('askAi.proposal.applied')}
      onClose={endReview}
      onApplied={review.onApplied}
    />
  );
}
