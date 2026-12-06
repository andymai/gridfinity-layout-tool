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
  const reviewing = review !== null;
  const designId = review?.kind === 'design' ? review.designId : null;
  // Read at the start of a review only: the route changes as the review goes to its tool, and
  // the maker can leave that tool while the review is open.
  const elsewhere = useRef(isNonLayoutRoute);
  useEffect(() => {
    elsewhere.current = isNonLayoutRoute;
  }, [isNonLayoutRoute]);
  useEffect(() => {
    if (!reviewing) return;
    if (designId !== null) {
      const url = buildDesignerUrl(designId);
      if (window.location.pathname + window.location.search === url) return;
      window.history.pushState({ designId }, '', url);
      dispatchSyntheticPopstate();
      return;
    }
    if (!elsewhere.current) return;
    window.history.pushState(null, '', '/');
    dispatchSyntheticPopstate();
  }, [reviewing, designId]);
}
