import { useEffect, useRef } from 'react';
import { useProposalReviewStore } from '@/shared/changes/proposalReview';
import { buildDesignerUrl, dispatchSyntheticPopstate } from '@/shared/hooks/useDesignerRouting';

/**
 * A proposal shows in the tool that it is for, so a review goes there: the
 * layout editor for a layout, the bin designer with the design open for a bin
 * design. It runs at the app root, because a route such as the community
 * gallery has no Ask AI mount.
 */
export function useProposalReviewRoute(isNonLayoutRoute: boolean): void {
  const review = useProposalReviewStore((s) => s.review);
  // Each review is a new object, so a second Review of one proposal goes to its tool again,
  // and a maker who leaves that tool with the review open stays where they went.
  const elsewhere = useRef(isNonLayoutRoute);
  useEffect(() => {
    elsewhere.current = isNonLayoutRoute;
  }, [isNonLayoutRoute]);
  useEffect(() => {
    if (review === null) return;
    if (review.kind === 'design') {
      const { designId } = review;
      const url = buildDesignerUrl(designId);
      if (window.location.pathname + window.location.search === url) return;
      window.history.pushState({ designId }, '', url);
      dispatchSyntheticPopstate();
      return;
    }
    if (!elsewhere.current) return;
    window.history.pushState(null, '', '/');
    dispatchSyntheticPopstate();
  }, [review]);
}
