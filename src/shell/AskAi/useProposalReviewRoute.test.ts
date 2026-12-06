import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useProposalReviewStore } from '@/shared/changes/proposalReview';
import { useCommunityRouting } from '@/shared/hooks/useCommunityRouting';
import { useDesignerRouting } from '@/shared/hooks/useDesignerRouting';
import { useLabelsRouting } from '@/shared/hooks/useLabelsRouting';
import { useProposalReviewRoute } from './useProposalReviewRoute';

const REVIEW = {
  kind: 'layout' as const,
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

  const DESIGN_REVIEW = {
    kind: 'design' as const,
    designId: 'd 1',
    name: 'Screw bin',
    summary: 'Make it wider',
    set: [{ path: 'width', value: 3 }],
    pockets: [],
    onApplied: () => undefined,
  };

  it.each(['/', '/community', '/designer?id=other'])(
    'goes from %s to the design in the bin designer for the review of a bin design',
    (path) => {
      window.history.replaceState(null, '', path);
      const { result } = renderHook(() => useRoutes());
      act(() => useProposalReviewStore.getState().startReview(DESIGN_REVIEW));
      expect(window.location.pathname + window.location.search).toBe('/designer?id=d%201');
      expect(result.current).toBe(true);
    }
  );

  it('adds no history entry when the bin designer has the design open', () => {
    window.history.replaceState(null, '', '/designer?id=d%201');
    const before = window.history.length;
    renderHook(() => useRoutes());
    act(() => useProposalReviewStore.getState().startReview(DESIGN_REVIEW));
    expect(window.history.length).toBe(before);
  });

  it('goes to the bin designer again when the maker starts the review a second time', () => {
    const { result } = renderHook(() => useRoutes());
    act(() => useProposalReviewStore.getState().startReview(DESIGN_REVIEW));
    act(() => {
      window.history.pushState(null, '', '/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    act(() => useProposalReviewStore.getState().startReview({ ...DESIGN_REVIEW }));
    expect(window.location.pathname + window.location.search).toBe('/designer?id=d%201');
    expect(result.current).toBe(true);
  });

  it('lets the maker leave the bin designer while the review is open', () => {
    const { result } = renderHook(() => useRoutes());
    act(() => useProposalReviewStore.getState().startReview(DESIGN_REVIEW));
    act(() => {
      window.history.pushState(null, '', '/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(window.location.pathname).toBe('/');
    expect(result.current).toBe(false);
  });
});
