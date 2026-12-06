import { create } from 'zustand';
import type { ChangeSet } from '@/core/cqrs/changeSet';

interface ReviewBase {
  /** Runs after the changes are in the layout or the design. */
  readonly onApplied: () => void;
}

export interface LayoutProposalReview extends ReviewBase {
  readonly kind: 'layout';
  readonly changeSet: ChangeSet;
}

export interface DesignProposalReview extends ReviewBase {
  readonly kind: 'design';
  readonly designId: string;
  readonly name: string;
  readonly summary: string;
  /** The changes as the assistant sent them. The bin designer checks them when it runs them. */
  readonly set: readonly unknown[];
  readonly pockets: readonly unknown[];
}

export type ProposalReview = LayoutProposalReview | DesignProposalReview;

interface ProposalReviewState {
  review: ProposalReview | null;
  startReview: (review: ProposalReview) => void;
  endReview: () => void;
}

/**
 * The proposal from an assistant that the maker reviews now. The inbox sets
 * it, and the tool that it is for shows it: the layout editor for a layout,
 * the bin designer for a bin design.
 */
export const useProposalReviewStore = create<ProposalReviewState>((set) => ({
  review: null,
  startReview: (review) => set({ review }),
  endReview: () => set({ review: null }),
}));
