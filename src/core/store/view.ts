import { create } from 'zustand';
import type { BinId, CategoryId } from '@/core/types';
import { CONSTRAINTS } from '@/core/constants';
import { clamp } from '@/shared/utils/math';
import type { ExportFileFormat } from '@/shared/types/bin';

/**
 * View Store
 *
 * Manages viewport, panels, and visual display settings.
 * Extracted from ui.ts as part of the god object decomposition.
 *
 * State groups:
 * - Zoom: viewport zoom level
 * - Visibility: layer/label visibility toggles
 * - Panels: desktop panel collapsed states
 * - Context menu: right-click menu state
 * - Highlighting: hover preview highlights for categories/rows/columns
 * - Modals: print modal open state
 */

export interface ContextMenuState {
  binIds: BinId[];
  position: { x: number; y: number };
  source: 'grid' | 'staging';
}

export type LayerViewMode = 'focus' | 'stack' | 'all';

export type RightPanelTab = 'inspector' | 'history';

interface ViewState {
  zoom: number;

  // Visibility toggles
  showOtherLayers: boolean;

  // Desktop panel states
  leftPanelCollapsed: boolean;
  rightPanelCollapsed: boolean;
  /**
   * A dock, such as Ask AI's, needs the room of the tool's left panel. The
   * panel then shows as its rail, the reader's own collapse setting stays as
   * it is, and a toggle shows the panel beside the dock or hides it again.
   */
  leftPanelYielded: boolean;
  /** The left panel shows beside the dock that needs its room. */
  leftPanelPeek: boolean;
  /** The widest that the left panel can show beside an open dock, or null with no dock. */
  leftPanelRoom: number | null;
  /**
   * A dock, such as Ask AI's, holds the right panel's place. The reader's
   * own collapse setting then stays as it is, and a toggle shows the panel
   * beside the dock or hides it again.
   */
  rightPanelYielded: boolean;
  /** The right panel shows beside the dock that holds its place. */
  rightPanelPeek: boolean;
  rightPanelTab: RightPanelTab;

  contextMenu: ContextMenuState | null;

  // Highlighting (for hover preview)
  highlightedCategoryId: CategoryId | null;
  highlightedRowLabel: number | null; // 1-indexed row number
  highlightedColLabel: number | null; // 1-indexed column number

  // Modals
  printModalOpen: boolean;
  whatsNewOpen: boolean;
  layoutExportOpen: boolean;
  /** The format that Ask AI's card chose: the layout export window opens with it. */
  layoutExportFormat: ExportFileFormat | null;
  labelsOpen: boolean;
  showLayoutManager: boolean;
  showBaseplateLibrary: boolean;

  // 3D Preview
  showIsometricPreview: boolean;
  isometricRotation: number;
  layerViewMode: LayerViewMode;
  isPreviewExpanded: boolean;
  isExplodedView: boolean;
}

interface ViewActions {
  setZoom: (zoom: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;

  // Visibility
  toggleShowOtherLayers: () => void;

  // Panels
  toggleLeftPanel: () => void;
  toggleRightPanel: () => void;
  /** A dock takes or gives back the left panel's room; either way the panel starts hidden beside it. */
  setLeftPanelYielded: (yielded: boolean) => void;
  setLeftPanelRoom: (room: number | null) => void;
  /** A dock takes or gives back the right panel's place; either way the panel starts hidden beside it. */
  setRightPanelYielded: (yielded: boolean) => void;
  setRightPanelTab: (tab: RightPanelTab) => void;
  /** Shows the right panel, also beside a dock in its place, on its inspector tab. */
  showInspector: () => void;

  // Context menu (backwards compatible - accepts single ID or array)
  showContextMenu: (
    binIdsOrId: BinId | BinId[],
    position: { x: number; y: number },
    source?: 'grid' | 'staging'
  ) => void;
  hideContextMenu: () => void;

  // Highlighting
  setHighlightedCategoryId: (categoryId: CategoryId | null) => void;
  setHighlightedRowLabel: (row: number | null) => void;
  setHighlightedColLabel: (col: number | null) => void;

  // Modals
  setPrintModalOpen: (open: boolean) => void;
  setWhatsNewOpen: (open: boolean) => void;
  setLayoutExportOpen: (open: boolean, format?: ExportFileFormat) => void;
  setLabelsOpen: (open: boolean) => void;
  setShowLayoutManager: (show: boolean) => void;
  setShowBaseplateLibrary: (show: boolean) => void;

  // 3D Preview
  toggleIsometricPreview: () => void;
  setIsometricRotation: (rotation: number) => void;
  setLayerViewMode: (mode: LayerViewMode) => void;
  snapToIsometric: () => void;
  togglePreviewExpanded: () => void;
  setPreviewExpanded: (expanded: boolean) => void;
  toggleExplodedView: () => void;
  setExplodedView: (active: boolean) => void;
}

export type ViewStore = ViewState & ViewActions;

export const INITIAL_VIEW_STATE = {
  zoom: 1,
  showOtherLayers: true,
  leftPanelCollapsed: false,
  rightPanelCollapsed: false,
  leftPanelYielded: false,
  leftPanelPeek: false,
  leftPanelRoom: null,
  rightPanelYielded: false,
  rightPanelPeek: false,
  rightPanelTab: 'inspector' as RightPanelTab,
  contextMenu: null as ContextMenuState | null,
  highlightedCategoryId: null as CategoryId | null,
  highlightedRowLabel: null as number | null,
  highlightedColLabel: null as number | null,
  printModalOpen: false,
  whatsNewOpen: false,
  layoutExportOpen: false,
  layoutExportFormat: null,
  labelsOpen: false,
  showLayoutManager: false,
  showBaseplateLibrary: false,
  showIsometricPreview: false,
  isometricRotation: 0,
  layerViewMode: 'stack' as LayerViewMode,
  isPreviewExpanded: false,
  isExplodedView: false,
} as const;

/** View store — 3D preview camera state, zoom level, and isometric snap toggle. */
/** The left panel shows as its rail: by the reader's own setting, or for a dock that needs its room. */
export const leftPanelHidden = (
  state: Pick<ViewState, 'leftPanelCollapsed' | 'leftPanelYielded' | 'leftPanelPeek'>
): boolean => (state.leftPanelYielded ? !state.leftPanelPeek : state.leftPanelCollapsed);

/** The right panel does not show: by the reader's own setting, or for a dock in its place. */
export const rightPanelHidden = (
  state: Pick<ViewState, 'rightPanelCollapsed' | 'rightPanelYielded' | 'rightPanelPeek'>
): boolean => (state.rightPanelYielded ? !state.rightPanelPeek : state.rightPanelCollapsed);

/** The right panel does not show the inspector: it is hidden, or it shows the history. */
export const inspectorHidden = (
  state: Parameters<typeof rightPanelHidden>[0] & Pick<ViewState, 'rightPanelTab'>
): boolean => rightPanelHidden(state) || state.rightPanelTab !== 'inspector';

export const useViewStore = create<ViewStore>((set) => ({
  ...INITIAL_VIEW_STATE,

  // Zoom actions
  setZoom: (zoom) =>
    set({
      zoom: clamp(zoom, CONSTRAINTS.ZOOM_MIN, CONSTRAINTS.ZOOM_MAX),
    }),

  zoomIn: () =>
    set((state) => ({
      zoom: Math.min(CONSTRAINTS.ZOOM_MAX, state.zoom + CONSTRAINTS.ZOOM_STEP),
    })),

  zoomOut: () =>
    set((state) => ({
      zoom: Math.max(CONSTRAINTS.ZOOM_MIN, state.zoom - CONSTRAINTS.ZOOM_STEP),
    })),

  // Visibility actions
  toggleShowOtherLayers: () =>
    set((state) => ({
      showOtherLayers: !state.showOtherLayers,
    })),

  // Panel actions
  toggleLeftPanel: () =>
    set((state) =>
      state.leftPanelYielded
        ? { leftPanelPeek: !state.leftPanelPeek }
        : { leftPanelCollapsed: !state.leftPanelCollapsed }
    ),

  toggleRightPanel: () =>
    set((state) =>
      state.rightPanelYielded
        ? { rightPanelPeek: !state.rightPanelPeek }
        : { rightPanelCollapsed: !state.rightPanelCollapsed }
    ),

  setLeftPanelYielded: (yielded) =>
    set((state) =>
      state.leftPanelYielded === yielded
        ? state
        : { leftPanelYielded: yielded, leftPanelPeek: false }
    ),

  setLeftPanelRoom: (room) => set({ leftPanelRoom: room }),

  setRightPanelYielded: (yielded) => set({ rightPanelYielded: yielded, rightPanelPeek: false }),

  setRightPanelTab: (tab) => set({ rightPanelTab: tab }),

  showInspector: () =>
    set((state) => ({
      rightPanelTab: 'inspector',
      ...(state.rightPanelYielded ? { rightPanelPeek: true } : { rightPanelCollapsed: false }),
    })),

  // Context menu actions
  showContextMenu: (binIdsOrId, position, source = 'grid') => {
    const binIds = Array.isArray(binIdsOrId) ? binIdsOrId : [binIdsOrId];
    set({
      contextMenu: {
        binIds,
        position,
        source,
      },
    });
  },
  hideContextMenu: () => set({ contextMenu: null }),

  // Highlighting actions
  setHighlightedCategoryId: (categoryId) => set({ highlightedCategoryId: categoryId }),
  setHighlightedRowLabel: (row) => set({ highlightedRowLabel: row }),
  setHighlightedColLabel: (col) => set({ highlightedColLabel: col }),

  // Modal actions
  setPrintModalOpen: (open) => set({ printModalOpen: open }),
  setWhatsNewOpen: (open) => set({ whatsNewOpen: open }),
  setLayoutExportOpen: (open, format) =>
    set({ layoutExportOpen: open, layoutExportFormat: open ? (format ?? null) : null }),
  setLabelsOpen: (open) => set({ labelsOpen: open }),
  setShowLayoutManager: (show) => set({ showLayoutManager: show }),
  setShowBaseplateLibrary: (show) => set({ showBaseplateLibrary: show }),

  // 3D Preview actions
  toggleIsometricPreview: () =>
    set((state) => ({
      showIsometricPreview: !state.showIsometricPreview,
    })),
  setIsometricRotation: (rotation) =>
    set({
      isometricRotation: ((rotation % 360) + 360) % 360, // Normalize to 0-360
    }),
  setLayerViewMode: (mode) =>
    set((state) => ({
      layerViewMode: mode,
      isExplodedView: mode === 'all' ? state.isExplodedView : false,
    })),
  snapToIsometric: () =>
    set((state) => {
      // Snap to nearest 90° angle
      const snapped = Math.round(state.isometricRotation / 90) * 90;
      return { isometricRotation: snapped % 360 };
    }),
  togglePreviewExpanded: () =>
    set((state) => ({
      isPreviewExpanded: !state.isPreviewExpanded,
    })),
  setPreviewExpanded: (expanded) => set({ isPreviewExpanded: expanded }),
  toggleExplodedView: () =>
    set((state) => ({
      isExplodedView: !state.isExplodedView,
      layerViewMode: !state.isExplodedView ? 'all' : state.layerViewMode,
    })),
  setExplodedView: (active) =>
    set((state) => ({
      isExplodedView: active,
      layerViewMode: active ? 'all' : state.layerViewMode,
    })),
}));
