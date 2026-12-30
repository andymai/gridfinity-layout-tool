import { useState, useMemo, useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { batch } from '@/core/cqrs';
import {
  useLayoutStore,
  useLibraryStore,
  useSettingsStore,
  useToastStore,
  useSelectionStore,
  useHalfGridModeStore,
} from '@/core/store';
import { useMutations } from '@/shared/contexts';
import { useGridUnitChange } from './useGridUnitChange';
import { useShownDrawer } from './useShownDrawer';
import { calcMaxGridUnits, CONSTRAINTS, snapToHalf, isFractional } from '@/core/constants';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { baseplateFloorDepth } from '@/shared/printSettings/baseplateHeight';
import { drawerSizeFloors } from '@/shared/utils/drawerOutline';
import { drawerHeightDisplayMm } from '@/shared/utils/drawerFit';
import { plateMeetsDrawer } from '@/shared/utils/plateInDrawer';
import type { UserSettings } from '@/core/store/settings';
import type { Category, GridUnits, HeightUnits, MeasuredDrawerMm } from '@/core/types';
import { effectiveGridUnitMmY, gridUnits, mm, mmToHeightUnits } from '@/core/types';
import { useTranslation } from '@/i18n';
import { useDrawerChange } from './useDrawerChange';
import { useDrawerFitSuggestion } from './useDrawerFitSuggestion';
import type { DrawerFitSuggestion, DrawerNoFit } from './useDrawerFitSuggestion';
export type { DrawerFitSuggestion, DrawerNoFit } from './useDrawerFitSuggestion';

export interface UseDrawerSettingsReturn {
  // Drawer dimensions
  drawer: {
    width: number;
    depth: number;
    height: number;
  };
  fractionalEdges: {
    x: 'start' | 'end';
    y: 'start' | 'end';
  };

  // Measured physical drawer (mm-first entry)
  measuredMm: MeasuredDrawerMm | undefined;
  /**
   * Solid material the baseplate puts under a seated stack (its floor depth).
   * The height budget any ceiling comparison uses is `measured − this`, the
   * same charge `drawerCeilingFit` applies per column.
   */
  plateRiseMm: number;
  /** The layout's low-profile base, which sets how deep a stacked bin sinks. */
  lowProfileBase: boolean;
  drawerFitSuggestion: DrawerFitSuggestion | null;
  /** The baseplate reaches the walls of the measured drawer. */
  plateFillsGap: boolean;
  /** The baseplate will reach the walls once the suggested fit is accepted. */
  fitFillsGap: boolean;
  drawerNoFit: DrawerNoFit | null;
  handleMeasuredCommit: (widthMm: number, depthMm: number, heightMm?: number) => void;
  fitDrawerToMeasurement: (widthMm: number, depthMm: number, heightMm?: number) => boolean;
  acceptDrawerFitSuggestion: () => void;
  dismissDrawerFitSuggestion: () => void;
  clearMeasurement: () => void;

  // Computed values
  widthStep: number;
  depthStep: number;
  /** Size floor set by the custom drawer shape, 0.5 without one. */
  drawerMinWidth: number;
  drawerMinDepth: number;
  hasFractionalWidth: boolean;
  hasFractionalDepth: boolean;
  realWorldDimensions: {
    width: number;
    depth: number;
    height: number;
  };
  /** The drawer-height box's value: the measured mm while the grid height still matches it. */
  drawerHeightDisplayMm: number;
  maxGridUnits: { width: number; depth: number };

  // Physical units
  gridUnitMm: number;
  /** Resolved depth-axis (Y) pitch — equals gridUnitMm for a square grid. */
  gridUnitMmY: number;
  heightUnitMm: number;
  printBedSize: number;
  printBedDepth: number;

  // Half-bin mode
  halfGridMode: boolean;

  // Settings (for display)
  settings: UserSettings;
  activeLayerHeight: number;

  // Dimension change handlers (for stepper buttons)
  handleDrawerWidthChange: (delta: number) => void;
  handleDrawerDepthChange: (delta: number) => void;
  handleDrawerHeightChange: (delta: number) => void;

  // Direct input handlers (for number inputs)
  handleDrawerHeightInput: (heightMm: number) => void;
  handleDrawerWidthInput: (value: number) => void;
  handleDrawerDepthInput: (value: number) => void;

  // Fractional edge position handler
  handleFractionalEdgeChange: (axis: 'x' | 'y', edge: 'start' | 'end') => void;

  // Half-bin mode handlers
  handleHalfBinToggle: () => void;

  // Physical unit handlers
  /** Set the grid pitch — `y` undefined means a square grid (clears the Y pitch). */
  handleGridUnitChange: (x: number, y?: number) => void;
  setHeightUnitMm: (value: number) => void;
  setPrintBedSize: (value: number, depth?: number) => void;
  resetGridfinityStandard: () => void;

  // Category defaults
  currentCategories: Category[];
  hasCustomCategoryDefaults: boolean;
  showSaveCategoriesConfirm: boolean;
  setShowSaveCategoriesConfirm: (show: boolean) => void;
  handleSaveCategoriesAsDefaults: () => void;
}

/**
 * Hook that encapsulates all drawer settings logic.
 *
 * Consolidates duplicated logic between Sidebar and MobileSettingsPanel:
 * - Drawer dimension controls with half-bin mode awareness
 * - Fractional edge position management
 * - Half-bin mode toggle
 * - Physical unit settings (grid unit, height unit, print bed)
 * - Saving the categories as defaults
 *
 * @example
 * ```tsx
 * function MySettingsPanel() {
 *   const {
 *     drawer,
 *     handleDrawerWidthChange,
 *     halfGridMode,
 *     handleHalfBinToggle,
 *     ...
 *   } = useDrawerSettings();
 *
 *   return (
 *     <div>
 *       <button onClick={() => handleDrawerWidthChange(1)}>+</button>
 *       <span>{drawer.width}</span>
 *       <button onClick={() => handleDrawerWidthChange(-1)}>-</button>
 *     </div>
 *   );
 * }
 * ```
 */
export function useDrawerSettings(): UseDrawerSettingsReturn {
  const { width: drawerWidth, depth: drawerDepth } = useShownDrawer();
  const t = useTranslation();

  const [showSaveCategoriesConfirm, setShowSaveCategoriesConfirm] = useState(false);
  // Layout store selectors
  const {
    layout,
    gridUnitMm,
    gridUnitMmY,
    heightUnitMm,
    printBedSize,
    printBedDepth,
    drawerHeight,
    fractionalEdgeX,
    fractionalEdgeY,
    measuredMm,
  } = useLayoutStore(
    useShallow((state) => ({
      layout: state.layout,
      gridUnitMm: state.layout.gridUnitMm,
      gridUnitMmY: effectiveGridUnitMmY(state.layout),
      heightUnitMm: state.layout.heightUnitMm,
      printBedSize: state.layout.printBedSize,
      printBedDepth: state.layout.printBedDepth ?? state.layout.printBedSize,
      drawerHeight: state.layout.drawer.height,
      fractionalEdgeX: state.layout.drawer.fractionalEdgeX ?? 'end',
      fractionalEdgeY: state.layout.drawer.fractionalEdgeY ?? 'end',
      measuredMm: state.layout.drawer.measuredMm,
    }))
  );

  // Half-bin mode store selectors
  const { halfGridMode, requestHalfGridToggle, setHalfGridMode } = useHalfGridModeStore(
    useShallow((state) => ({
      halfGridMode: state.halfGridMode,
      requestHalfGridToggle: state.requestHalfGridToggle,
      setHalfGridMode: state.setHalfGridMode,
    }))
  );

  // Selection store selectors
  const activeLayerId = useSelectionStore((state) => state.activeLayerId);
  const activeLayoutId = useLibraryStore((state) => state.library.activeLayoutId);

  const { settings, saveCategoriesAsDefaults } = useSettingsStore(
    useShallow((state) => ({
      settings: state.settings,
      saveCategoriesAsDefaults: state.saveCategoriesAsDefaults,
    }))
  );

  const addToast = useToastStore((state) => state.addToast);

  // Mutations (supports collaborative mode)
  const {
    setGridUnitMm,
    setGridUnitMmY,
    setHeightUnitMm,
    setPrintBedSize,
    updateDrawer,
    updateLayer,
  } = useMutations();
  const drawerChange = useDrawerChange();
  const { changeDrawer } = drawerChange;

  const {
    drawerFitSuggestion,
    fitFillsGap,
    drawerNoFit,
    handleMeasuredCommit,
    fitDrawerToMeasurement,
    acceptDrawerFitSuggestion,
    dismissDrawerFitSuggestion,
    clearMeasurement,
  } = useDrawerFitSuggestion({
    updateDrawer,
    updateLayer,
    drawerChange,
    layout,
    halfGridMode,
    setHalfGridMode,
    gridUnitMm,
    gridUnitMmY,
    heightUnitMm,
    drawerWidth,
    drawerDepth,
    measuredMm,
    activeLayoutId,
  });

  // The shown size, so the claim drops while a drawer edge is dragged.
  const plateFillsGap = plateMeetsDrawer({
    ...layout,
    drawer: { ...layout.drawer, width: drawerWidth, depth: drawerDepth },
  });

  // Derive layers/categories from the `layout` already selected in the
  // useShallow above. Prior code opened two additional bare subscriptions
  // to the same store, which signaled "changed" on every layout mutation
  // (each array gets a new reference from Immer) and wasted React work on
  // large layouts.
  const layers = layout.layers;
  const activeLayer = useMemo(
    () => layers.find((l) => l.id === activeLayerId),
    [layers, activeLayerId]
  );
  const activeLayerHeight = activeLayer?.height ?? 3;

  // Current categories from the same selected layout (no separate subscription)
  const currentCategories = layout.categories;
  const hasCustomCategoryDefaults = settings.defaultCategories !== null;

  // Computed values
  const hasFractionalWidth = drawerWidth % 1 !== 0;
  const hasFractionalDepth = drawerDepth % 1 !== 0;
  const widthStep = halfGridMode || hasFractionalWidth ? 0.5 : 1;
  const depthStep = halfGridMode || hasFractionalDepth ? 0.5 : 1;
  const maxGridUnits = calcMaxGridUnits(printBedSize, gridUnitMm, printBedDepth, gridUnitMmY);

  // A custom drawer shape floors the size (the command clamps rather
  // than crop the shape); exposing the floor lets the steppers bound their
  // range so the "−" button disables instead of silently doing nothing.
  // A recorded measurement that already holds the shape releases the floor —
  // the grid is then free to shrink inside the perimeter.
  const drawerOutline = layout.drawer.outline;
  const drawerMeasuredMm = layout.drawer.measuredMm;
  const { width: drawerMinWidth, depth: drawerMinDepth } = useMemo(
    () =>
      drawerSizeFloors(
        { outline: drawerOutline, measuredMm: drawerMeasuredMm },
        gridUnitMm,
        gridUnitMmY
      ),
    [drawerOutline, drawerMeasuredMm, gridUnitMm, gridUnitMmY]
  );

  const realWorldDimensions = useMemo(
    () => ({
      width: drawerWidth * gridUnitMm,
      depth: drawerDepth * gridUnitMmY,
      height: drawerHeight * heightUnitMm,
    }),
    [drawerWidth, drawerDepth, drawerHeight, gridUnitMm, gridUnitMmY, heightUnitMm]
  );
  // Stepper handlers (delta-based, respects step size)
  const handleDrawerWidthChange = useCallback(
    (delta: number) => {
      const newWidth = Math.max(
        drawerMinWidth,
        Math.min(CONSTRAINTS.GRID_MAX, drawerWidth + delta * widthStep)
      ) as GridUnits;
      changeDrawer(() => updateDrawer({ width: newWidth }));
    },
    [widthStep, drawerWidth, drawerMinWidth, updateDrawer, changeDrawer]
  );

  const handleDrawerDepthChange = useCallback(
    (delta: number) => {
      const newDepth = Math.max(
        drawerMinDepth,
        Math.min(CONSTRAINTS.GRID_MAX, drawerDepth + delta * depthStep)
      ) as GridUnits;
      changeDrawer(() => updateDrawer({ depth: newDepth }));
    },
    [depthStep, drawerDepth, drawerMinDepth, updateDrawer, changeDrawer]
  );

  const handleDrawerHeightChange = useCallback(
    (delta: number) => {
      const newHeight = Math.max(
        CONSTRAINTS.MIN_LAYER_HEIGHT,
        Math.min(CONSTRAINTS.GRID_MAX, drawerHeight + delta)
      ) as HeightUnits;
      batch(() => updateDrawer({ height: newHeight }));
    },
    [drawerHeight, updateDrawer]
  );

  // Direct input handlers (for number inputs)
  const handleDrawerHeightInput = useCallback(
    (heightMm: number) => {
      const units = mmToHeightUnits(mm(heightMm), heightUnitMm);
      const clamped = Math.max(
        CONSTRAINTS.MIN_LAYER_HEIGHT,
        Math.min(CONSTRAINTS.GRID_MAX, units)
      ) as HeightUnits;
      batch(() => updateDrawer({ height: clamped }));
    },
    [heightUnitMm, updateDrawer]
  );

  const handleDrawerWidthInput = useCallback(
    (width: number) => {
      const snapped = gridUnits(
        snapToHalf(Math.max(drawerMinWidth, Math.min(CONSTRAINTS.GRID_MAX, width)))
      );
      changeDrawer(() => updateDrawer({ width: snapped }));
      if (isFractional(snapped) && !halfGridMode) {
        setHalfGridMode(true);
        addToast(t('toast.halfBinModeAutoEnabled'), 'info');
      }
    },
    [updateDrawer, changeDrawer, drawerMinWidth, halfGridMode, setHalfGridMode, addToast, t]
  );

  const handleDrawerDepthInput = useCallback(
    (depth: number) => {
      const snapped = gridUnits(
        snapToHalf(Math.max(drawerMinDepth, Math.min(CONSTRAINTS.GRID_MAX, depth)))
      );
      changeDrawer(() => updateDrawer({ depth: snapped }));
      if (isFractional(snapped) && !halfGridMode) {
        setHalfGridMode(true);
        addToast(t('toast.halfBinModeAutoEnabled'), 'info');
      }
    },
    [updateDrawer, changeDrawer, drawerMinDepth, halfGridMode, setHalfGridMode, addToast, t]
  );

  // Fractional edge position handler
  const handleFractionalEdgeChange = useCallback(
    (axis: 'x' | 'y', edge: 'start' | 'end') => {
      if (axis === 'x') {
        batch(() => updateDrawer({ fractionalEdgeX: edge }));
      } else {
        batch(() => updateDrawer({ fractionalEdgeY: edge }));
      }
    },
    [updateDrawer]
  );

  const resetGridfinityStandard = useCallback(() => {
    changeDrawer(() => {
      setGridUnitMm(CONSTRAINTS.GRID_UNIT_MM_DEFAULT);
      // Standard Gridfinity is square — a lingering Y pitch must reset too.
      setGridUnitMmY(null);
      setHeightUnitMm(CONSTRAINTS.HEIGHT_UNIT_MM_DEFAULT);
    });
  }, [setGridUnitMm, setGridUnitMmY, setHeightUnitMm, changeDrawer]);

  const handleGridUnitChange = useGridUnitChange();

  const handleSaveCategoriesAsDefaults = useCallback(() => {
    saveCategoriesAsDefaults(currentCategories);
    setShowSaveCategoriesConfirm(false);
    addToast(t('toast.categoriesSavedAsDefaults'), 'success');
  }, [saveCategoriesAsDefaults, currentCategories, addToast, t]);

  return {
    // Drawer dimensions
    drawer: {
      width: drawerWidth,
      depth: drawerDepth,
      height: drawerHeight,
    },
    fractionalEdges: {
      x: fractionalEdgeX,
      y: fractionalEdgeY,
    },

    // Measured physical drawer
    measuredMm,
    plateRiseMm: baseplateFloorDepth(layout.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS),
    lowProfileBase: layout.lowProfileBase === true,
    drawerFitSuggestion,
    plateFillsGap,
    fitFillsGap,
    drawerNoFit,
    handleMeasuredCommit,
    fitDrawerToMeasurement,
    acceptDrawerFitSuggestion,
    dismissDrawerFitSuggestion,
    clearMeasurement,

    // Computed values
    widthStep,
    depthStep,
    drawerMinWidth,
    drawerMinDepth,
    hasFractionalWidth,
    hasFractionalDepth,
    realWorldDimensions,
    drawerHeightDisplayMm: drawerHeightDisplayMm(drawerHeight, heightUnitMm, measuredMm?.height),
    maxGridUnits,

    // Physical units
    gridUnitMm,
    gridUnitMmY,
    heightUnitMm,
    printBedSize,
    printBedDepth,

    // Half-bin mode
    halfGridMode,

    settings,
    activeLayerHeight,

    // Handlers
    handleDrawerWidthChange,
    handleDrawerDepthChange,
    handleDrawerHeightChange,
    handleDrawerHeightInput,
    handleDrawerWidthInput,
    handleDrawerDepthInput,
    handleFractionalEdgeChange,
    handleHalfBinToggle: requestHalfGridToggle,
    handleGridUnitChange,
    setHeightUnitMm,
    setPrintBedSize,
    resetGridfinityStandard,

    // Category defaults
    currentCategories,
    hasCustomCategoryDefaults,
    showSaveCategoriesConfirm,
    setShowSaveCategoriesConfirm,
    handleSaveCategoriesAsDefaults,
  };
}
