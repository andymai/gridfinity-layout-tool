import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import { createUniformGrid } from '@/features/bin-designer/utils/compartments';
import { BinDimensions } from '@/features/bin-designer/components/preview/BinDimensions/BinDimensions';
import { CompartmentDimensions } from '@/features/bin-designer/components/preview/CompartmentDimensions/CompartmentDimensions';
import { GhostAuthoredDividers } from '@/features/bin-designer/components/preview/GhostAuthoredDividers/GhostAuthoredDividers';
import { SplitBinMeshes } from '@/features/bin-designer/components/preview/SplitBinMeshes/SplitBinMeshes';
import { expectPageStaysWhileFontLoads } from '@/test/suspendedText';
import { resetAllStores } from '@/test/testUtils';

vi.mock('@react-three/drei', async () => ({
  Line: () => <div data-testid="line" />,
  Text: (await import('@/test/suspendedText')).SuspendedText,
}));

vi.mock('@react-three/fiber', () => ({
  useFrame: () => {},
  useThree: () => ({ invalidate: () => {} }),
}));

describe('bin labels while their font loads', () => {
  beforeEach(() => resetAllStores());

  it('keeps the page and the lines of the bin sizes', () => {
    const container = expectPageStaysWhileFontLoads(
      <BinDimensions
        width={2}
        depth={3}
        gridUnitMm={42}
        segments={[
          { kind: 'baseplate', mm: 5, startMm: 0 },
          { kind: 'bin', mm: 42, startMm: 5 },
        ]}
        totalMm={47}
        expanded
        segmentLabel={({ kind }) => kind}
        stackPitchLabel="stacks +42 mm"
      />
    );
    expect(container.querySelectorAll('[data-testid="line"]')).toHaveLength(10);
  });

  it('keeps the page and the lines of the compartment sizes', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, compartments: createUniformGrid(2, 2, 1.2) },
      ui: { ...DEFAULT_UI_STATE, hoveredCompartmentId: 0 },
    });
    const container = expectPageStaysWhileFontLoads(<CompartmentDimensions />);
    expect(container.querySelectorAll('[data-testid="line"]')).toHaveLength(9);
  });

  it('keeps the page and the lines of the numbered dividers', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        style: 'slotted',
        slotConfig: {
          ...DEFAULT_BIN_PARAMS.slotConfig,
          layout: 'custom',
          customGrid: { cols: 2, rows: 2, cells: [0, 1, 2, 3] },
        },
      },
    });
    const container = expectPageStaysWhileFontLoads(<GhostAuthoredDividers />);
    expect(container.querySelectorAll('[data-testid="line"]')).toHaveLength(2);
  });

  it('keeps the page and the pieces of a split bin', () => {
    const params = { ...DEFAULT_BIN_PARAMS, width: 8, depth: 3 };
    useDesignerStore.setState({
      params,
      ui: {
        ...DEFAULT_UI_STATE,
        splitViewMode: 'exploded',
        splitPieceMeshes: [
          {
            label: 'A1',
            col: 1,
            row: 1,
            widthUnits: 4,
            depthUnits: 3,
            offsetX: 0,
            offsetY: 0,
            builtFrom: params,
            mesh: {
              vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
              normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
              indices: new Uint32Array([0, 1, 2]),
              edgeVertices: new Float32Array([0, 0, 0, 1, 0, 0]),
            },
          },
        ],
      },
    });
    const container = expectPageStaysWhileFontLoads(
      <SplitBinMeshes color="#ff0000" wireframe={false} />
    );
    expect(container.querySelector('mesh')).toBeVisible();
  });
});
