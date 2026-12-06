import { create } from 'zustand';
import type { ChangeSet } from '@/core/cqrs/changeSet';

export interface ProposalReview {
  readonly changeSet: ChangeSet;
  /** Runs after the changes are in the layout. */
  readonly onApplied: () => void;
}

interface ProposalReviewState {
  review: ProposalReview | null;
  startReview: (review: ProposalReview) => void;
  endReview: () => void;
}

/**
 * The proposal from an assistant that the maker reviews now. The inbox sets
 * it, and the layout editor shows it on the layout that it is for.
 */
export const useProposalReviewStore = create<ProposalReviewState>((set) => ({
  review: null,
  startReview: (review) => set({ review }),
  endReview: () => set({ review: null }),
}));
