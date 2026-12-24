import { describe, it, expect, beforeEach } from 'vitest';
import { resetAllStores } from '@/test/testUtils';
import { useLayoutStore } from '@/core/store/layout';
import { useSettingsStore } from '@/core/store/settings';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { gridUnits, mm } from '@/core/types';
import { buildFullParams } from '../utils/buildFullParams';
import { layoutGenerationInput } from '../utils/layoutGenerationInput';
import { baseplateTotalHeight } from '@/shared/printSettings/baseplateHeight';
import {
  setBaseplatePreview,
  useBaseplatePageStore,
} from '@/features/baseplate/store/baseplatePageStore';
import { storedGenerationInput } from './storedGenerationInput';

describe('storedGenerationInput', () => {
  beforeEach(() => {
    resetAllStores();
    useBaseplatePageStore.getState().clearPreview();
  });

  it('resolves a proposed change while it shows as a preview, as the stored plate', () => {
    const proposed = { ...DEFAULT_BASEPLATE_PARAMS, magnetHoles: true, paddingLeft: mm(6) };
    useLayoutStore.setState((state) => ({
      layout: { ...state.layout, baseplateParams: proposed },
    }));
    const asStored = storedGenerationInput();
    useLayoutStore.setState((state) => ({
      layout: { ...state.layout, baseplateParams: DEFAULT_BASEPLATE_PARAMS },
    }));
    useBaseplatePageStore.getState().setPreviewParams(proposed);
    expect(storedGenerationInput()).toEqual(asStored);
    useBaseplatePageStore.getState().setPreviewParams(null);
    expect(storedGenerationInput()).not.toEqual(asStored);
  });

  it('resolves the stored plate exactly as the params-change effect does', () => {
    const stored = { ...DEFAULT_BASEPLATE_PARAMS, ecoPlate: true };
    useLayoutStore.setState((state) => ({
      layout: {
        ...state.layout,
        gridUnitMm: mm(42),
        printBedSize: mm(220),
        printBedDepth: mm(180),
        lowProfileBase: true,
        baseplateParams: stored,
        drawer: {
          ...state.layout.drawer,
          width: gridUnits(5),
          depth: gridUnits(3),
          fractionalEdgeX: 'start',
        },
      },
    }));
    const nozzle = useSettingsStore.getState().settings.printSettings.nozzleSizeMm;
    const layout = useLayoutStore.getState().layout;

    const input = storedGenerationInput();

    expect(input.bedWidthMm).toBe(220);
    expect(input.bedDepthMm).toBe(180);
    expect(input.params).toEqual(
      buildFullParams(
        stored,
        5,
        3,
        42,
        'start',
        'end',
        nozzle,
        layout.drawer.outline,
        layout.magnetAnchor,
        42,
        0,
        0,
        true,
        { widthMm: 220, depthMm: 180 }
      )
    );
    expect(input.params.ecoPlate).toBe(true);
  });

  it('builds on a previewed low-profile base, and on the live one after the preview ends', () => {
    const live = storedGenerationInput();
    expect(live.params.lowProfileBase).toBeUndefined();

    setBaseplatePreview(null, null, true);
    const shown = storedGenerationInput();
    expect(shown.params.lowProfileBase).toBe(true);
    expect(baseplateTotalHeight(live.params) - baseplateTotalHeight(shown.params)).toBeCloseTo(
      1.1,
      9
    );
    expect(useLayoutStore.getState().layout.lowProfileBase).toBeUndefined();
    expect(storedGenerationInput(DEFAULT_BASEPLATE_PARAMS)).toEqual(live);

    useBaseplatePageStore.getState().clearPreview();
    expect(storedGenerationInput()).toEqual(live);
  });

  it('builds a previewed full-height base on a low-profile layout', () => {
    useLayoutStore.setState((state) => ({ layout: { ...state.layout, lowProfileBase: true } }));
    setBaseplatePreview(null, null, false);
    expect(storedGenerationInput().params.lowProfileBase).toBeUndefined();
    useBaseplatePageStore.getState().clearPreview();
    expect(storedGenerationInput().params.lowProfileBase).toBe(true);
  });

  it('builds on a previewed grid shift while the live drawer keeps its own', () => {
    const U = 42;
    useLayoutStore.setState((state) => ({
      layout: {
        ...state.layout,
        drawer: {
          ...state.layout.drawer,
          width: gridUnits(8),
          depth: gridUnits(8),
          outline: {
            vertices: [
              { x: 0, y: 0 },
              { x: 8 * U, y: 0 },
              { x: 8 * U, y: 4 * U },
              { x: 4 * U, y: 4 * U },
              { x: 4 * U, y: 8 * U },
              { x: 0, y: 8 * U },
            ],
          },
        },
      },
    }));
    const layout = useLayoutStore.getState().layout;
    const nozzle = useSettingsStore.getState().settings.printSettings.nozzleSizeMm;
    const live = storedGenerationInput();
    const shifted = layoutGenerationInput(
      { ...layout, drawer: { ...layout.drawer, gridShiftX: mm(3) } },
      DEFAULT_BASEPLATE_PARAMS,
      nozzle
    );
    expect(shifted).not.toEqual(live);

    useBaseplatePageStore.getState().setPreview(null, { x: 3, y: 0 });
    expect(storedGenerationInput()).toEqual(shifted);
    expect(useLayoutStore.getState().layout.drawer.gridShiftX ?? 0).toBe(0);
    // Named settings ask about the layout's own plate, on its live shift.
    expect(storedGenerationInput(DEFAULT_BASEPLATE_PARAMS)).toEqual(live);

    useBaseplatePageStore.getState().clearPreview();
    expect(storedGenerationInput()).toEqual(live);
  });

  it('uses the bed width for its depth when no depth is set', () => {
    useLayoutStore.setState((state) => ({
      layout: { ...state.layout, printBedSize: mm(256), printBedDepth: undefined },
    }));
    expect(storedGenerationInput().bedDepthMm).toBe(256);
  });
});
