import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useSplitOptionsSection } from './useSplitOptionsSection';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useSettingsStore } from '@/core/store';
import { useLayoutStore } from '@/core/store/layout';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import { DEFAULT_SPLIT_CONNECTOR_CONFIG } from '@/features/bin-designer/constants/defaults';

describe('useSplitOptionsSection', () => {
  beforeEach(() => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS },
      ui: { ...DEFAULT_UI_STATE },
    });
    useSettingsStore.setState({
      settings: {
        ...useSettingsStore.getState().settings,
        defaultPrintBedSize: 256,
        defaultGridUnitMm: 42,
        defaultHeightUnitMm: 7,
      },
    });
    useLayoutStore.getState().setPrintBedSize(256);
  });

  it('reports a long bin as fitting diagonally, not needing a split', () => {
    useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, width: 1.5, depth: 7 } });
    const { result } = renderHook(() => useSplitOptionsSection());
    expect(result.current.fitsDiagonally).toBe(true);
    expect(result.current.needsSplit).toBe(false);
    expect(result.current.pieceCount).toBe(1);
  });

  it('shows the print-fit section for a bin that fits only diagonally', () => {
    useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, width: 1.5, depth: 7 } });
    const { result } = renderHook(() => useSplitOptionsSection());
    expect(result.current.bedFitShown).toBe(false);
    expect(result.current.printFitShown).toBe(true);
    expect(result.current.splitOptionsShown).toBe(false);
  });

  it('shows the print-fit section for a slanted bin too long for the bed', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        width: 6,
        depth: 6,
        height: 6,
        slant: { angleDeg: 45, side: 'right' },
      },
    });
    const { result } = renderHook(() => useSplitOptionsSection());
    expect(result.current.bedFitShown).toBe(false);
    expect(result.current.printFitShown).toBe(true);
    expect(result.current.splitOptionsShown).toBe(false);
  });

  it('hides the print-fit section for a small bin with splitting on', () => {
    const { result } = renderHook(() => useSplitOptionsSection());
    expect(result.current.printFitShown).toBe(false);
  });

  it('reports needsSplit=false for small bin', () => {
    const { result } = renderHook(() => useSplitOptionsSection());
    expect(result.current.needsSplit).toBe(false);
    expect(result.current.pieceCount).toBe(1);
  });

  it('never splits a slanted bin, and flags one too long for the bed', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        width: 6,
        depth: 6,
        height: 6,
        slant: { angleDeg: 45, side: 'right' },
      },
    });
    const { result } = renderHook(() => useSplitOptionsSection());
    expect(result.current.needsSplit).toBe(false);
    expect(result.current.slantTooLarge).toBe(true);
  });

  it('does not flag a slanted bin that fits', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, slant: { angleDeg: 45, side: 'right' } },
    });
    const { result } = renderHook(() => useSplitOptionsSection());
    expect(result.current.slantTooLarge).toBe(false);
  });

  it('reports needsSplit=true for oversized bin', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, width: 8, depth: 3 },
    });
    const { result } = renderHook(() => useSplitOptionsSection());
    expect(result.current.needsSplit).toBe(true);
    expect(result.current.pieceCount).toBe(2);
  });

  describe('with splitting turned off', () => {
    it('keeps an oversized bin whole and says it is larger than the bed', () => {
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, width: 8, depth: 3, splitToFitBed: false },
      });
      const { result } = renderHook(() => useSplitOptionsSection());
      expect(result.current.splitToFitBed).toBe(false);
      expect(result.current.needsSplit).toBe(false);
      expect(result.current.keptWhole).toBe(true);
      expect(result.current.pieceCount).toBe(1);
    });

    it('turns splitting off and back on through the store', () => {
      useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, width: 8, depth: 3 } });
      const { result } = renderHook(() => useSplitOptionsSection());
      expect(result.current.splitToFitBed).toBe(true);

      act(() => result.current.handlers.toggleSplitToFitBed());
      expect(useDesignerStore.getState().params.splitToFitBed).toBe(false);
      expect(result.current.keptWhole).toBe(true);

      act(() => result.current.handlers.toggleSplitToFitBed());
      expect(useDesignerStore.getState().params.splitToFitBed).toBeUndefined();
      expect(result.current.needsSplit).toBe(true);
    });
  });

  it("splits against the layout's bed, not the default for new layouts", () => {
    // A 6x2 bin is 252mm long: whole on the 256mm default, two 3x2 halves on a
    // 220mm bed set in the planner.
    useLayoutStore.getState().setPrintBedSize(220);
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, width: 6, depth: 2 },
    });
    const { result } = renderHook(() => useSplitOptionsSection());
    expect(result.current.printBedSize).toEqual({ width: 220, depth: 220 });
    expect(result.current.needsSplit).toBe(true);
    expect(result.current.splitAxis).toBe('width');
    expect(result.current.pieceCount).toBe(2);
  });

  it('offers a split for a bin whose overhang overruns the bed', () => {
    // 4 x 42mm is 168mm of grid, inside a 180mm bed — but the overhang makes the
    // real part 271.5mm wide, and the panel used to report no split at all.
    useLayoutStore.getState().setPrintBedSize(180);
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        width: 4,
        depth: 4,
        overhang: { left: 61.5, right: 42, front: 0, back: 0, enabled: true },
      },
    });
    const { result } = renderHook(() => useSplitOptionsSection());
    expect(result.current.needsSplit).toBe(true);
    expect(result.current.splitAxis).toBe('width');
    expect(result.current.pieceCount).toBe(2);
  });

  it('leaves a bin the overhang still fits unsplit', () => {
    useLayoutStore.getState().setPrintBedSize(180);
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        width: 4,
        depth: 4,
        overhang: { left: 10, right: 0, front: 0, back: 0, enabled: true },
      },
    });
    const { result } = renderHook(() => useSplitOptionsSection());
    expect(result.current.needsSplit).toBe(false);
  });

  it('uses DEFAULT_SPLIT_CONNECTOR_CONFIG when params.splitConnectors is undefined', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, width: 8 },
    });
    const { result } = renderHook(() => useSplitOptionsSection());
    expect(result.current.config).toEqual(DEFAULT_SPLIT_CONNECTOR_CONFIG);
  });

  it('toggleEnabled writes splitConnectors to store', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, width: 8 },
    });
    const { result } = renderHook(() => useSplitOptionsSection());

    act(() => {
      result.current.handlers.toggleEnabled();
    });

    expect(useDesignerStore.getState().params.splitConnectors?.enabled).toBe(false);
  });

  it('toggleWallConnector writes wallConnector to store', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, width: 8 },
    });
    const { result } = renderHook(() => useSplitOptionsSection());

    act(() => {
      result.current.handlers.toggleWallConnector();
    });

    expect(useDesignerStore.getState().params.splitConnectors?.wallConnector).toBe('key');
  });

  it('exposes splitViewMode from UI state', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, width: 8 },
    });
    const { result } = renderHook(() => useSplitOptionsSection());
    expect(result.current.splitViewMode).toBe('exploded');
  });

  it('setSplitViewMode updates UI state', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, width: 8 },
    });
    const { result } = renderHook(() => useSplitOptionsSection());

    act(() => {
      result.current.handlers.setSplitViewMode('assembled');
    });

    expect(useDesignerStore.getState().ui.splitViewMode).toBe('assembled');
  });

  it('returns splitAxis="width" when only width exceeds', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, width: 8, depth: 3 },
    });
    const { result } = renderHook(() => useSplitOptionsSection());
    expect(result.current.splitAxis).toBe('width');
  });

  it('returns splitAxis="depth" when only depth exceeds', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, width: 3, depth: 8 },
    });
    const { result } = renderHook(() => useSplitOptionsSection());
    expect(result.current.splitAxis).toBe('depth');
  });

  it('returns splitAxis="both" when both exceed', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, width: 8, depth: 8 },
    });
    const { result } = renderHook(() => useSplitOptionsSection());
    expect(result.current.splitAxis).toBe('both');
  });

  it('marks the alignment connector unavailable on lightweight bins', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        width: 8,
        base: { ...DEFAULT_BIN_PARAMS.base, lightweight: true },
      },
    });
    const { result } = renderHook(() => useSplitOptionsSection());
    expect(result.current.alignmentUnavailable).toBe(true);
  });

  it('toggleEnabled is a no-op when lightweight (floor scarf has no solid floor)', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        width: 8,
        splitConnectors: { ...DEFAULT_SPLIT_CONNECTOR_CONFIG, enabled: false },
        base: { ...DEFAULT_BIN_PARAMS.base, lightweight: true },
      },
    });
    const { result } = renderHook(() => useSplitOptionsSection());

    act(() => {
      result.current.handlers.toggleEnabled();
    });

    expect(useDesignerStore.getState().params.splitConnectors?.enabled).toBe(false);
  });

  it('keeps the alignment connector available on a non-flat lightweight=false bin', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, width: 8 },
    });
    const { result } = renderHook(() => useSplitOptionsSection());
    expect(result.current.alignmentUnavailable).toBe(false);
  });
});
