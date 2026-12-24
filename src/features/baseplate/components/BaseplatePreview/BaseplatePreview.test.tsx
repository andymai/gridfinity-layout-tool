import { beforeEach, describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import type * as GridfinityGeometry from '@/shared/printSettings/gridfinityGeometry';

vi.mock('three/examples/jsm/utils/BufferGeometryUtils.js', () => ({
  toCreasedNormals: vi.fn((geo: unknown) => geo),
}));

// Mock Three.js
vi.mock('three', () => ({
  Vector3: vi.fn().mockImplementation(() => ({
    normalize: vi.fn().mockReturnThis(),
    multiplyScalar: vi.fn().mockReturnThis(),
    add: vi.fn().mockReturnThis(),
    clone: vi.fn().mockReturnThis(),
    sub: vi.fn().mockReturnThis(),
    copy: vi.fn(),
    set: vi.fn(),
    lerpVectors: vi.fn(),
  })),
  Spherical: vi.fn().mockImplementation(() => ({
    setFromVector3: vi.fn().mockReturnThis(),
    radius: 100,
    phi: 1,
    theta: 1,
  })),
  Color: vi.fn(),
  ShaderMaterial: vi.fn().mockImplementation(() => ({ dispose: vi.fn() })),
  BufferGeometry: vi.fn().mockImplementation(() => ({
    setAttribute: vi.fn(),
    setIndex: vi.fn(),
    computeVertexNormals: vi.fn(),
    dispose: vi.fn(),
    clone: vi.fn().mockReturnThis(),
  })),
  Float32BufferAttribute: vi.fn(),
  BufferAttribute: vi.fn(),
  DoubleSide: 2,
}));

// Mock react-three/fiber
vi.mock('@react-three/fiber', () => ({
  Canvas: () => <canvas />,
  useThree: () => ({ invalidate: vi.fn(), camera: { position: { clone: vi.fn() } } }),
  useFrame: vi.fn(),
}));

// Its listeners need a real canvas, which the useThree stub above does not give.
vi.mock('@/shared/webgl/WebGLContextLossGuard', () => ({ WebGLContextLossGuard: () => null }));

vi.mock('@react-three/drei', () => ({
  OrbitControls: vi.fn(() => null),
  Text: vi.fn(() => null),
}));

vi.mock('@/shared/components/preview/FootprintGrid', () => ({
  FootprintGrid: vi.fn(() => null),
}));
vi.mock('@/shared/components/preview/BinAxisLabels', () => ({
  BinAxisLabels: vi.fn(() => null),
}));
vi.mock('@/shared/components/preview/GradientBackground', () => ({
  GradientBackground: vi.fn(() => null),
}));
vi.mock('@/shared/components/preview/Spinner', () => ({
  Spinner: vi.fn(() => null),
}));

vi.mock('@/shared/hooks/useThemeEffect', () => ({
  useThreeColors: () => ({
    groundBounce: '#1a1a2e',
    gradientTop: '#2a2a3e',
    gradientMid: '#252535',
    gradientBottom: '#2a2a3e',
    labelColor: '#ffffff',
    contactShadowColor: '#000000',
  }),
}));
vi.mock('@/shared/hooks/useResponsive', () => ({
  useResponsive: () => ({ isDesktop: true, isTouchDevice: false }),
}));
vi.mock('@/core/store', () => ({
  useSettingsStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({ settings: { baseplateFilamentColor: '#d4d8dc' } }),
}));
vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

const pageState = vi.hoisted(() => ({
  current: {} as Record<string, unknown>,
}));

// Mock internal modules
vi.mock('../../store/baseplatePageStore', () => ({
  useBaseplatePageStore: (selector: (state: Record<string, unknown>) => unknown) => {
    const state = {
      wasmStatus: 'ready',
      generation: { mesh: null, status: 'idle' },
      pieceMeshes: [],
      tiling: null,
      splitViewMode: 'assembled',
      hoveredPieceLabel: null,
      selectedPieceLabel: null,
      splitProgress: null,
      setSplitViewMode: vi.fn(),
      setSelectedPieceLabel: vi.fn(),
      ...pageState.current,
    };
    return selector(state);
  },
}));
vi.mock('./SplitBaseplateMeshes', () => ({
  SplitBaseplateMeshes: vi.fn(() => null),
}));
vi.mock('./GhostPaddingOutline', () => ({
  GhostPaddingOutline: vi.fn(() => null),
}));
vi.mock('./useMeshGeometry', () => ({
  useMeshGeometry: () => ({ geometry: null, edgesGeometry: null, hasPrecomputedNormals: false }),
}));
vi.mock('@/shared/printSettings/gridfinityGeometry', async (importOriginal) => {
  const actual = await importOriginal<typeof GridfinityGeometry>();
  return {
    ...actual,
    GRIDFINITY_SPEC: { ...actual.GRIDFINITY_SPEC, BASEPLATE_HEIGHT: 5 },
    plateProfileHeightMm: () => 5,
  };
});

const { BaseplatePreview } = await import('./BaseplatePreview');

describe('BaseplatePreview', () => {
  it('exports a component function', () => {
    expect(typeof BaseplatePreview).toBe('function');
  });

  it('imports shared material props for consistent rendering', async () => {
    const materialProps = await import('./materialProps');
    expect(materialProps.MESH_MATERIAL_PROPS).toBeDefined();
    expect(materialProps.MESH_MATERIAL_PROPS.roughness).toBe(0.45);
    expect(materialProps.EDGE_MATERIAL_PROPS).toBeDefined();
    expect(materialProps.EDGE_MATERIAL_PROPS.color).toBe('#000000');
  });
});

describe('BaseplatePreview scene visibility', () => {
  const vertices = new Float32Array([0, 0, 0]);

  const sceneIsVisible = (state: Record<string, unknown>): boolean => {
    pageState.current = state;
    const { container } = render(
      <BaseplatePreview
        width={4}
        depth={3}
        gridUnitMm={42}
        gridUnitMmY={42}
        paddingLeft={0}
        paddingRight={0}
        paddingFront={0}
        paddingBack={0}
      />
    );
    return container.querySelector('canvas')?.closest('.opacity-0') === null;
  };

  beforeEach(() => {
    pageState.current = {};
  });

  it.each([
    ['unsplit', { isSplit: false }],
    ['split', { isSplit: true }],
  ])('shows the scene while the first %s mesh builds', (_name, tiling) => {
    const generation = { mesh: null, status: 'generating' };
    expect(sceneIsVisible({ tiling, generation })).toBe(true);
    expect(sceneIsVisible({ tiling, generation, wasmStatus: 'loading' })).toBe(true);
  });

  it('shows the scene for a finished mesh', () => {
    expect(sceneIsVisible({ generation: { mesh: { vertices }, status: 'complete' } })).toBe(true);
  });

  it('hides an empty scene behind an error', () => {
    expect(sceneIsVisible({ generation: { mesh: null, status: 'error' } })).toBe(false);
    expect(
      sceneIsVisible({ generation: { mesh: null, status: 'generating' }, wasmStatus: 'error' })
    ).toBe(false);
  });
});
