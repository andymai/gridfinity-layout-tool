import { useEffect } from 'react';
import { useProposalReviewStore } from '@/shared/changes/proposalReview';
import { dispatchSyntheticPopstate } from '@/shared/hooks/useDesignerRouting';

/**
 * A proposal shows on its layout, so a review that starts on another route
 * goes to the layout editor. It runs at the app root, because a route such as
 * the community gallery has no Ask AI mount.
 */
export function useProposalReviewRoute(isNonLayoutRoute: boolean): void {
  const reviewing = useProposalReviewStore((s) => s.review !== null);
  useEffect(() => {
    if (!reviewing || !isNonLayoutRoute) return;
    window.history.pushState(null, '', '/');
    dispatchSyntheticPopstate();
  }, [reviewing, isNonLayoutRoute]);
}
