import { create } from 'zustand';
import type { Layout, MeasuredDrawerMm } from '@/core/types';
import { effectiveGridUnitMmY } from '@/core/types';

/**
 * Lets the drawer fit card show for a layout. It holds no fit: the card works
 * that out from the measurement of the layout, so Undo can never leave an old
 * one. A typed size and a drawer link both make an offer, and it outlives the
 * panel with the card, such as the phone's sheet. The offer holds only while
 * the grid and pitch it was made for still hold.
 */
export interface DrawerFitOffer {
  readonly layoutId: string;
  readonly width: number;
  readonly depth: number;
  readonly pitchX: number;
  readonly pitchY: number;
}

export interface DismissedDrawerFit {
  readonly layoutId: string;
  readonly widthMm: number;
  readonly depthMm: number;
}

interface DrawerFitOfferState {
  offer: DrawerFitOffer | null;
  /** The same size typed again must not bring a dismissed card back. */
  dismissed: DismissedDrawerFit | null;
}

interface DrawerFitOfferActions {
  offerFor: (layoutId: string, layout: Layout) => void;
  clear: () => void;
  dismiss: (layoutId: string, measured: MeasuredDrawerMm) => void;
  /** Clears the offer and the dismissal. */
  forget: () => void;
}

export type DrawerFitOfferStore = DrawerFitOfferState & DrawerFitOfferActions;

export const INITIAL_DRAWER_FIT_OFFER_STATE: DrawerFitOfferState = {
  offer: null,
  dismissed: null,
};

export const useDrawerFitOfferStore = create<DrawerFitOfferStore>((set) => ({
  ...INITIAL_DRAWER_FIT_OFFER_STATE,
  offerFor: (layoutId, layout) => {
    set({
      offer: {
        layoutId,
        width: layout.drawer.width,
        depth: layout.drawer.depth,
        pitchX: layout.gridUnitMm,
        pitchY: effectiveGridUnitMmY(layout),
      },
    });
  },
  clear: () => {
    set({ offer: null });
  },
  dismiss: (layoutId, measured) => {
    set({
      offer: null,
      dismissed: { layoutId, widthMm: measured.width, depthMm: measured.depth },
    });
  },
  forget: () => {
    set(INITIAL_DRAWER_FIT_OFFER_STATE);
  },
}));
