import { create } from 'zustand';
import type {
  BinCellMask,
  BinId,
  DesignId,
  Drawer,
  GridUnits,
  HeightUnits,
  Interaction,
  LayoutId,
  SlantConfig,
} from '@/core/types';
import { trackDesignHandoff } from '@/shared/analytics/posthog/handoffEvents';

/**
 * Interaction Store
 *
 * Manages active interactions, modes, and transient state during user operations.
 * Extracted from ui.ts as part of the god object decomposition.
 *
 * State groups:
 * - Interaction: current drag/draw/resize/paint operation
 * - Drop target: where items will be dropped during drag
 * - Paint mode: fill mode brush size
 * - Keyboard modes: keyboard-driven drag/resize
 * - Accessibility: screen reader live region messages
 */

export type DropTarget = 'staging' | null;

// Module-level timeout ID for screen reader announcements
let liveMessageTimeoutId: ReturnType<typeof setTimeout> | null = null;

export type DrawerSize = Pick<Drawer, 'width' | 'depth'>;

export interface PaintSize {
  width: number;
  depth: number;
}

/** Where the next drop of a placement puts its bin, and how the bin stands. */
export interface PlacementGhost {
  readonly x: GridUnits;
  readonly y: GridUnits;
  readonly width: GridUnits;
  readonly depth: GridUnits;
  readonly halfTurned?: boolean;
}

export interface PlacementRequest {
  /** A send from the designer offers the way back when placement ends. */
  readonly source: 'designer' | 'tray';
  /** Null while the open layout is not in the library yet. */
  readonly layoutId: LayoutId | null;
  readonly name: string;
  readonly height: HeightUnits;
  readonly designId?: DesignId;
  readonly cellMask?: BinCellMask;
  /** The sent bin. It waits in the stash until a drop moves it, so a send is never lost. */
  readonly stashedBinId?: BinId;
}

/** A bin with no design under a drag's pointer. */
export interface PlacementLink {
  readonly binId: BinId;
  /** The bin has the design's footprint, so a release links it to the design. */
  readonly fits: boolean;
}

export interface Placement {
  readonly request: PlacementRequest;
  readonly ghost: PlacementGhost;
  readonly placedIds: readonly BinId[];
  /** A drag from the Designs tab: the release drops one bin and ends placement. */
  readonly drag?: boolean;
  /** Where a drag was released over the grid before the placement layer loaded, as a fraction of the grid's size. */
  readonly release?: { readonly x: number; readonly y: number };
  readonly link?: PlacementLink;
}

interface InteractionState {
  // Active interaction
  interaction: Interaction | null;
  dropTarget: DropTarget;

  paintSize: PaintSize | null;
  paintSlant: SlantConfig | null;

  /** A design waiting to go onto the grid: a ghost follows the pointer, and each click drops a bin. */
  placement: Placement | null;

  newDesignDraw: boolean;
  newDesignBinId: BinId | null;

  /**
   * The size that a drawer edge is being dragged to, on the dragged axes only:
   * a collaborator can change the other one during the drag. The layout itself
   * keeps its size until the drag ends: autosave and collaborators read it, and
   * a smaller drawer with bins outside it stashes them when it is next loaded.
   */
  drawerSizePreview: Partial<DrawerSize> | null;

  // Keyboard modes
  keyboardDragMode: boolean;
  keyboardResizeMode: boolean;

  // Accessibility (screen reader announcements)
  liveMessage: string | null;
}

interface InteractionActions {
  setInteraction: (interaction: Interaction | null) => void;
  setDropTarget: (target: DropTarget) => void;

  setPaintSize: (size: PaintSize | null) => void;
  togglePaintSize: (size: PaintSize) => void;
  setPaintSlant: (slant: SlantConfig | null) => void;

  startPlacement: (
    request: PlacementRequest,
    ghost: PlacementGhost,
    options?: { readonly drag?: boolean }
  ) => void;
  /** Keeps placement open for clicks, after a drag that dropped nothing. */
  endPlacementDrag: () => void;
  /** Keeps a drag's release for the placement layer to take once it loads. */
  holdPlacementRelease: (at: { readonly x: number; readonly y: number }) => void;
  setPlacementLink: (link: PlacementLink | null) => void;
  setPlacementGhost: (ghost: PlacementGhost) => void;
  recordPlacementDrop: (binId: BinId, ghost: PlacementGhost) => void;
  endPlacement: () => void;

  armNewDesignDraw: () => void;
  cancelNewDesignDraw: () => void;
  recordNewDesignBin: (binId: BinId) => void;
  takeNewDesignBin: () => BinId | null;

  setDrawerSizePreview: (size: Partial<DrawerSize> | null) => void;

  // Keyboard modes
  setKeyboardDragMode: (enabled: boolean) => void;
  setKeyboardResizeMode: (enabled: boolean) => void;

  // Accessibility
  announceToScreenReader: (message: string) => void;
}

export type InteractionStore = InteractionState & InteractionActions;

export const INITIAL_INTERACTION_STATE = {
  interaction: null as Interaction | null,
  dropTarget: null as DropTarget,
  paintSize: null as PaintSize | null,
  paintSlant: null as SlantConfig | null,
  placement: null as Placement | null,
  newDesignDraw: false,
  newDesignBinId: null as BinId | null,
  drawerSizePreview: null as Partial<DrawerSize> | null,
  keyboardDragMode: false,
  keyboardResizeMode: false,
  liveMessage: null as string | null,
} as const;

/** Each path that clears or replaces a placement passes through here. */
function reportPlacement(placement: Placement | null): void {
  if (placement === null || placement.placedIds.length === 0) return;
  const action = placement.request.source === 'designer' ? 'placed' : 'tray_placed';
  trackDesignHandoff(action, placement.placedIds.length);
}

/**
 * Interaction store — current pointer interaction state (draw, drag, resize, paint).
 * Also manages drop targets, layer view mode (focus/stack/all), and paint size.
 */
export const useInteractionStore = create<InteractionStore>((set, get) => ({
  ...INITIAL_INTERACTION_STATE,

  // Interaction actions
  // A drop target lives only as long as its drag. Escape and Shift+N end a drag
  // without the drop handler's cleanup, which would leave the stash lit.
  setInteraction: (interaction) =>
    set(interaction ? { interaction } : { interaction: null, dropTarget: null }),
  setDropTarget: (target) => set({ dropTarget: target }),

  setPaintSize: (size) => {
    if (size !== null) reportPlacement(get().placement);
    set(
      size !== null
        ? { paintSize: size, placement: null, newDesignDraw: false }
        : { paintSize: null }
    );
  },
  togglePaintSize: (size) => {
    reportPlacement(get().placement);
    set((state) => ({
      paintSize:
        state.paintSize?.width === size.width && state.paintSize.depth === size.depth ? null : size,
      ...(state.paintSize === null ? { placement: null, newDesignDraw: false } : {}),
    }));
  },

  setPaintSlant: (slant) => set({ paintSlant: slant }),

  startPlacement: (request, ghost, options) => {
    reportPlacement(get().placement);
    set({
      placement: {
        request,
        ghost,
        placedIds: [],
        ...(options?.drag === true ? { drag: true } : {}),
      },
      paintSize: null,
      newDesignDraw: false,
    });
  },
  endPlacementDrag: () =>
    set((state) => {
      if (state.placement?.drag !== true) return {};
      const { drag: _drag, release: _release, link: _link, ...rest } = state.placement;
      return { placement: rest };
    }),
  setPlacementLink: (link) =>
    set((state) => {
      const { placement } = state;
      if (placement === null) return {};
      const now = placement.link;
      if (link === null) {
        if (now === undefined) return {};
        const { link: _link, ...rest } = placement;
        return { placement: rest };
      }
      if (now?.binId === link.binId && now.fits === link.fits) return {};
      return { placement: { ...placement, link } };
    }),
  holdPlacementRelease: (at) =>
    set((state) =>
      state.placement?.drag === true ? { placement: { ...state.placement, release: at } } : {}
    ),
  setPlacementGhost: (ghost) =>
    set((state) => (state.placement ? { placement: { ...state.placement, ghost } } : {})),
  recordPlacementDrop: (binId, ghost) =>
    set((state) =>
      state.placement
        ? {
            placement: {
              ...state.placement,
              ghost,
              placedIds: [...state.placement.placedIds, binId],
            },
          }
        : {}
    ),
  endPlacement: () => {
    reportPlacement(get().placement);
    set({ placement: null });
  },

  armNewDesignDraw: () => {
    reportPlacement(get().placement);
    set({ newDesignDraw: true, paintSize: null, placement: null });
  },
  cancelNewDesignDraw: () => set({ newDesignDraw: false }),
  recordNewDesignBin: (binId) => set({ newDesignDraw: false, newDesignBinId: binId }),
  takeNewDesignBin: () => {
    const id = get().newDesignBinId;
    if (id !== null) set({ newDesignBinId: null });
    return id;
  },

  setDrawerSizePreview: (size) => set({ drawerSizePreview: size }),

  // Keyboard mode actions
  setKeyboardDragMode: (enabled) =>
    set({
      keyboardDragMode: enabled,
      // Exit resize mode when entering drag mode
      ...(enabled ? { keyboardResizeMode: false } : {}),
    }),
  setKeyboardResizeMode: (enabled) =>
    set({
      keyboardResizeMode: enabled,
      // Exit drag mode when entering resize mode
      ...(enabled ? { keyboardDragMode: false } : {}),
    }),

  // Accessibility actions
  announceToScreenReader: (message) => {
    // Clear existing timeout to prevent queued timeouts from accumulating
    if (liveMessageTimeoutId) {
      clearTimeout(liveMessageTimeoutId);
    }
    set({ liveMessage: message });
    // Clear after 1 second to allow repeat announcements of the same message
    liveMessageTimeoutId = setTimeout(() => {
      set({ liveMessage: null });
      liveMessageTimeoutId = null;
    }, 1000);
  },
}));
