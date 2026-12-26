import { beforeEach, describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { plateOfItsOwn } from '@/agent/changes/plateCentering';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { commandBus, createCommand } from '@/core/cqrs';
import { useLayoutStore } from '@/core/store/layout';
import { gridUnits, mm } from '@/core/types';
import { resetAllStores } from '@/test/testUtils';
import { setBaseplatePreview, useBaseplatePageStore } from '../store/baseplatePageStore';
import { useEndPreviewOnRestore } from './useEndPreviewOnRestore';

const proposed = { ...DEFAULT_BASEPLATE_PARAMS, magnetHoles: true };

function shapeDrawer(): void {
  useLayoutStore.setState((state) => ({
    layout: {
      ...state.layout,
      drawer: {
        ...state.layout.drawer,
        outline: {
          vertices: [
            { x: 0, y: 0 },
            { x: 168, y: 0 },
            { x: 168, y: 84 },
            { x: 84, y: 84 },
            { x: 84, y: 168 },
            { x: 0, y: 168 },
          ],
        },
      },
    },
  }));
}

beforeEach(() => {
  resetAllStores();
  useBaseplatePageStore.getState().clearPreview();
});

describe('useEndPreviewOnRestore', () => {
  it('keeps the preview through the Apply that writes it, and ends it on any other change', () => {
    renderHook(() => useEndPreviewOnRestore());
    useBaseplatePageStore.getState().setPreviewParams(proposed);
    useLayoutStore.setState((state) => ({
      layout: { ...state.layout, baseplateParams: { ...proposed } },
    }));
    expect(useBaseplatePageStore.getState().previewParams).toBe(proposed);
    useLayoutStore.setState((state) => ({
      layout: { ...state.layout, baseplateParams: { ...proposed, paddingLeft: mm(2) } },
    }));
    expect(useBaseplatePageStore.getState().previewParams).toBeNull();
  });

  it('ends the preview of a plate with another drawer size when the drawer changes', () => {
    renderHook(() => useEndPreviewOnRestore());
    const { drawer } = useLayoutStore.getState().layout;
    const plate = plateOfItsOwn(DEFAULT_BASEPLATE_PARAMS, { ...drawer, width: gridUnits(4) });
    setBaseplatePreview(plate, null, null, true);
    commandBus.dispatch(createCommand('drawer.update', { depth: gridUnits(drawer.depth + 1) }));
    expect(useBaseplatePageStore.getState().previewParams).toBeNull();
  });

  it('ends it also while the live plate has a size of its own', () => {
    renderHook(() => useEndPreviewOnRestore());
    const { drawer } = useLayoutStore.getState().layout;
    const own = { ...DEFAULT_BASEPLATE_PARAMS, syncWithLayout: false };
    useLayoutStore.setState((state) => ({ layout: { ...state.layout, baseplateParams: own } }));
    const plate = plateOfItsOwn(DEFAULT_BASEPLATE_PARAMS, { ...drawer, width: gridUnits(4) });
    setBaseplatePreview(plate, null, null, true);
    commandBus.dispatch(createCommand('drawer.update', { depth: gridUnits(drawer.depth + 1) }));
    expect(useBaseplatePageStore.getState().previewParams).toBeNull();
  });

  it('keeps the preview of a plate that syncs with the drawer when the drawer changes', () => {
    renderHook(() => useEndPreviewOnRestore());
    const { drawer } = useLayoutStore.getState().layout;
    useBaseplatePageStore.getState().setPreviewParams(proposed);
    commandBus.dispatch(createCommand('drawer.update', { depth: gridUnits(drawer.depth + 1) }));
    expect(useBaseplatePageStore.getState().previewParams).toBe(proposed);
  });

  it('ends a shift preview on a stepper edit of the live shift', () => {
    shapeDrawer();
    renderHook(() => useEndPreviewOnRestore());
    useBaseplatePageStore.getState().setPreview(null, { x: 3, y: 0 });
    commandBus.dispatch(createCommand('drawer.update', { gridShiftX: mm(1) }));
    expect(useLayoutStore.getState().layout.drawer.gridShiftX).toBe(1);
    expect(useBaseplatePageStore.getState().previewGridShift).toBeNull();
  });

  it('keeps a shift preview through the Apply that writes the same shift', () => {
    shapeDrawer();
    renderHook(() => useEndPreviewOnRestore());
    const shift = { x: 3, y: 0 };
    useBaseplatePageStore.getState().setPreview(proposed, shift);
    commandBus.dispatch(createCommand('drawer.update', { gridShiftX: mm(3) }));
    expect(useLayoutStore.getState().layout.drawer.gridShiftX).toBe(3);
    expect(useBaseplatePageStore.getState().previewGridShift).toBe(shift);
    expect(useBaseplatePageStore.getState().previewParams).toBe(proposed);
  });

  it('ends a settings preview, and the shift with it, when the live shift moves elsewhere', () => {
    shapeDrawer();
    renderHook(() => useEndPreviewOnRestore());
    useBaseplatePageStore.getState().setPreview(proposed, { x: 3, y: 0 });
    useLayoutStore.setState((state) => ({
      layout: { ...state.layout, drawer: { ...state.layout.drawer, gridShiftY: mm(-2) } },
    }));
    expect(useBaseplatePageStore.getState().previewParams).toBeNull();
    expect(useBaseplatePageStore.getState().previewGridShift).toBeNull();
  });

  it('keeps a low-profile preview through the Apply that writes it, and ends it on an Undo', () => {
    renderHook(() => useEndPreviewOnRestore());
    useBaseplatePageStore.getState().setPreview(null, null, true);
    useLayoutStore.setState((state) => ({ layout: { ...state.layout, lowProfileBase: true } }));
    expect(useBaseplatePageStore.getState().previewLowProfile).toBe(true);
    useLayoutStore.setState((state) => ({
      layout: { ...state.layout, lowProfileBase: undefined },
    }));
    expect(useBaseplatePageStore.getState().previewLowProfile).toBeNull();
  });

  it('ends a settings preview when the live low-profile base moves elsewhere', () => {
    renderHook(() => useEndPreviewOnRestore());
    useBaseplatePageStore.getState().setPreview(proposed, null);
    useLayoutStore.setState((state) => ({ layout: { ...state.layout, lowProfileBase: true } }));
    expect(useBaseplatePageStore.getState().previewParams).toBeNull();
  });
});
