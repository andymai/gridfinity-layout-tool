/**
 * Hook for global keyboard shortcut handling in the layout editor.
 *
 * Dispatches keyboard events to focused handler functions in
 * `keyboard/handlers.ts`. Each handler is a pure function that receives
 * the event and a context object, returning `true` if it handled the event.
 *
 * ## Supported Shortcuts
 *
 * **Selection & Editing:**
 * - Delete/Backspace: Delete selected bins
 * - Escape: Clear selection and exit paint mode
 * - Ctrl+A: Select every bin on the active layer
 * - Ctrl+D: Duplicate selected bins
 * - Ctrl+Z: Undo
 * - Ctrl+Y / Ctrl+Shift+Z: Redo
 *
 * **Navigation:**
 * - Arrow keys: Move selected bins (nudge) or navigate between bins (when focused)
 * - W/S: Navigate layers (up/down)
 * - A/D: Cycle through bins on current layer
 * - +/-: Zoom in/out
 * - Shift+N (or Ctrl+N where the browser allows it): Create a new layout
 *
 * **Bin Operations:**
 * - [/]: Cycle category of selected bins, or cycle active drawing category if no bin selected
 * - L: Open quick label popover for selected bin
 *
 * These bind on `window`, so they stay armed on every route the host
 * component renders. Pass `disabled` on routes that own their own shortcuts
 * (Bin Designer, Baseplate) — otherwise a `Delete` aimed at a cutout shape
 * also deletes the selected layout bin, and `r`/`w`/`s` rotate bins and swap
 * layers behind the user's back.
 *
 * @example
 * ```tsx
 * function GridEditor() {
 *   useKeyboard();
 *   return <GridCanvas />;
 * }
 * ```
 */

import { useEffect, useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { batch } from '@/core/cqrs';
import {
  useLayoutStore,
  useToastStore,
  useSelectionStore,
  useInteractionStore,
  useViewStore,
  useHalfGridModeStore,
} from '@/core/store';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useMutations } from '@/shared/contexts';
import { useLayoutSwitcher } from '@/shared/hooks';
import { useDesignerRouting } from '@/shared/hooks/useDesignerRouting';
import { useGridNavigation } from '@/features/grid-editor';
import { useTranslation } from '@/i18n';
import type { KeyboardContext, KeyboardHandler } from './types';
import { isFormControlTarget, isTextEntryTarget } from '@/shared/utils/formControlTarget';

import {
  handleDelete,
  handleEscape,
  handleSelectAll,
  handleDuplicate,
  handleUndo,
  handleRedo,
  handleLayoutManager,
  handleNewLayout,
  handleRotate,
  handleZoom,
  handleLayerNavigation,
  handleToolSwitch,
  handleBinCycling,
  handleCategoryCycling,
  handleQuickLabel,
  handleHalfBinToggle,
  handlePaintModeToggle,
  handleNudge,
} from './handlers';

/**
 * Handler dispatch order. Handlers are tried in sequence; the first
 * one that returns `true` short-circuits the rest.
 */
const formControlHandlers: KeyboardHandler[] = [handleUndo, handleRedo];

const handlers: KeyboardHandler[] = [
  handleDelete,
  handleEscape,
  handleUndo,
  handleRedo,
  handleLayoutManager,
  handleNewLayout,
  handleSelectAll,
  handleDuplicate,
  handleRotate,
  handleZoom,
  handleLayerNavigation,
  handleToolSwitch,
  handleBinCycling,
  handleCategoryCycling,
  handleQuickLabel,
  handleHalfBinToggle,
  handlePaintModeToggle,
  handleNudge,
];

interface UseKeyboardOptions {
  /** Skip binding the listener entirely (non-layout routes). */
  readonly disabled?: boolean;
}

export function useKeyboard({ disabled = false }: UseKeyboardOptions = {}) {
  const t = useTranslation();

  const {
    selectedBinIds,
    focusedBinId,
    setSelectedBins,
    setFocusedBin,
    activeLayerId,
    setActiveLayer,
    showQuickLabel,
    activeCategoryId,
    setActiveCategory,
  } = useSelectionStore(
    useShallow((state) => ({
      selectedBinIds: state.selectedBinIds,
      focusedBinId: state.focusedBinId,
      setSelectedBins: state.setSelectedBins,
      setFocusedBin: state.setFocusedBin,
      activeLayerId: state.activeLayerId,
      setActiveLayer: state.setActiveLayer,
      showQuickLabel: state.showQuickLabel,
      activeCategoryId: state.activeCategoryId,
      setActiveCategory: state.setActiveCategory,
    }))
  );

  const { setInteraction, paintSize, setPaintSize, cancelNewDesignDraw } = useInteractionStore(
    useShallow((state) => ({
      setInteraction: state.setInteraction,
      paintSize: state.paintSize,
      setPaintSize: state.setPaintSize,
      cancelNewDesignDraw: state.cancelNewDesignDraw,
    }))
  );

  const { zoomIn, zoomOut, setShowLayoutManager } = useViewStore(
    useShallow((state) => ({
      zoomIn: state.zoomIn,
      zoomOut: state.zoomOut,
      setShowLayoutManager: state.setShowLayoutManager,
    }))
  );

  const requestHalfGridToggle = useHalfGridModeStore((state) => state.requestHalfGridToggle);
  const addToast = useToastStore((state) => state.addToast);
  const { navigateToDesigner } = useDesignerRouting();
  const { handleNavigationKey } = useGridNavigation();
  const layout = useLayoutStore((state) => state.layout);
  const { deleteBins, duplicateBin, updateBin } = useMutations();
  const { createNewLayout } = useLayoutSwitcher();

  const { undo, redo, canUndo, canRedo } = useHistoryStore(
    useShallow((state) => ({
      undo: state.undo,
      redo: state.redo,
      canUndo: state.canUndo,
      canRedo: state.canRedo,
    }))
  );

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (isTextEntryTarget(e.target)) return;
      const onControl = isFormControlTarget(e.target);
      // Ctrl+Alt is AltGr on some keyboards, which types a character.
      if (onControl && e.altKey) return;
      const active = onControl ? formControlHandlers : handlers;

      const ctx: KeyboardContext = {
        layout,
        selectedBinIds,
        focusedBinId,
        activeLayerId,
        activeCategoryId,
        canUndo,
        canRedo,
        undo,
        redo,
        setSelectedBins,
        setFocusedBin,
        setActiveLayer,
        setActiveCategory,
        showQuickLabel,
        setInteraction,
        paintSize,
        setPaintSize,
        cancelNewDesignDraw,
        zoomIn,
        zoomOut,
        setShowLayoutManager,
        createNewLayout,
        batch,
        deleteBins,
        duplicateBin,
        updateBin,
        requestHalfGridToggle,
        handleNavigationKey,
        navigateToDesigner,
        addToast,
        t,
      };

      for (const handler of active) {
        if (handler(e, ctx)) return;
      }
    },
    [
      selectedBinIds,
      focusedBinId,
      layout,
      canUndo,
      canRedo,
      undo,
      redo,
      zoomIn,
      zoomOut,
      deleteBins,
      duplicateBin,
      updateBin,
      setSelectedBins,
      setFocusedBin,
      setInteraction,
      paintSize,
      setPaintSize,
      cancelNewDesignDraw,
      handleNavigationKey,
      activeLayerId,
      setActiveLayer,
      showQuickLabel,
      activeCategoryId,
      setActiveCategory,
      requestHalfGridToggle,
      setShowLayoutManager,
      createNewLayout,
      addToast,
      navigateToDesigner,
      t,
    ]
  );

  useEffect(() => {
    if (disabled) return;
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown, disabled]);
}
