import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mm } from '@/core/types';
import { DimensionLabels } from '@/features/baseplate/components/BaseplatePreview/DimensionLabels';
import { SplitBaseplateMeshes } from '@/features/baseplate/components/BaseplatePreview/SplitBaseplateMeshes';
import { StackedBaseplateMeshes } from '@/features/baseplate/components/BaseplatePreview/StackedBaseplateMeshes';
import { useBaseplatePageStore } from '@/features/baseplate/store/baseplatePageStore';
import { expectPageStaysWhileFontLoads } from '@/test/suspendedText';
import { resetAllStores } from '@/test/testUtils';

vi.mock('@react-three/drei', async () => ({
  Text: (await import('@/test/suspendedText')).SuspendedText,
}));

vi.mock('@react-three/fiber', () => ({
  useThree: () => ({ invalidate: () => {} }),
}));

const MESH = {
  vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
  normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  indices: new Uint32Array([0, 1, 2]),
  edgeVertices: new Float32Array([0, 0, 0, 1, 0, 0]),
  error: null,
  timingMs: 0,
};

describe('plate labels while their font loads', () => {
  beforeEach(() => {
    resetAllStores();
    useBaseplatePageStore.setState(useBaseplatePageStore.getInitialState(), true);
  });

  it('keeps the page and the leader lines of the plate sizes', () => {
    const container = expectPageStaysWhileFontLoads(
      <DimensionLabels
        width={2}
        depth={2}
        gridUnitMm={42}
        gridUnitMmY={42}
        paddingLeft={0}
        paddingRight={0}
        paddingFront={0}
        paddingBack={0}
      />
    );
    expect(container.querySelector('lineSegments')).toBeVisible();
  });

  it('keeps the page and the pieces of a split plate', () => {
    useBaseplatePageStore.setState({
      splitViewMode: 'exploded',
      pieceMeshes: [
        {
          label: 'A1',
          col: 0,
          row: 0,
          mesh: MESH,
          offsetX: 0,
          offsetY: 0,
          widthUnits: 2,
          depthUnits: 2,
          placementRotationDeg: 0,
        },
      ],
    });
    const container = expectPageStaysWhileFontLoads(
      <SplitBaseplateMeshes
        totalWidthUnits={2}
        totalDepthUnits={2}
        gridUnitMm={42}
        gridUnitMmY={42}
      />
    );
    expect(container.querySelector('mesh')).toBeVisible();
  });

  it('keeps the page and the towers of a stack print', () => {
    useBaseplatePageStore.setState((state) => ({
      generation: { ...state.generation, mesh: MESH },
    }));
    const container = expectPageStaysWhileFontLoads(
      <StackedBaseplateMeshes
        stack={{ enabled: true, gapMm: mm(0.2) }}
        color="#ffffff"
        separationMm={0}
      />
    );
    expect(container.querySelector('mesh')).toBeVisible();
  });
});
