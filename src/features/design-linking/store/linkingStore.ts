/**
 * Linking store - transient UI state for linking operations.
 *
 * This store manages ephemeral dialog states (sync confirmation, delete warning).
 * Actual linking data (linkedDesignId) lives in the layout store on bins.
 */

import { create } from 'zustand';
import type {
  PendingSyncState,
  PendingDeleteWarningState,
  PendingLinkDesignState,
  PendingBlockedResizeState,
  PendingDesignerUpdatedState,
  DimensionComparison,
  SyncEligibility,
  BinId,
  DesignId,
} from '../types';
import type { ComplexityReason } from '../domain/complexGeometry';
import { syncDeclineKey } from '../domain/linkingRules';

interface LinkingStoreState {
  // Dialog states
  pendingSync: PendingSyncState | null;
  /**
   * Prompts that wait behind the open one. One save can ask for several
   * designs (a parent and its variants), and closing one prompt must not drop
   * the others: their bins would keep the old size with nothing to say so.
   */
  queuedSyncs: PendingSyncState[];
  pendingDeleteWarning: PendingDeleteWarningState | null;
  pendingLinkDesign: PendingLinkDesignState | null;
  pendingBlockedResize: PendingBlockedResizeState | null;
  pendingDesignerUpdated: PendingDesignerUpdatedState | null;

  /**
   * Sync prompts the user has already declined, as designId -> dimension key
   *. `useDesignSavedListener` re-reconciles on every mount, so without
   * this a design whose linked bins can't be resized re-opens the modal every
   * time the layout editor is returned to, with no way to say "I know".
   * Cleared implicitly: the key includes the dimensions, so changing the design
   * again asks afresh. Session-scoped on purpose — not persisted.
   */
  declinedSyncs: Record<string, string>;

  // Sync dialog actions
  showSyncDialog: (
    binIds: BinId[],
    designId: DesignId,
    designName: string,
    comparison: DimensionComparison,
    eligibility: SyncEligibility[],
    binsHaveVaryingDimensions: boolean
  ) => void;
  /**
   * Close the open prompt and show the next one. With `prompt`, only when that
   * prompt is still open: an action that ends after its prompt went must not
   * close the next one unseen.
   */
  hideSyncDialog: (prompt?: PendingSyncState) => void;
  /** Record the open prompt as declined, then close it, as {@link hideSyncDialog} does. */
  declineSyncDialog: (prompt?: PendingSyncState) => void;

  // Delete warning actions
  showDeleteWarning: (
    designId: DesignId,
    designName: string,
    linkedBinIds: BinId[],
    onConfirm: () => void,
    onCancel: () => void
  ) => void;
  hideDeleteWarning: () => void;

  // Link existing design dialog actions
  showLinkDesignDialog: (binId: BinId, width: number, depth: number, height: number) => void;
  hideLinkDesignDialog: () => void;

  // Blocked resize dialog actions
  showBlockedResizeDialog: (
    binId: BinId,
    designId: DesignId,
    designName: string,
    reasons: ComplexityReason[]
  ) => void;
  hideBlockedResizeDialog: () => void;

  // Designer-updated dialog actions
  showDesignerUpdatedDialog: (binId: BinId, designId: DesignId, designName: string) => void;
  hideDesignerUpdatedDialog: () => void;
}

function closes({ pendingSync }: LinkingStoreState, prompt: PendingSyncState | undefined): boolean {
  return prompt === undefined || pendingSync === prompt;
}

function nextSync({
  queuedSyncs,
}: LinkingStoreState): Pick<LinkingStoreState, 'pendingSync' | 'queuedSyncs'> {
  return { pendingSync: queuedSyncs.at(0) ?? null, queuedSyncs: queuedSyncs.slice(1) };
}

export const useLinkingStore = create<LinkingStoreState>()((set) => ({
  // Initial states
  pendingSync: null,
  queuedSyncs: [],
  pendingDeleteWarning: null,
  pendingLinkDesign: null,
  pendingBlockedResize: null,
  pendingDesignerUpdated: null,
  declinedSyncs: {},

  showSyncDialog: (
    binIds,
    designId,
    designName,
    comparison,
    eligibility,
    binsHaveVaryingDimensions
  ) =>
    set((state) => {
      const prompt = {
        binIds,
        designId,
        designName,
        comparison,
        eligibility,
        binsHaveVaryingDimensions,
      };
      const others = state.queuedSyncs.filter((queued) => queued.designId !== designId);
      return state.pendingSync === null || state.pendingSync.designId === designId
        ? { pendingSync: prompt, queuedSyncs: others }
        : { queuedSyncs: [...others, prompt] };
    }),
  hideSyncDialog: (prompt) => set((state) => (closes(state, prompt) ? nextSync(state) : state)),
  declineSyncDialog: (prompt) =>
    set((state) => {
      if (!closes(state, prompt)) return state;
      return state.pendingSync
        ? {
            ...nextSync(state),
            declinedSyncs: {
              ...state.declinedSyncs,
              [state.pendingSync.designId]: syncDeclineKey(state.pendingSync.comparison.design),
            },
          }
        : nextSync(state);
    }),

  showDeleteWarning: (designId, designName, linkedBinIds, onConfirm, onCancel) =>
    set({
      pendingDeleteWarning: {
        designId,
        designName,
        linkedBinIds,
        onConfirm,
        onCancel,
      },
    }),
  hideDeleteWarning: () => set({ pendingDeleteWarning: null }),

  // Link existing design dialog
  showLinkDesignDialog: (binId, width, depth, height) =>
    set({
      pendingLinkDesign: {
        binId,
        footprint: { width, depth },
        binHeight: height,
      },
    }),
  hideLinkDesignDialog: () => set({ pendingLinkDesign: null }),

  showBlockedResizeDialog: (binId, designId, designName, reasons) =>
    set({
      pendingBlockedResize: {
        binId,
        designId,
        designName,
        reasons,
      },
    }),
  hideBlockedResizeDialog: () => set({ pendingBlockedResize: null }),

  showDesignerUpdatedDialog: (binId, designId, designName) =>
    set({
      pendingDesignerUpdated: { binId, designId, designName },
    }),
  hideDesignerUpdatedDialog: () => set({ pendingDesignerUpdated: null }),
}));
