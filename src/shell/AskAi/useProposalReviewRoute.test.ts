import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useProposalReviewStore } from '@/shared/changes/proposalReview';
import { useCommunityRouting } from '@/shared/hooks/useCommunityRouting';
import { useDesignerRouting } from '@/shared/hooks/useDesignerRouting';
import { useLabelsRouting } from '@/shared/hooks/useLabelsRouting';
import { useProposalReviewRoute } from './useProposalReviewRoute';

const REVIEW = {
  changeSet: { v: 1 as const, layoutId: 'desk', baseRev: '0', summary: 'Add a bin', ops: [] },
  onApplied: () => undefined,
};

function useRoutes() {
  const { isDesignerRoute } = useDesignerRouting();
  const { isCommunityRoute } = useCommunityRouting();
  const { isLabelsRoute } = useLabelsRouting();
  const other = isDesignerRoute || isCommunityRoute || isLabelsRoute;
  useProposalReviewRoute(other);
  return other;
}

beforeEach(() => useProposalReviewStore.setState({ review: null }));
afterEach(() => window.history.replaceState(null, '', '/'));

describe('useProposalReviewRoute', () => {
  it.each(['/community', '/labels', '/designer'])(
    'goes from %s to the layout editor when a review starts',
    (path) => {
      window.history.replaceState(null, '', path);
      const { result } = renderHook(() => useRoutes());
      expect(result.current).toBe(true);
      act(() => useProposalReviewStore.getState().startReview(REVIEW));
      expect(window.location.pathname).toBe('/');
      expect(result.current).toBe(false);
    }
  );

  it('stays on a route while the maker reviews nothing', () => {
    window.history.replaceState(null, '', '/community');
    const { result } = renderHook(() => useRoutes());
    expect(window.location.pathname).toBe('/community');
    expect(result.current).toBe(true);
  });

  it('adds no history entry in the layout editor', () => {
    const before = window.history.length;
    renderHook(() => useRoutes());
    act(() => useProposalReviewStore.getState().startReview(REVIEW));
    expect(window.history.length).toBe(before);
  });
});
