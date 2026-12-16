import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '@testing-library/react';
import { resetAllStores } from '@/test/testUtils';
import { useLayoutStore } from '@/core/store/layout';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { gridUnits, mm } from '@/core/types';
import type { StoredBaseplateParams } from '@/core/types';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';
import { storedGenerationInput } from '../../hooks/storedGenerationInput';
import { computeSeamJunctions } from '../../utils/connectorKeys';
import { computeBaseplateTiling } from '../../utils/splitPlanner';
import { ConnectorKeyMeshes } from './ConnectorKeyMeshes';

vi.mock('@react-three/fiber', () => ({ useThree: () => ({ invalidate: vi.fn() }) }));

const KEYED: StoredBaseplateParams = {
  ...DEFAULT_BASEPLATE_PARAMS,
  connectorNubs: true,
  connectorStyle: 'dovetailKey',
};

/** Plan the plate as the generator does, and return the keys that its seams hold. */
function planPlate(): { xMm: number; yMm: number }[] {
  const { params, bedWidthMm, bedDepthMm } = storedGenerationInput();
  const tiling = computeBaseplateTiling(params, bedWidthMm, bedDepthMm);
  useBaseplatePageStore.getState().setTiling(tiling);
  return computeSeamJunctions(tiling, params);
}

function drawnKeys(): string[] {
  const { container } = render(<ConnectorKeyMeshes />);
  return [...container.querySelectorAll('mesh')].map((key) => key.getAttribute('position') ?? '');
}

describe('ConnectorKeyMeshes', () => {
  beforeEach(() => {
    resetAllStores();
    useBaseplatePageStore.getState().clearPreview();
    useBaseplatePageStore.getState().setSplitViewMode('assembled');
    useLayoutStore.setState((state) => ({
      layout: {
        ...state.layout,
        printBedSize: mm(220),
        drawer: { ...state.layout.drawer, width: gridUnits(8), depth: gridUnits(8) },
        baseplateParams: KEYED,
      },
    }));
  });

  it('draws a key at each seam of a grid that is not square', () => {
    useLayoutStore.setState((state) => ({
      layout: { ...state.layout, gridUnitMm: mm(42), gridUnitMmY: mm(50) },
    }));
    const seams = planPlate();
    expect(seams.length).toBeGreaterThan(0);
    expect(drawnKeys()).toEqual(seams.map((seam) => `${seam.xMm},${seam.yMm},0.1`));
  });

  it('draws the keys of previewed settings, and none after the preview ends', () => {
    useLayoutStore.setState((state) => ({
      layout: { ...state.layout, baseplateParams: DEFAULT_BASEPLATE_PARAMS },
    }));
    useBaseplatePageStore.getState().setPreviewParams(KEYED);
    const seams = planPlate();
    expect(seams.length).toBeGreaterThan(0);
    expect(drawnKeys()).toHaveLength(seams.length);

    useBaseplatePageStore.getState().setPreviewParams(null);
    expect(drawnKeys()).toHaveLength(0);
  });

  it('draws no key in the exploded view', () => {
    planPlate();
    useBaseplatePageStore.getState().setSplitViewMode('exploded');
    expect(drawnKeys()).toHaveLength(0);
  });
});
