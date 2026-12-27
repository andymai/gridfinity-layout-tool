import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { resetAllStores } from '@/test/testUtils';
import type { ReactNode } from 'react';
import { IsometricPreview } from './IsometricPreview';
import { useViewStore } from '@/core/store/view';
import { useLayoutStore } from '@/core/store/layout';
import { createDefaultLayout } from '@/core/constants';
import { heightUnits, layerId } from '@/core/types';

const canvasState = vi.hoisted(() => ({ error: null as Error | null }));

vi.mock('@react-three/fiber', () => ({
  Canvas: ({ children }: { children: ReactNode }) => {
    if (canvasState.error) throw canvasState.error;
    return <div data-testid="r3f-canvas">{children}</div>;
  },
  useThree: () => ({
    camera: {
      position: { set: vi.fn(), x: 0, y: 5, z: 5 },
      up: { set: vi.fn(), x: 0, y: 0, z: 1 },
      lookAt: vi.fn(),
      updateProjectionMatrix: vi.fn(),
    },
    invalidate: vi.fn(),
    gl: { domElement: document.createElement('canvas') },
    size: { width: 800, height: 600 },
    scene: {},
  }),
  useFrame: vi.fn(),
  extend: vi.fn(),
}));

vi.mock('@react-three/drei', () => ({
  OrbitControls: () => <div data-testid="orbit-controls" />,
  ContactShadows: () => <div data-testid="contact-shadows" />,
  Line: ({ points }: { points: unknown[] }) => (
    <div data-testid="line" data-points={points?.length} />
  ),
  Text: ({ children }: { children: ReactNode }) => <div data-testid="r3f-text">{children}</div>,
  Html: ({ children }: { children: ReactNode }) => <div data-testid="r3f-html">{children}</div>,
  Billboard: ({ children }: { children: ReactNode }) => (
    <div data-testid="billboard">{children}</div>
  ),
  Edges: () => <div data-testid="edges" />,
  MeshTransmissionMaterial: () => <div data-testid="mesh-transmission-material" />,
  Environment: () => <div data-testid="environment" />,
  Center: ({ children }: { children: ReactNode }) => <div data-testid="center">{children}</div>,
  Float: ({ children }: { children: ReactNode }) => <div data-testid="float">{children}</div>,
  RoundedBox: (props: Record<string, unknown>) => <div data-testid="rounded-box" {...props} />,
  Clone: ({ object }: { object: unknown }) => (
    <div data-testid="clone" data-object={String(object)} />
  ),
  useGLTF: Object.assign(
    vi.fn(() => ({ scene: { name: 'banana' }, nodes: {}, materials: {} })),
    { preload: vi.fn() }
  ),
}));

// Mock Three.js
vi.mock('three', () => {
  class Vector3 {
    x: number;
    y: number;
    z: number;

    constructor(x = 0, y = 0, z = 0) {
      this.x = x;
      this.y = y;
      this.z = z;
    }

    set = vi.fn().mockReturnThis();
    clone = vi.fn().mockReturnThis();
    normalize = vi.fn().mockReturnThis();
    multiplyScalar = vi.fn().mockReturnThis();
    add = vi.fn().mockReturnThis();
    sub = vi.fn().mockReturnThis();
    copy = vi.fn().mockReturnThis();
    lerp = vi.fn().mockReturnThis();
    toArray = vi.fn(() => [this.x, this.y, this.z]);
  }

  class Color {
    r = 0.5;
    g = 0.5;
    b = 0.5;
    set = vi.fn().mockReturnThis();
    getHex = vi.fn(() => 0xcccccc);
    lerp = vi.fn().mockReturnThis();
  }

  return {
    Vector3,
    Color,
    OrthographicCamera: class {
      position = new Vector3();
      zoom = 30;
      updateProjectionMatrix = vi.fn();
    },
    Spherical: class {
      setFromVector3 = vi.fn().mockReturnThis();
      radius = 10;
      phi = 0;
      theta = 0;
    },
    Box3: class {
      min = new Vector3();
      max = new Vector3();
      setFromObject = vi.fn().mockReturnThis();
      getSize = vi.fn(() => new Vector3(1, 1, 1));
    },
    BufferGeometry: class {
      setAttribute = vi.fn();
      setIndex = vi.fn();
      computeVertexNormals = vi.fn();
      dispose = vi.fn();
      translate = vi.fn();
    },
    Float32BufferAttribute: class {
      array: unknown;
      itemSize: number;

      constructor(array: unknown, itemSize: number) {
        this.array = array;
        this.itemSize = itemSize;
      }
    },
    BufferAttribute: class {
      array: unknown;
      itemSize: number;

      constructor(array: unknown, itemSize: number) {
        this.array = array;
        this.itemSize = itemSize;
      }
    },
    MeshStandardMaterial: class {
      dispose = vi.fn();
      color = new Color();
    },
    DoubleSide: 2,
    FrontSide: 0,
    BackSide: 1,
    Shape: class {
      moveTo = vi.fn();
      lineTo = vi.fn();
      closePath = vi.fn();
    },
    ExtrudeGeometry: class {
      translate = vi.fn();
      dispose = vi.fn();
      computeVertexNormals = vi.fn();
    },
    EdgesGeometry: class {
      dispose = vi.fn();
    },
    LineBasicMaterial: class {
      dispose = vi.fn();
    },
    LineSegments: class {
      geometry = {};
      material = {};
    },
    Group: class {
      add = vi.fn();
      children = [];
    },
    Mesh: class {
      geometry = {};
      material = {};
    },
    Quaternion: class {
      setFromEuler = vi.fn();
    },
    Euler: class {
      _brand = 'Euler' as const;
    },
    Matrix4: class {
      compose = vi.fn();
      identity = vi.fn();
    },
    InstancedMesh: class {
      setMatrixAt = vi.fn();
      setColorAt = vi.fn();
      instanceMatrix = { needsUpdate: false };
      instanceColor = { needsUpdate: false };
    },
    Object3D: class {
      position = new Vector3();
      quaternion = {};
      scale = new Vector3(1, 1, 1);
      updateMatrix = vi.fn();
      matrix = {};
    },
  };
});

vi.mock('@/shared/hooks', () => ({
  useResponsive: () => ({ isMobile: false, isTablet: false }),
}));

vi.mock('@/shared/hooks/use3DPreviewKeyboard', () => ({
  use3DPreviewKeyboard: vi.fn(),
}));

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

// useTranslation is mocked to echo keys, so the layer-mode buttons carry their
// raw i18n key as the title attribute.
const LAYER_MODE_BUTTON = '[title="grid.focusShowOnlyActiveLayer"]';

describe('IsometricPreview', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAllStores();
    const defaultLayout = createDefaultLayout();
    useLayoutStore.setState({ layout: defaultLayout });
    useViewStore.setState({ showIsometricPreview: true });
  });

  it('renders when showIsometricPreview is true', () => {
    const { getByTestId } = render(<IsometricPreview />);
    expect(getByTestId('r3f-canvas')).toBeTruthy();
  });

  it('returns null when showIsometricPreview is false', () => {
    useViewStore.setState({ showIsometricPreview: false });
    const { container } = render(<IsometricPreview />);
    expect(container.textContent).toBe('');
  });

  it('renders in inline mode', () => {
    const { getByTestId } = render(<IsometricPreview inline={true} />);
    expect(getByTestId('r3f-canvas')).toBeTruthy();
  });

  it('renders empty state when no bins', () => {
    const { container } = render(<IsometricPreview />);
    expect(container).toBeTruthy();
  });

  it('renders with isPreviewExpanded true', () => {
    useViewStore.setState({ isPreviewExpanded: true });
    const { getByTestId } = render(<IsometricPreview />);
    expect(getByTestId('r3f-canvas')).toBeTruthy();
  });

  it('renders camera preset buttons', () => {
    const { container } = render(<IsometricPreview />);
    // Check for button elements (isometric, front, side)
    const buttons = container.querySelectorAll('button');
    expect(buttons.length).toBeGreaterThan(0);
  });

  it('renders layer view mode selector when multiple layers', () => {
    useLayoutStore.setState({
      layout: {
        ...createDefaultLayout(),
        layers: [
          { id: layerId('layer-1'), name: 'Layer 1', height: heightUnits(3) },
          { id: layerId('layer-2'), name: 'Layer 2', height: heightUnits(3) },
        ],
      },
    });
    const { container } = render(<IsometricPreview />);
    expect(container.querySelector(LAYER_MODE_BUTTON)).not.toBeNull();
  });

  it('omits the layer view mode selector for a single layer', () => {
    const { container } = render(<IsometricPreview />);
    expect(container.querySelector(LAYER_MODE_BUTTON)).toBeNull();
  });

  describe('without WebGL', () => {
    beforeEach(() => {
      canvasState.error = null;
    });

    afterEach(() => {
      canvasState.error = null;
      vi.restoreAllMocks();
    });

    function disableWebGL(): void {
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    }

    it('shows the WebGL fallback in place of the canvas when detection fails', () => {
      disableWebGL();
      render(<IsometricPreview />);
      expect(screen.queryByTestId('r3f-canvas')).toBeNull();
      expect(screen.getByRole('alert').textContent).toContain('webgl.fallback.title');
    });

    it('shows the WebGL fallback when the canvas cannot create a context', () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      canvasState.error = new Error('THREE.WebGLRenderer: Error creating WebGL context.');
      render(<IsometricPreview />);
      expect(screen.getByRole('alert').textContent).toContain('webgl.fallback.title');
      expect(screen.queryByText('grid.noBinsYet')).toBeNull();
      expect(document.querySelector('[title="grid.isometricView"]')).toBeNull();
    });

    it('hides the camera buttons and the empty state', () => {
      disableWebGL();
      render(<IsometricPreview />);
      expect(screen.queryByText('grid.noBinsYet')).toBeNull();
      expect(document.querySelector('[title="grid.isometricView"]')).toBeNull();
      expect(document.querySelector('[title="grid.frontView"]')).toBeNull();
    });

    it('closes the expanded view with a button', () => {
      disableWebGL();
      useViewStore.setState({ isPreviewExpanded: true });
      render(<IsometricPreview />);
      expect(screen.getByRole('alert')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: /common\.close/ }));
      expect(useViewStore.getState().isPreviewExpanded).toBe(false);
    });
  });
});
