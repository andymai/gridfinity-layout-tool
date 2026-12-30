import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useDrawerSettings } from '@/shared/hooks/useDrawerSettings';
import { useLayoutStore } from '@/core/store/layout';
import {
  useInteractionStore,
  useSelectionStore,
  useToastStore,
  useHalfGridModeStore,
  useLibraryStore,
} from '@/core/store';
import { useSettingsStore } from '@/core/store/settings';
import { createTestBin, resetAllStores } from '@/test/testUtils';
import { CONSTRAINTS, STAGING_ID } from '@/core/constants';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { useDrawerFitOfferStore } from '@/core/store/drawerFitOffer';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { binId, gridUnits, heightUnits, mm } from '@/core/types';
import type { Bin } from '@/core/types';
import { layoutCommands } from '@/test/layoutCommands';

describe('useDrawerSettings', () => {
  beforeEach(() => {
    resetAllStores();
    // Set up a valid active layer for tests
    const layout = useLayoutStore.getState().layout;
    if (layout.layers.length > 0) {
      useSelectionStore.getState().setActiveLayer(layout.layers[0].id);
    }
  });

  describe('drawer dimensions', () => {
    it('returns current drawer dimensions', () => {
      const { result } = renderHook(() => useDrawerSettings());

      expect(result.current.drawer.width).toBe(10);
      expect(result.current.drawer.depth).toBe(8);
      expect(result.current.drawer.height).toBe(12);
    });

    it('shows the size that a drawer edge is being dragged to, in units and in mm', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() =>
        useInteractionStore
          .getState()
          .setDrawerSizePreview({ width: gridUnits(9), depth: gridUnits(8) })
      );

      expect(result.current.drawer.width).toBe(9);
      expect(result.current.realWorldDimensions.width).toBe(9 * 42);
    });

    it('handleDrawerWidthChange increases width by step', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => {
        result.current.handleDrawerWidthChange(1);
      });

      expect(result.current.drawer.width).toBe(11);
    });

    it('handleDrawerWidthChange decreases width by step', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => {
        result.current.handleDrawerWidthChange(-1);
      });

      expect(result.current.drawer.width).toBe(9);
    });

    it('handleDrawerDepthChange increases depth by step', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => {
        result.current.handleDrawerDepthChange(1);
      });

      expect(result.current.drawer.depth).toBe(9);
    });

    it('handleDrawerHeightChange increases height', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => {
        result.current.handleDrawerHeightChange(1);
      });

      expect(result.current.drawer.height).toBe(13);
    });

    it('handleDrawerHeightChange decreases height', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => {
        result.current.handleDrawerHeightChange(-1);
      });

      expect(result.current.drawer.height).toBe(11);
    });

    it('handleDrawerHeightChange stops at the smallest height', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => {
        result.current.handleDrawerHeightChange(-100);
      });

      expect(result.current.drawer.height).toBe(CONSTRAINTS.MIN_LAYER_HEIGHT);
    });

    it('handleDrawerHeightInput raises a smaller typed value to the smallest height', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => {
        result.current.handleDrawerHeightInput(7);
      });

      expect(result.current.drawer.height).toBe(CONSTRAINTS.MIN_LAYER_HEIGHT);
    });

    it('handleDrawerWidthInput sets width directly', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => {
        result.current.handleDrawerWidthInput(15);
      });

      expect(result.current.drawer.width).toBe(15);
    });

    it('handleDrawerWidthInput clamps to constraints', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => {
        result.current.handleDrawerWidthInput(100);
      });

      expect(result.current.drawer.width).toBe(CONSTRAINTS.GRID_MAX);
    });

    it('handleDrawerDepthInput sets depth directly', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => {
        result.current.handleDrawerDepthInput(20);
      });

      expect(result.current.drawer.depth).toBe(20);
    });

    it('handleDrawerHeightInput keeps the typed mm value at display precision', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => {
        result.current.handleDrawerHeightInput(85);
      });

      expect(Math.round(result.current.realWorldDimensions.height * 100) / 100).toBe(85);
    });
  });

  describe('half-bin mode', () => {
    it('returns halfGridMode state', () => {
      const { result } = renderHook(() => useDrawerSettings());

      expect(result.current.halfGridMode).toBe(false);
    });

    it('uses 0.5 step when halfGridMode is enabled', () => {
      useHalfGridModeStore.getState().setHalfGridMode(true);
      const { result } = renderHook(() => useDrawerSettings());

      expect(result.current.widthStep).toBe(0.5);
      expect(result.current.depthStep).toBe(0.5);
    });

    it('uses 1 step when halfGridMode is disabled', () => {
      const { result } = renderHook(() => useDrawerSettings());

      expect(result.current.widthStep).toBe(1);
      expect(result.current.depthStep).toBe(1);
    });

    it('uses 0.5 step when drawer has fractional width', () => {
      layoutCommands.updateDrawer({ width: gridUnits(10.5) });
      const { result } = renderHook(() => useDrawerSettings());

      expect(result.current.widthStep).toBe(0.5);
      expect(result.current.hasFractionalWidth).toBe(true);
    });

    it('uses 0.5 step when drawer has fractional depth', () => {
      layoutCommands.updateDrawer({ depth: gridUnits(8.5) });
      const { result } = renderHook(() => useDrawerSettings());

      expect(result.current.depthStep).toBe(0.5);
      expect(result.current.hasFractionalDepth).toBe(true);
    });

    it('handleHalfBinToggle toggles half-bin mode when no violations', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => {
        result.current.handleHalfBinToggle();
      });

      expect(result.current.halfGridMode).toBe(true);
    });

    it('handleHalfBinToggle opens the shared dialog when a bin sits on a half unit', () => {
      useHalfGridModeStore.getState().setHalfGridMode(true);

      const layout = useLayoutStore.getState().layout;
      layoutCommands.addBin({
        layerId: layout.layers[0].id,
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(1.5),
        depth: gridUnits(1),
        height: heightUnits(3),
        category: layout.categories[0].id,
        label: '',
        notes: '',
      });
      const fractionalId = useLayoutStore.getState().layout.bins[0].id;

      const { result } = renderHook(() => useDrawerSettings());

      act(() => {
        result.current.handleHalfBinToggle();
      });

      expect(result.current.halfGridMode).toBe(true);
      expect(useHalfGridModeStore.getState().blockedViolation).toEqual({
        type: 'fractional_bins_exist',
        binIds: [fractionalId],
        count: 1,
      });
    });

    it('handleDrawerWidthInput auto-enables half-bin mode for fractional value', () => {
      const { result } = renderHook(() => useDrawerSettings());

      expect(result.current.halfGridMode).toBe(false);

      act(() => {
        result.current.handleDrawerWidthInput(5.5);
      });

      expect(result.current.drawer.width).toBe(5.5);
      expect(result.current.halfGridMode).toBe(true);
      expect(useToastStore.getState().toasts).toHaveLength(1);
    });

    it('handleDrawerDepthInput auto-enables half-bin mode for fractional value', () => {
      const { result } = renderHook(() => useDrawerSettings());

      expect(result.current.halfGridMode).toBe(false);

      act(() => {
        result.current.handleDrawerDepthInput(4.5);
      });

      expect(result.current.drawer.depth).toBe(4.5);
      expect(result.current.halfGridMode).toBe(true);
      expect(useToastStore.getState().toasts).toHaveLength(1);
    });

    it('handleDrawerWidthInput snaps non-half fractional to nearest 0.5', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => {
        result.current.handleDrawerWidthInput(5.3);
      });

      expect(result.current.drawer.width).toBe(5.5);

      // Reset for next assertion
      act(() => {
        result.current.handleDrawerWidthInput(5.8);
      });

      expect(result.current.drawer.width).toBe(6);
    });

    it('handleDrawerWidthInput does not show toast if half-bin mode already enabled', () => {
      useHalfGridModeStore.getState().setHalfGridMode(true);
      const { result } = renderHook(() => useDrawerSettings());

      act(() => {
        result.current.handleDrawerWidthInput(5.5);
      });

      expect(result.current.drawer.width).toBe(5.5);
      expect(result.current.halfGridMode).toBe(true);
      expect(useToastStore.getState().toasts).toHaveLength(0);
    });

    it('handleDrawerWidthInput does not enable half-bin mode for whole number', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => {
        result.current.handleDrawerWidthInput(5);
      });

      expect(result.current.drawer.width).toBe(5);
      expect(result.current.halfGridMode).toBe(false);
      expect(useToastStore.getState().toasts).toHaveLength(0);
    });
  });

  describe('fractional edges', () => {
    it('returns default fractional edges', () => {
      const { result } = renderHook(() => useDrawerSettings());

      expect(result.current.fractionalEdges.x).toBe('end');
      expect(result.current.fractionalEdges.y).toBe('end');
    });

    it('handleFractionalEdgeChange updates x edge', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => {
        result.current.handleFractionalEdgeChange('x', 'start');
      });

      expect(result.current.fractionalEdges.x).toBe('start');
    });

    it('handleFractionalEdgeChange updates y edge', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => {
        result.current.handleFractionalEdgeChange('y', 'start');
      });

      expect(result.current.fractionalEdges.y).toBe('start');
    });
  });

  describe('physical units', () => {
    it('returns current physical units', () => {
      const { result } = renderHook(() => useDrawerSettings());

      expect(result.current.gridUnitMm).toBe(42);
      expect(result.current.heightUnitMm).toBe(7);
      expect(result.current.printBedSize).toBe(256);
    });

    it('handleGridUnitChange updates grid unit', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => {
        result.current.handleGridUnitChange(50);
      });

      expect(result.current.gridUnitMm).toBe(50);
    });

    it('handleGridUnitChange with a Y pitch stores the non-square grid', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => {
        result.current.handleGridUnitChange(48, 42);
      });

      expect(result.current.gridUnitMm).toBe(48);
      expect(result.current.gridUnitMmY).toBe(42);
    });

    it('resetGridfinityStandard clears a non-square Y pitch', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => {
        result.current.handleGridUnitChange(48, 40);
      });
      expect(result.current.gridUnitMmY).toBe(40);

      act(() => {
        result.current.resetGridfinityStandard();
      });

      expect(result.current.gridUnitMm).toBe(CONSTRAINTS.GRID_UNIT_MM_DEFAULT);
      expect(useLayoutStore.getState().layout.gridUnitMmY).toBeUndefined();
    });

    it('handleGridUnitChange without Y clears back to a square grid', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => {
        result.current.handleGridUnitChange(48, 42);
      });
      expect(result.current.gridUnitMmY).toBe(42);

      act(() => {
        result.current.handleGridUnitChange(48);
      });
      expect(result.current.gridUnitMmY).toBe(48);
      expect(useLayoutStore.getState().layout.gridUnitMmY).toBeUndefined();
    });

    it('setHeightUnitMm updates height unit', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => {
        result.current.setHeightUnitMm(10);
      });

      expect(result.current.heightUnitMm).toBe(10);
    });

    it('setPrintBedSize updates print bed size', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => {
        result.current.setPrintBedSize(300);
      });

      expect(result.current.printBedSize).toBe(300);
    });

    it('resetGridfinityStandard restores 42mm/7mm from non-standard values', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => {
        result.current.handleGridUnitChange(50);
        result.current.setHeightUnitMm(10);
      });
      expect(result.current.gridUnitMm).toBe(50);
      expect(result.current.heightUnitMm).toBe(10);

      act(() => {
        result.current.resetGridfinityStandard();
      });

      expect(result.current.gridUnitMm).toBe(CONSTRAINTS.GRID_UNIT_MM_DEFAULT);
      expect(result.current.heightUnitMm).toBe(CONSTRAINTS.HEIGHT_UNIT_MM_DEFAULT);
    });
  });

  describe('computed values', () => {
    it('computes real world dimensions correctly', () => {
      const { result } = renderHook(() => useDrawerSettings());

      expect(result.current.realWorldDimensions.width).toBe(10 * 42); // 420mm
      expect(result.current.realWorldDimensions.depth).toBe(8 * 42); // 336mm
      expect(result.current.realWorldDimensions.height).toBe(12 * 7); // 84mm
    });

    it('computes maxGridUnits based on print bed size', () => {
      const { result } = renderHook(() => useDrawerSettings());

      // Default: printBedSize=256, gridUnitMm=42
      // maxGridUnits = floor(256 / 42) = 6
      expect(result.current.maxGridUnits).toEqual({ width: 6, depth: 6 });
    });
  });

  describe('settings', () => {
    it('returns settings from store', () => {
      const { result } = renderHook(() => useDrawerSettings());

      expect(result.current.settings).toBe(useSettingsStore.getState().settings);
    });

    it('returns active layer height', () => {
      const { result } = renderHook(() => useDrawerSettings());

      // Default layer height is 3
      expect(result.current.activeLayerHeight).toBe(3);
    });
  });

  // Committing a measured drawer size records the measurement and offers
  // an opt-in fit, but never silently resizes the grid.
  describe('measured-mm fit', () => {
    // Default drawer is 10 × 8 at a 42mm pitch (420 × 336mm).
    it('records the measurement without resizing the grid', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => result.current.handleMeasuredCommit(400, 300));

      // Grid stays put (old behavior floored it to 9 × 7).
      expect(result.current.drawer.width).toBe(10);
      expect(result.current.drawer.depth).toBe(8);
      expect(result.current.measuredMm).toEqual({ width: 400, depth: 300 });
    });

    it('offers the tightest fit as an opt-in suggestion', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => result.current.handleMeasuredCommit(400, 300));

      // 400mm → 9.5 half-units is tighter than 9 whole; 300mm → 7 whole.
      expect(result.current.drawerFitSuggestion).toEqual(
        expect.objectContaining({ width: 9.5, depth: 7, isHalf: true })
      );
    });

    it('applies the fit only when accepted (half fit also enables half-grid)', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => result.current.handleMeasuredCommit(400, 300));
      act(() => result.current.acceptDrawerFitSuggestion());

      expect(result.current.drawer.width).toBe(9.5);
      expect(result.current.drawer.depth).toBe(7);
      expect(result.current.halfGridMode).toBe(true);
      expect(result.current.drawerFitSuggestion).toBeNull();
    });

    it('reports no fit, and offers none, for a drawer under the smallest grid', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => result.current.handleMeasuredCommit(20, 24));

      expect(result.current.drawerFitSuggestion).toBeNull();
      expect(result.current.drawerNoFit).toEqual({ minWidthMm: 21, minDepthMm: 21 });

      // At 40 x 50 mm, a half unit fits the 20 mm width but not the 24 mm depth.
      act(() => result.current.handleGridUnitChange(40, 50));
      expect(result.current.drawerNoFit).toEqual({ minWidthMm: 20, minDepthMm: 25 });

      act(() => result.current.handleMeasuredCommit(21, 300));
      expect(result.current.drawerNoFit).toBeNull();
    });

    it('drops the offer when undo restores the measurement it was not made for', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => result.current.handleMeasuredCommit(20, 20));
      act(() => result.current.handleMeasuredCommit(38, 38));
      expect(result.current.drawerFitSuggestion).toEqual(
        expect.objectContaining({ width: 0.5, depth: 0.5 })
      );

      act(() => useHistoryStore.getState().undo());

      expect(result.current.measuredMm).toEqual({ width: 20, depth: 20 });
      expect(result.current.drawerNoFit).not.toBeNull();
      expect(result.current.drawerFitSuggestion).toBeNull();
    });

    it('offers the fit of the smaller measurement once undo restores it', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => result.current.handleMeasuredCommit(400, 300));
      act(() => result.current.handleMeasuredCommit(500, 300));
      expect(result.current.drawerFitSuggestion).toEqual(
        expect.objectContaining({ width: 11.5, depth: 7 })
      );

      act(() => useHistoryStore.getState().undo());

      expect(result.current.measuredMm).toEqual({ width: 400, depth: 300 });
      expect(result.current.drawerFitSuggestion).toEqual(
        expect.objectContaining({ width: 9.5, depth: 7 })
      );
    });

    it('offers no suggestion when the grid already fits', () => {
      const { result } = renderHook(() => useDrawerSettings());

      // Exactly the current grid extent: 10 × 8 at 42mm.
      act(() => result.current.handleMeasuredCommit(420, 336));

      expect(result.current.drawerFitSuggestion).toBeNull();
    });

    it('remembers a dismissal so the same measurement does not re-nag', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => result.current.handleMeasuredCommit(400, 300));
      expect(result.current.drawerFitSuggestion).not.toBeNull();

      act(() => result.current.dismissDrawerFitSuggestion());
      expect(result.current.drawerFitSuggestion).toBeNull();

      // Re-committing the identical measurement stays quiet.
      act(() => result.current.handleMeasuredCommit(400, 300));
      expect(result.current.drawerFitSuggestion).toBeNull();

      // A different measurement offers a fit again.
      act(() => result.current.handleMeasuredCommit(500, 300));
      expect(result.current.drawerFitSuggestion).not.toBeNull();
    });

    it('keeps the offer, and a dismissal, when the panel closes and opens again', () => {
      const closed = renderHook(() => useDrawerSettings());
      act(() => closed.result.current.handleMeasuredCommit(500, 345));
      act(() => closed.result.current.acceptDrawerFitSuggestion());
      closed.unmount();
      act(() => {
        useHistoryStore.getState().undo();
      });

      const opened = renderHook(() => useDrawerSettings());
      expect(opened.result.current.drawerFitSuggestion).toMatchObject({ width: 11.5, depth: 8 });
      act(() => opened.result.current.dismissDrawerFitSuggestion());
      opened.unmount();

      const again = renderHook(() => useDrawerSettings());
      act(() => again.result.current.handleMeasuredCommit(500, 345, 80));
      expect(again.result.current.drawerFitSuggestion).toBeNull();
    });

    it('stays dismissed when undo goes back to the dismissed measurement', () => {
      const { result } = renderHook(() => useDrawerSettings());
      act(() => result.current.handleMeasuredCommit(400, 300));
      act(() => result.current.dismissDrawerFitSuggestion());
      act(() => result.current.handleMeasuredCommit(500, 300));

      act(() => {
        useHistoryStore.getState().undo();
      });

      expect(result.current.measuredMm).toEqual({ width: 400, depth: 300 });
      expect(result.current.drawerFitSuggestion).toBeNull();
    });

    it('drops the suggestion when the grid pitch changes (unit counts are stale)', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => result.current.handleMeasuredCommit(400, 300));
      expect(result.current.drawerFitSuggestion).not.toBeNull();

      // The fit's unit counts were computed at 42mm; a new pitch invalidates them.
      act(() => result.current.handleGridUnitChange(40));
      expect(result.current.drawerFitSuggestion).toBeNull();
    });

    it('fills the gap around the grid with the baseplate, in one undo step', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => result.current.handleMeasuredCommit(430, 345));

      expect(result.current.drawer.width).toBe(10);
      expect(result.current.drawerFitSuggestion).toBeNull();
      expect(useLayoutStore.getState().layout.baseplateParams).toMatchObject({
        paddingLeft: 5,
        paddingRight: 5,
        paddingFront: 4.5,
        paddingBack: 4.5,
      });
      expect(result.current.plateFillsGap).toBe(true);

      act(() => useHistoryStore.getState().undo());

      expect(result.current.measuredMm).toBeUndefined();
      expect(useLayoutStore.getState().layout.baseplateParams?.paddingLeft ?? 0).toBe(0);
      expect(result.current.plateFillsGap).toBe(false);
    });

    it('fills the gap that the accepted fit leaves', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => result.current.handleMeasuredCommit(500, 345));
      expect(result.current.plateFillsGap).toBe(false);
      expect(result.current.fitFillsGap).toBe(true);
      act(() => result.current.acceptDrawerFitSuggestion());

      // 11.5 units are 483mm of the 500mm drawer.
      expect(result.current.drawer.width).toBe(11.5);
      expect(useLayoutStore.getState().layout.baseplateParams).toMatchObject({
        paddingLeft: 8.5,
        paddingRight: 8.5,
        paddingFront: 4.5,
        paddingBack: 4.5,
      });
      expect(result.current.plateFillsGap).toBe(true);
    });

    it('follows a corrected size, and fills the new gap once the new fit is accepted', () => {
      const { result } = renderHook(() => useDrawerSettings());
      act(() => result.current.handleMeasuredCommit(430, 345));

      act(() => result.current.handleMeasuredCommit(500, 345));
      expect(useLayoutStore.getState().layout.baseplateParams?.paddingLeft).toBe(0);
      expect(result.current.plateFillsGap).toBe(false);
      expect(result.current.fitFillsGap).toBe(true);

      act(() => result.current.acceptDrawerFitSuggestion());
      expect(useLayoutStore.getState().layout.baseplateParams).toMatchObject({
        paddingLeft: 8.5,
        paddingRight: 8.5,
      });
    });

    it('trims a bin that was grown into a margin when the drawer turns out smaller', () => {
      const { result } = renderHook(() => useDrawerSettings());
      act(() => result.current.handleMeasuredCommit(430, 345));
      const { layout } = useLayoutStore.getState();
      useLayoutStore.getState().importLayout({
        ...layout,
        bins: [
          createTestBin({
            layerId: layout.layers[0].id,
            x: gridUnits(0),
            y: gridUnits(0),
            overhang: { left: mm(5), right: mm(0), front: mm(0), back: mm(0) },
          }),
        ],
      });

      act(() => result.current.handleMeasuredCommit(424, 345));

      expect(useLayoutStore.getState().layout.baseplateParams?.paddingLeft).toBe(2);
      expect(useLayoutStore.getState().layout.bins[0].overhang?.left).toBe(2);
    });

    const margins = () => {
      const plate = useLayoutStore.getState().layout.baseplateParams;
      return [plate?.paddingLeft, plate?.paddingRight, plate?.paddingFront, plate?.paddingBack].map(
        Number
      );
    };

    it('still fills the gap when the height is added before the fit is accepted', () => {
      const { result } = renderHook(() => useDrawerSettings());
      act(() => result.current.handleMeasuredCommit(430, 345));
      act(() => result.current.handleMeasuredCommit(500, 345));

      act(() => result.current.handleMeasuredCommit(500, 345, 80));
      expect(result.current.fitFillsGap).toBe(true);
      act(() => result.current.acceptDrawerFitSuggestion());

      expect(margins()).toEqual([8.5, 8.5, 4.5, 4.5]);
    });

    it.each([
      ['a typo', 340],
      ['a typo that is too large', 4300],
    ])('fills the gap of the right size after %s', (_name, typo) => {
      const { result } = renderHook(() => useDrawerSettings());
      act(() => result.current.handleMeasuredCommit(430, 345));
      act(() => result.current.handleMeasuredCommit(typo, 345));

      act(() => result.current.handleMeasuredCommit(434, 345));

      expect(margins()).toEqual([7, 7, 4.5, 4.5]);
    });

    it('fills the gap that a new grid pitch leaves, in one undo step', () => {
      const { result } = renderHook(() => useDrawerSettings());
      act(() => result.current.handleMeasuredCommit(430, 345));

      act(() => result.current.handleGridUnitChange(40, 41));
      expect(margins()).toEqual([15, 15, 8.5, 8.5]);
      act(() => result.current.handleMeasuredCommit(432, 345));
      expect(margins()).toEqual([16, 16, 8.5, 8.5]);

      act(() => result.current.resetGridfinityStandard());
      expect(margins()).toEqual([6, 6, 4.5, 4.5]);
      act(() => {
        useHistoryStore.getState().undo();
      });
      expect(result.current.gridUnitMm).toBe(40);
      expect(margins()).toEqual([16, 16, 8.5, 8.5]);
    });

    it('has no margins while they cannot fill the drawer', () => {
      const { result } = renderHook(() => useDrawerSettings());
      act(() => result.current.handleMeasuredCommit(430, 345));

      act(() => result.current.handleMeasuredCommit(500, 345));

      expect(margins()).toEqual([0, 0, 0, 0]);
      expect(result.current.plateFillsGap).toBe(false);
    });

    it('fills the gap again after the size was cleared', () => {
      const { result } = renderHook(() => useDrawerSettings());
      act(() => result.current.handleMeasuredCommit(430, 345));
      act(() => result.current.clearMeasurement());
      expect(margins()).toEqual([0, 0, 0, 0]);

      act(() => result.current.handleMeasuredCommit(436, 345));

      expect(margins()).toEqual([8, 8, 4.5, 4.5]);
    });

    it('fills the gap again after an accepted fit was undone', () => {
      const { result } = renderHook(() => useDrawerSettings());
      act(() => result.current.handleMeasuredCommit(430, 345));
      act(() => result.current.handleMeasuredCommit(500, 345));
      act(() => result.current.acceptDrawerFitSuggestion());
      expect(result.current.drawerFitSuggestion).toBeNull();
      act(() => {
        useHistoryStore.getState().undo();
      });
      expect(result.current.drawerFitSuggestion).toMatchObject({ width: 11.5, isHalf: false });

      act(() => result.current.handleMeasuredCommit(434, 345));

      expect(margins()).toEqual([7, 7, 4.5, 4.5]);
    });

    it('fills the gap again after a drawer that the grid fits exactly', () => {
      const { result } = renderHook(() => useDrawerSettings());
      act(() =>
        layoutCommands.setBaseplateParams({
          ...DEFAULT_BASEPLATE_PARAMS,
          paddingRight: mm(10),
          paddingBack: mm(9),
          paddingAnchor: 'custom',
        })
      );
      act(() => result.current.handleMeasuredCommit(430, 345));
      act(() => result.current.handleMeasuredCommit(420, 336));
      expect(margins()).toEqual([0, 0, 0, 0]);

      act(() => result.current.handleMeasuredCommit(430, 345));

      expect(margins()).toEqual([5, 5, 4.5, 4.5]);
    });

    it('fills the gap when the steppers take the grid to the size of the drawer', () => {
      const { result } = renderHook(() => useDrawerSettings());
      act(() => result.current.handleMeasuredCommit(500, 345));
      act(() => result.current.dismissDrawerFitSuggestion());

      act(() => result.current.handleDrawerWidthChange(1));

      expect(margins()).toEqual([19, 19, 4.5, 4.5]);
      act(() => {
        useHistoryStore.getState().undo();
      });
      expect(result.current.drawer.width).toBe(10);
      expect(margins().every((margin) => margin === 0 || Number.isNaN(margin))).toBe(true);
    });

    it('keeps margins that were set by hand while the fit was open', () => {
      const { result } = renderHook(() => useDrawerSettings());
      act(() => result.current.handleMeasuredCommit(500, 345));
      act(() =>
        layoutCommands.setBaseplateParams({
          ...DEFAULT_BASEPLATE_PARAMS,
          paddingLeft: mm(3),
          paddingAnchor: 'custom',
        })
      );
      expect(result.current.fitFillsGap).toBe(false);

      act(() => result.current.acceptDrawerFitSuggestion());

      expect(margins()).toEqual([3, 0, 0, 0]);
    });

    it('does not promise to fill a gap when the fit leaves none', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => result.current.handleMeasuredCommit(504, 336));

      expect(result.current.drawerFitSuggestion).toMatchObject({ width: 12, depth: 8 });
      expect(result.current.fitFillsGap).toBe(false);
    });

    it('says so when a smaller margin sends a bin to the stash', () => {
      const { result } = renderHook(() => useDrawerSettings());
      act(() => result.current.handleMeasuredCommit(430, 345));
      const { layout } = useLayoutStore.getState();
      const at = { layerId: layout.layers[0].id, y: gridUnits(0) };
      const slant: Partial<Bin> = {
        extendToMargin: true,
        slant: { angleDeg: 45, side: 'right', endSupport: true },
      };
      useLayoutStore.getState().importLayout({
        ...layout,
        bins: [
          createTestBin({ ...at, id: binId('lean'), x: gridUnits(0), ...slant }),
          createTestBin({ ...at, id: binId('next'), x: gridUnits(1) }),
        ],
      });

      act(() => result.current.handleMeasuredCommit(420, 336));

      const { bins } = useLayoutStore.getState().layout;
      expect(bins.filter((bin) => bin.layerId === STAGING_ID).map((bin) => bin.id)).toEqual([
        'lean',
      ]);
      expect(useToastStore.getState().toasts.map((toast) => toast.message)).toContain(
        'Moved 1 bin to stash'
      );
    });

    it('leaves baseplate padding that was set by hand alone while the plate fits', () => {
      const { layout } = useLayoutStore.getState();
      const byHand = {
        ...DEFAULT_BASEPLATE_PARAMS,
        paddingLeft: mm(2),
        paddingAnchor: 'custom' as const,
      };
      useLayoutStore.getState().importLayout({ ...layout, baseplateParams: byHand });
      const { result } = renderHook(() => useDrawerSettings());

      act(() => result.current.handleMeasuredCommit(500, 345));
      expect(result.current.fitFillsGap).toBe(false);
      act(() => result.current.acceptDrawerFitSuggestion());

      expect(result.current.drawer.width).toBe(11.5);
      expect(useLayoutStore.getState().layout.baseplateParams).toMatchObject({
        paddingLeft: 2,
        paddingRight: 0,
        paddingFront: 0,
        paddingBack: 0,
      });
      expect(result.current.plateFillsGap).toBe(false);
    });
  });

  // A drawer link opens a whole-unit grid with its slack split into baseplate
  // padding: 405 × 480mm is 9 × 11 units with 13.5mm and 9mm a side.
  describe('drawer link fit', () => {
    function openLinkedDrawer(): void {
      const { layout, activeLayoutId } = useLayoutStore.getState();
      useLayoutStore.getState().importLayout(
        {
          ...layout,
          drawer: {
            ...layout.drawer,
            width: gridUnits(9),
            depth: gridUnits(11),
            measuredMm: { width: 405, depth: 480 },
          },
          baseplateParams: {
            ...DEFAULT_BASEPLATE_PARAMS,
            syncWithLayout: true,
            paddingLeft: mm(13.5),
            paddingRight: mm(13.5),
            paddingFront: mm(9),
            paddingBack: mm(9),
          },
        },
        activeLayoutId ?? undefined,
        'init'
      );
      useDrawerFitOfferStore
        .getState()
        .offerFor(
          useLibraryStore.getState().library.activeLayoutId,
          useLayoutStore.getState().layout
        );
    }

    it('offers the tighter half-unit fit the link could not apply', () => {
      openLinkedDrawer();
      const { result } = renderHook(() => useDrawerSettings());

      expect(result.current.drawerFitSuggestion).toEqual(
        expect.objectContaining({ width: 9.5, depth: 11, isHalf: true })
      );
    });

    it('refits the padding that would push the fitted plate past the drawer', () => {
      openLinkedDrawer();
      const { result } = renderHook(() => useDrawerSettings());

      act(() => result.current.acceptDrawerFitSuggestion());

      expect(result.current.drawer.width).toBe(9.5);
      // 9.5 units are 399mm, so 6mm of the 405mm drawer is left for padding.
      expect(useLayoutStore.getState().layout.baseplateParams).toMatchObject({
        paddingLeft: 3,
        paddingRight: 3,
        paddingFront: 9,
        paddingBack: 9,
      });
      expect(result.current.drawerFitSuggestion).toBeNull();
    });

    it('stops offering once dismissed', () => {
      openLinkedDrawer();
      const { result } = renderHook(() => useDrawerSettings());

      act(() => result.current.dismissDrawerFitSuggestion());

      expect(result.current.drawerFitSuggestion).toBeNull();
    });

    it('stops offering once the grid is resized by hand', () => {
      openLinkedDrawer();
      const { result } = renderHook(() => useDrawerSettings());

      act(() => result.current.handleDrawerWidthInput(8));

      expect(result.current.drawerFitSuggestion).toBeNull();
    });
  });

  describe('fitDrawerToMeasurement', () => {
    it('sizes a 330 × 500 mm drawer to 7 × 11 units, and one undo takes it back', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => result.current.fitDrawerToMeasurement(330, 500));

      expect(result.current.drawer.width).toBe(7);
      expect(result.current.drawer.depth).toBe(11);
      expect(result.current.measuredMm).toEqual({ width: 330, depth: 500 });

      act(() => useHistoryStore.getState().undo());

      expect(result.current.drawer.width).toBe(10);
      expect(result.current.drawer.depth).toBe(8);
      expect(result.current.measuredMm).toBeUndefined();
    });

    it('takes a height that is not a whole number of units, in the same undo step', () => {
      const { result } = renderHook(() => useDrawerSettings());
      const before = result.current.drawer.height;

      act(() => result.current.fitDrawerToMeasurement(330, 500, 100));

      expect(result.current.drawer).toEqual({ width: 7, depth: 11, height: 14.28 });
      expect(result.current.measuredMm).toEqual({ width: 330, depth: 500, height: 100 });
      expect(result.current.drawerHeightDisplayMm).toBe(100);

      act(() => useHistoryStore.getState().undo());

      expect(result.current.drawer).toEqual({ width: 10, depth: 8, height: before });
      expect(result.current.measuredMm).toBeUndefined();
    });

    it('lowers a layer that is above a shallow drawer, and undo takes it back', () => {
      const { result } = renderHook(() => useDrawerSettings());
      const layerHeight = () => useLayoutStore.getState().layout.layers[0].height;
      const before = layerHeight();
      expect(before).toBeGreaterThan(2);

      act(() => result.current.fitDrawerToMeasurement(330, 500, 15));
      expect(layerHeight()).toBe(2);

      act(() => useHistoryStore.getState().undo());
      expect(layerHeight()).toBe(before);
      expect(result.current.measuredMm).toBeUndefined();
    });

    it('keeps the drawer height without a measured one', () => {
      const { result } = renderHook(() => useDrawerSettings());
      const before = result.current.drawer.height;

      act(() => result.current.fitDrawerToMeasurement(330, 500));

      expect(result.current.drawer.height).toBe(before);
    });

    it('fills the gap around the grid on both axes, in the same undo step', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => result.current.fitDrawerToMeasurement(300, 410, 100));

      expect(useLayoutStore.getState().layout.baseplateParams).toEqual(
        expect.objectContaining({
          paddingLeft: 3,
          paddingRight: 3,
          paddingFront: 16,
          paddingBack: 16,
        })
      );
      expect(result.current.plateFillsGap).toBe(true);

      act(() => useHistoryStore.getState().undo());

      const { layout } = useLayoutStore.getState();
      expect(layout.baseplateParams?.paddingLeft ?? 0).toBe(0);
      expect(layout.drawer.width).toBe(10);
      expect(result.current.measuredMm).toBeUndefined();
      expect(useHistoryStore.getState().canUndo).toBe(false);
    });

    it('fills the gap of a size in inches without going over the drawer', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => result.current.fitDrawerToMeasurement(12 * 25.4, 15.75 * 25.4));

      const plate = useLayoutStore.getState().layout.baseplateParams;
      const { width, depth } = result.current.drawer;
      const outerWidth = width * 42 + (plate?.paddingLeft ?? 0) + (plate?.paddingRight ?? 0);
      const outerDepth = depth * 42 + (plate?.paddingFront ?? 0) + (plate?.paddingBack ?? 0);
      expect(outerWidth).toBeCloseTo(304.8, 2);
      expect(outerDepth).toBeCloseTo(400.05, 2);
      expect(outerDepth).toBeLessThanOrEqual(400.05 + 1e-6);
    });

    it('adds no margins to a grid that takes the whole drawer', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => result.current.fitDrawerToMeasurement(294, 420));

      const plate = useLayoutStore.getState().layout.baseplateParams;
      expect(plate?.paddingLeft ?? 0).toBe(0);
      expect(plate?.paddingRight ?? 0).toBe(0);
      expect(plate?.paddingFront ?? 0).toBe(0);
      expect(plate?.paddingBack ?? 0).toBe(0);
    });

    it('keeps margins that a person set', () => {
      const { layout } = useLayoutStore.getState();
      const own = {
        ...DEFAULT_BASEPLATE_PARAMS,
        paddingLeft: mm(1),
        paddingAnchor: 'custom' as const,
      };
      useLayoutStore.setState({ layout: { ...layout, baseplateParams: own } });
      const { result } = renderHook(() => useDrawerSettings());

      act(() => result.current.fitDrawerToMeasurement(300, 410));

      expect(useLayoutStore.getState().layout.baseplateParams).toEqual(own);
    });

    it('offers the tighter half-unit fit after the whole-unit one lands', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => result.current.fitDrawerToMeasurement(400, 300));

      expect(result.current.drawer.width).toBe(9);
      expect(result.current.drawer.depth).toBe(7);
      expect(result.current.halfGridMode).toBe(false);
      expect(result.current.drawerFitSuggestion).toEqual(
        expect.objectContaining({ width: 9.5, depth: 7, isHalf: true })
      );
    });

    it('offers the tighter fit to the settings that did not set the size', () => {
      const card = renderHook(() => useDrawerSettings());
      const sidebar = renderHook(() => useDrawerSettings());

      act(() => card.result.current.fitDrawerToMeasurement(400, 300));
      card.unmount();

      expect(sidebar.result.current.drawerFitSuggestion).toEqual(
        expect.objectContaining({ width: 9.5, depth: 7, isHalf: true })
      );
    });

    it('turns half-grid off again on undo when the fit turned it on', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => result.current.fitDrawerToMeasurement(30, 300));
      expect(result.current.halfGridMode).toBe(true);

      act(() => useHistoryStore.getState().undo());

      expect(result.current.halfGridMode).toBe(false);
      expect(result.current.drawer.width).toBe(10);
    });

    it('says so when a custom shape holds the grid above the measured size', () => {
      const { layout } = useLayoutStore.getState();
      useLayoutStore.setState({
        layout: {
          ...layout,
          drawer: {
            ...layout.drawer,
            outline: {
              vertices: [
                { x: 0, y: 0 },
                { x: 10 * 42, y: 0 },
                { x: 10 * 42, y: 8 * 42 },
                { x: 0, y: 8 * 42 },
              ],
            },
          },
        },
      });
      const { result } = renderHook(() => useDrawerSettings());

      act(() => result.current.fitDrawerToMeasurement(200, 200));

      expect(result.current.drawer.width).toBe(10);
      expect(useToastStore.getState().toasts).toHaveLength(1);
      expect(result.current.drawerFitSuggestion).toBeNull();
    });

    it('leaves the grid and stores nothing for a drawer under the smallest grid', () => {
      const { result } = renderHook(() => useDrawerSettings());

      act(() => result.current.fitDrawerToMeasurement(20, 300));

      expect(result.current.drawer.width).toBe(10);
      expect(result.current.drawer.depth).toBe(8);
      expect(result.current.measuredMm).toBeUndefined();
    });
  });
});
