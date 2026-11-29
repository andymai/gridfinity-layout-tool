import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useHalfGridModeStore, useSelectionStore } from '@/core/store';
import { useLayoutStore } from '@/core/store/layout';
import { useDrawerSettings } from '@/shared/hooks/useDrawerSettings';
import { resetAllStores } from '@/test/testUtils';
import { runDrawerFit } from './drawerFit';

const context = { origin: 'https://example.test' };

describe('drawer_fit and the Fit grid card', () => {
  beforeEach(() => {
    resetAllStores();
    const [layer] = useLayoutStore.getState().layout.layers;
    useSelectionStore.getState().setActiveLayer(layer.id);
  });

  it.each([
    [21, 21],
    [30, 30],
    [21, 50],
    [38, 38],
    [41, 41],
    [400, 300],
  ])('names the half-unit grid that the card offers for a %s x %s mm drawer', (w, d) => {
    const { result } = renderHook(() => useDrawerSettings());
    act(() => result.current.handleMeasuredCommit(w, d));
    const card = result.current.drawerFitSuggestion;
    if (card === null) throw new Error('the card offers no fit');
    expect(card.isHalf).toBe(true);

    const fit = runDrawerFit({ widthMm: w, depthMm: d }, context);
    expect(fit.isError).toBe(false);
    expect(fit.content).toContain(
      `Half-unit grid: ${card.width} x ${card.depth} units (${card.width * 42} x ${card.depth * 42} mm), ` +
        `spare room ${card.slackWidthMm} mm in width and ${card.slackDepthMm} mm in depth. It needs Half-grid mode.`
    );
  });

  it.each([
    [20, 20, false],
    [20.9, 20.9, false],
    [20, 300, false],
    [300, 20, false],
    [20, 20, true],
    [20, 300, true],
  ])(
    'offers no grid for a %s x %s mm drawer (half-grid %s), which drawer_fit refuses',
    (w, d, halfGrid) => {
      useHalfGridModeStore.getState().setHalfGridMode(halfGrid);
      const { result } = renderHook(() => useDrawerSettings());
      act(() => result.current.handleMeasuredCommit(w, d));

      expect(result.current.drawerFitSuggestion).toBeNull();
      expect(result.current.drawerNoFit).toEqual({ minWidthMm: 21, minDepthMm: 21 });
      expect(runDrawerFit({ widthMm: w, depthMm: d }, context).isError).toBe(true);
    }
  );
});
