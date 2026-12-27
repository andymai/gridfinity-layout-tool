import { create } from 'zustand';
import type { BinId, Layout } from '@/core/types';
import { SHARED_PREVIEW_ID } from '@/core/constants';

/**
 * Shared Layout Preview Store
 *
 * Manages state for previewing shared layouts before importing.
 * When a user opens a share URL, the layout is loaded into this store
 * for preview. The user can then choose to import it to their library.
 *
 * Extracted from ui.ts as part of the god object decomposition.
 */

/** Consolidated shared preview data — all fields set together, cleared together. */
export interface SharedPreviewData {
  /** The layout being previewed */
  layout: Layout;
  /** Original name of the shared layout (for forkedFrom metadata) */
  originalName: string;
  /** Author name of the cloud-shared layout */
  authorName: string | null;
  /** Cloud share ID for collaborative editing */
  cloudShareId: string | null;
  /** Permission level of the shared layout */
  permission: 'view' | 'edit' | null;
  /** The share's `lastUpdatedAt` when this copy was fetched */
  linkUpdatedAt?: string;
  /** Each design of the share: the owner's id mapped to this browser's id */
  designIds?: Readonly<Record<string, string>>;
  /** The layout came from a `#plan=` link that an AI agent wrote */
  source?: 'plan';
  noLipBins?: readonly BinId[];
}

interface SharedPreviewState {
  /** The shared preview data, or null if not in preview mode */
  sharedPreview: SharedPreviewData | null;
  /** Takes the answer while the person decides whether to drop the edits of the preview */
  leaveQuestion: ((leave: boolean) => void) | null;
}

interface SharedPreviewActions {
  /**
   * Set the shared layout preview.
   * Call this when loading a share URL to display the layout.
   */
  setSharedLayoutPreview: (
    layout: Layout | null,
    originalName?: string,
    authorName?: string,
    cloudShareId?: string,
    permission?: 'view' | 'edit',
    linkUpdatedAt?: string,
    designIds?: Readonly<Record<string, string>>,
    source?: 'plan',
    noLipBins?: readonly BinId[]
  ) => void;

  /**
   * Clear the shared layout preview.
   * Call this after the user imports or dismisses the preview.
   */
  clearSharedLayoutPreview: () => void;
}

export type SharedPreviewStore = SharedPreviewState & SharedPreviewActions;

export const INITIAL_SHARED_PREVIEW_STATE = {
  sharedPreview: null as SharedPreviewData | null,
  leaveQuestion: null as SharedPreviewState['leaveQuestion'],
} as const;

export const useSharedPreviewStore = create<SharedPreviewStore>((set) => ({
  ...INITIAL_SHARED_PREVIEW_STATE,

  setSharedLayoutPreview: (
    layout,
    originalName,
    authorName,
    cloudShareId,
    permission,
    linkUpdatedAt,
    designIds,
    source,
    noLipBins
  ) => {
    if (layout) {
      set({
        sharedPreview: {
          layout,
          originalName: originalName ?? layout.name,
          authorName: authorName ?? null,
          cloudShareId: cloudShareId ?? null,
          permission: permission ?? null,
          ...(linkUpdatedAt ? { linkUpdatedAt } : {}),
          ...(designIds && Object.keys(designIds).length > 0 ? { designIds } : {}),
          ...(source ? { source } : {}),
          ...(noLipBins && noLipBins.length > 0 ? { noLipBins } : {}),
        },
      });
    } else {
      set({ sharedPreview: null });
    }
  },

  clearSharedLayoutPreview: () => set({ sharedPreview: null }),
}));

/**
 * The open preview is an unsaved Ask AI plan, not someone's shared layout.
 * Every preview shares one layout id, so the id alone cannot tell them apart.
 * Takes the editor's active layout id so this store never reads the layout store.
 */
export function isPlanPreview(activeLayoutId: string | null): boolean {
  if (activeLayoutId !== SHARED_PREVIEW_ID) return false;
  const preview = useSharedPreviewStore.getState().sharedPreview;
  return preview?.source === 'plan' && preview.cloudShareId === null;
}
