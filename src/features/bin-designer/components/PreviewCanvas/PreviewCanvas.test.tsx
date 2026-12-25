import type * as ThreeModule from 'three';
import type * as PreviewModule from '../preview';
import type { ReactNode } from 'react';
import { describe, it, expect, afterEach, beforeEach, onTestFinished, vi } from 'vitest';
import { act, cleanup, render, screen, fireEvent, within } from '@testing-library/react';
import { useSettingsStore } from '@/core/store/settings';
import { createDefaultCutout } from '@/features/bin-designer/components/panel/CutoutsSection/cutoutHelpers';
import { useDesignerStore } from '../../store';
import { useLabsStore } from '@/core/store/labs';
import type { MeasurePoint } from '@/shared/components/preview/measure/measure3d';
import { useToastStore } from '@/core/store/toast';
import { DEFAULT_BIN_PARAMS, DEFAULT_GENERATION_STATE, DEFAULT_UI_STATE } from '../../constants';
import { resetAllStores } from '@/test/testUtils';
import {
  DEFAULT_LID_SLIDE_CONFIG,
  type BinParams,
  type DesignerState,
  type GoodBuild,
} from '../../types';
import { DEFAULT_LID_HINGE_CONFIG } from '@/features/bin-designer/types/lid';
import { framingCenter } from '@/features/bin-designer/components/PreviewCanvas/previewCanvasCamera';
import { previewFramingBox } from '@/features/bin-designer/components/PreviewCanvas/previewFraming';
import { shouldGenerateLid } from '@/shared/utils/lidCompatibility';
import { LID_OFFSET_DEFAULT } from '../preview';

// Mock Three.js rendering (jsdom has no WebGL)
vi.mock('@react-three/fiber', () => ({
  Canvas: ({
    children,
    gl,
    onCreated,
    role,
    'aria-label': label,
  }: {
    children: ReactNode;
    role?: string;
    'aria-label'?: string;
    gl?: { preserveDrawingBuffer?: boolean };
    onCreated?: (state: { gl: { domElement: HTMLCanvasElement } }) => void;
  }) => {
    onCreated?.({ gl: { domElement: document.createElement('canvas') } });
    return (
      <div
        role={role}
        aria-label={label}
        data-testid="r3f-canvas"
        data-preserve-buffer={String(gl?.preserveDrawingBuffer)}
      >
        {children}
      </div>
    );
  },
  useThree: () => ({
    camera: {
      position: {
        clone: () => ({
          x: 0,
          y: 0,
          z: 0,
          sub: () => ({ x: 0, y: 0, z: 0 }),
          normalize: () => ({ x: 0, y: 0, z: 1 }),
        }),
        copy: vi.fn(),
        set: vi.fn(),
        lerpVectors: vi.fn(),
      },
      up: { set: vi.fn() },
      lookAt: vi.fn(),
    },
    invalidate: vi.fn(),
    size: { width: 800, height: 600 },
    // The measuring tool registers its listeners on the real canvas element and
    // raycasts through the shared raycaster, so the stub has to offer both.
    gl: { domElement: document.createElement('canvas') },
    raycaster: {
      setFromCamera: vi.fn(),
      ray: { origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: -1 } },
    },
    controls: null,
  }),
  useFrame: () => {
    /* noop */
  },
}));

// Its listeners need a real canvas, which the useThree stub above does not give.
vi.mock('@/shared/webgl/WebGLContextLossGuard', () => ({ WebGLContextLossGuard: () => null }));

// Without a stub, whether it snows depends on the day that the tests run.
const winter = vi.hoisted(() => ({ snow: null as { on: boolean; toggle: () => void } | null }));
vi.mock('@/shared/components/preview/Snow', () => ({
  useSnow: () => winter.snow,
  SnowCoverScope: ({ children }: { children: ReactNode }) => <>{children}</>,
  Snow: ({ settles }: { settles: boolean }) => (
    <div data-testid="snow" data-settles={String(settles)} />
  ),
}));

vi.mock('@/shared/components/preview/CameraRig', () => ({
  CameraRig: ({ target }: { target?: readonly number[] }) => (
    <div data-testid="camera-rig" data-target={JSON.stringify(target)} />
  ),
}));

vi.mock('@react-three/drei', () => ({
  OrbitControls: ({ target }: { target?: readonly number[] }) => (
    <div data-testid="orbit-controls" data-target={JSON.stringify(target)} />
  ),
  ContactShadows: () => <div data-testid="contact-shadows" />,
  Line: () => <div data-testid="line" />,
  Text: ({ children }: { children: ReactNode }) => <div data-testid="text">{children}</div>,
  PerspectiveCamera: () => <div data-testid="perspective-camera" />,
  OrthographicCamera: () => <div data-testid="orthographic-camera" />,
  Detailed: ({ children }: { children: ReactNode }) => <>{children}</>,
  GizmoHelper: () => <div data-testid="view-cube" />,
  GizmoViewcube: () => null,
}));

vi.mock('three', async (importOriginal) => {
  // Spread the real module first: the canvas now also pulls the Workshop
  // proxy-geometry graph, whose imports (Matrix4, Shape, ExtrudeGeometry, ...)
  // only need to exist at import time — the bin-path assertions below still
  // exercise the stubbed classes.
  const actual = await importOriginal<typeof ThreeModule>();
  function BufferGeometry() {
    /* mock */
  }
  BufferGeometry.prototype.setAttribute = function () {
    return this;
  };
  BufferGeometry.prototype.setIndex = function () {
    return this;
  };
  BufferGeometry.prototype.computeVertexNormals = function () {
    /* noop */
  };
  BufferGeometry.prototype.dispose = function () {
    /* noop */
  };

  function Float32BufferAttribute(array: Float32Array, _itemSize: number) {
    return { array };
  }

  function Color(hex?: string) {
    return {
      r: 0.8,
      g: 0.8,
      b: 0.8,
      getHSL: function (target: { h: number; s: number; l: number }) {
        target.h = 0;
        target.s = 0;
        target.l = 0.8;
        return target;
      },
      setHSL: function () {
        return this;
      },
      getHex: function () {
        return 0xfbbf24; // Returns a numeric hex value
      },
      _hex: hex,
    };
  }

  function ShaderMaterial() {
    return { uniforms: {}, dispose: vi.fn() };
  }

  function Vector2(x = 0, y = 0) {
    return {
      x,
      y,
      set: function (newX: number, newY: number) {
        this.x = newX;
        this.y = newY;
        return this;
      },
    };
  }

  function EdgesGeometry() {
    return { dispose: vi.fn() };
  }

  function BufferAttribute() {
    /* mock */
  }

  function PerspectiveCamera() {
    /* mock */
  }
  function OrthographicCamera() {
    /* mock */
  }

  return {
    ...actual,
    Vector2,
    BufferGeometry,
    BufferAttribute,
    Float32BufferAttribute,
    Color,
    ShaderMaterial,
    EdgesGeometry,
    PerspectiveCamera,
    OrthographicCamera,
    SphereGeometry: function SphereGeometry() {
      return { dispose: vi.fn() };
    },
    // Label plates build one of these (LabelPlateMeshes).
    MeshStandardMaterial: function MeshStandardMaterial() {
      return { dispose: vi.fn() };
    },
    MeshBasicMaterial: function MeshBasicMaterial() {
      return { dispose: vi.fn() };
    },
    FrontSide: 0,
    DoubleSide: 2,
  };
});

vi.mock('three-stdlib', () => ({
  OrbitControls: vi.fn(),
}));

// Mock three/examples line modules
vi.mock('three/examples/jsm/lines/LineSegments2.js', () => ({
  LineSegments2: vi.fn(),
}));

vi.mock('three/examples/jsm/lines/LineMaterial.js', () => ({
  LineMaterial: class MockLineMaterial {
    resolution = { set: vi.fn() };
    dispose = vi.fn();
  },
}));

vi.mock('three/examples/jsm/lines/LineSegmentsGeometry.js', () => ({
  LineSegmentsGeometry: class MockLineSegmentsGeometry {
    setPositions = vi.fn();
    dispose = vi.fn();
  },
}));

vi.mock('three/examples/jsm/utils/BufferGeometryUtils.js', () => ({
  toCreasedNormals: vi.fn((geo: unknown) => geo),
}));

// Mock the generation hook to avoid worker initialization
vi.mock('../../hooks/useGeneration', () => ({
  useGeneration: vi.fn(),
}));

// What the live canvas owns and a preview canvas must not take.
vi.mock('../../hooks/useSplitPreview', () => ({ useSplitPreview: vi.fn() }));
vi.mock('../../utils/thumbnail', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  setPreviewCanvas: vi.fn(),
  setPreviewContext: vi.fn(),
  clearPreviewCanvas: vi.fn(),
}));
vi.mock('@/shared/spacemouse/components/SpaceMouseController', () => ({
  SpaceMouseController: () => <div data-testid="spacemouse" />,
}));
const slideTrayOffsets = vi.hoisted((): number[] => []);
const slideTrayInPictures = vi.hoisted((): number[] => []);
vi.mock('../preview', async (importOriginal) => ({
  ...(await importOriginal<typeof PreviewModule>()),
  SlideTrayMesh: (props: { lidOffsetMm: number; pictureOffsetMm: number }) => {
    slideTrayOffsets.push(props.lidOffsetMm);
    slideTrayInPictures.push(props.pictureOffsetMm);
    return null;
  },
  LidGuideLine: () => null,
  AssembledBinDimensions: () => <div data-testid="bin-dimensions" />,
  SplitBinMeshes: () => <div data-testid="split-pieces" />,
  PartPicker: ({ onUnpickable }: { onUnpickable: (x: number, y: number) => void }) => (
    <button data-testid="unpickable" onClick={() => onUnpickable(100, 100)} />
  ),
}));

vi.mock('@/shared/components/preview/cutView/CutView', () => ({
  CutView: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock('../preview/MeasureTool', () => ({
  MeasureTool: ({ arrangement }: { arrangement: string }) => (
    <div data-testid="measure-tool" data-arrangement={arrangement} />
  ),
}));

import { PreviewCanvas } from './PreviewCanvas';
import { useSplitPreview } from '../../hooks/useSplitPreview';
import { setPreviewCanvas, clearPreviewCanvas } from '../../utils/thumbnail';
import {
  DisplayedDesignProvider,
  createDisplayedDesignerApi,
  type DisplayedOverride,
} from '../../store/displayedDesign';

describe('PreviewCanvas', () => {
  beforeEach(() => {
    useDesignerStore.setState({
      params: DEFAULT_BIN_PARAMS,
      wasmStatus: 'unloaded',
      generation: {
        ...DEFAULT_GENERATION_STATE,
        status: 'idle',
        mesh: null,
        progress: 0,
        epoch: 0,
      },
    });
  });

  it('shows skeleton when WASM is loading', () => {
    useDesignerStore.setState({ wasmStatus: 'loading' });
    render(<PreviewCanvas />);

    expect(screen.getByText('Initializing engine...')).toBeInTheDocument();
  });

  it('shows skeleton when WASM has error', () => {
    useDesignerStore.setState({ wasmStatus: 'error' });
    render(<PreviewCanvas />);

    expect(screen.getByText('Engine failed to load')).toBeInTheDocument();
  });

  it('shows skeleton when no mesh is available', () => {
    useDesignerStore.setState({
      wasmStatus: 'ready',
      generation: {
        ...DEFAULT_GENERATION_STATE,
        status: 'idle',
        mesh: null,
        progress: 0,
        epoch: 0,
      },
    });
    render(<PreviewCanvas />);

    expect(screen.getByText('Loading preview...')).toBeInTheDocument();
  });

  it('shows skeleton when generating with no prior mesh', () => {
    useDesignerStore.setState({
      wasmStatus: 'ready',
      generation: {
        ...DEFAULT_GENERATION_STATE,
        status: 'generating',
        mesh: null,
        progress: 0,
        epoch: 0,
      },
    });
    render(<PreviewCanvas />);

    expect(screen.getByText('Generating mesh...')).toBeInTheDocument();
  });

  it('shows skeleton when generation has error with no mesh', () => {
    useDesignerStore.setState({
      wasmStatus: 'ready',
      generation: {
        ...DEFAULT_GENERATION_STATE,
        status: 'error',
        mesh: null,
        progress: 0,
        epoch: 0,
      },
    });
    render(<PreviewCanvas />);

    expect(screen.getByText('Generation failed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Find the cause' })).toBeInTheDocument();
  });

  it.each(['toolRack', 'importedMesh'] as const)(
    'offers no cause search when a %s fails, since it does not build from the bin settings',
    (itemKind) => {
      onTestFinished(() => useDesignerStore.setState({ itemKind: 'bin' }));
      useDesignerStore.setState({
        itemKind,
        wasmStatus: 'ready',
        generation: { ...DEFAULT_GENERATION_STATE, status: 'error', mesh: null },
      });
      render(<PreviewCanvas />);

      expect(screen.getByText('Generation failed')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Find the cause' })).not.toBeInTheDocument();
    }
  );

  it('renders canvas when mesh is available', () => {
    useDesignerStore.setState({
      wasmStatus: 'ready',
      generation: {
        ...DEFAULT_GENERATION_STATE,
        status: 'complete',
        mesh: {
          vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
          normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
          indices: new Uint32Array([0, 1, 2]),
          edgeVertices: new Float32Array(0),
          error: null,
          timingMs: 50,
        },
        progress: 0,
        epoch: 0,
      },
    });
    render(<PreviewCanvas />);

    expect(screen.getByTestId('r3f-canvas')).toBeInTheDocument();
    expect(screen.queryByText('Loading preview...')).not.toBeInTheDocument();
  });

  it('shows updating overlay when regenerating with existing mesh', () => {
    useDesignerStore.setState({
      wasmStatus: 'ready',
      generation: {
        ...DEFAULT_GENERATION_STATE,
        status: 'generating',
        mesh: {
          vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
          normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
          indices: new Uint32Array([0, 1, 2]),
          edgeVertices: new Float32Array(0),
          error: null,
          timingMs: 50,
        },
        progress: 0,
        epoch: 0,
      },
    });
    render(<PreviewCanvas />);

    expect(screen.getByTestId('r3f-canvas')).toBeInTheDocument();
    // Should show the nostalgic loading indicator with one of the messages
    expect(screen.getByRole('status')).toBeInTheDocument();
    // Check that it contains one of the loading messages (ends with "...")
    expect(screen.getByText(/\.\.\./)).toBeInTheDocument();
  });

  it('does not show updating overlay when generation is complete', () => {
    useDesignerStore.setState({
      wasmStatus: 'ready',
      generation: {
        ...DEFAULT_GENERATION_STATE,
        status: 'complete',
        mesh: {
          vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
          normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
          indices: new Uint32Array([0, 1, 2]),
          edgeVertices: new Float32Array(0),
          error: null,
          timingMs: 50,
        },
        progress: 0,
        epoch: 0,
      },
    });
    render(<PreviewCanvas />);

    expect(screen.queryByText('Updating')).not.toBeInTheDocument();
  });

  it('has a view cube with a fit button, but not in a picture of the bin', () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe: () => void;
        constructor(onResize: (entries: readonly object[]) => void) {
          this.observe = () => onResize([{ contentRect: { height: 700 } }]);
        }
        disconnect(): void {}
      }
    );
    useDesignerStore.setState({
      wasmStatus: 'ready',
      generation: {
        ...DEFAULT_GENERATION_STATE,
        status: 'complete',
        mesh: {
          vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
          normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
          indices: new Uint32Array([0, 1, 2]),
          edgeVertices: new Float32Array(0),
          error: null,
          timingMs: 50,
        },
        progress: 0,
        epoch: 0,
      },
    });
    const { rerender } = render(<PreviewCanvas />);
    expect(screen.getByTestId('view-cube')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /fit to view/i })).toBeInTheDocument();
    rerender(<PreviewCanvas hideChrome />);
    expect(screen.queryByTestId('view-cube')).toBeNull();
    expect(screen.queryByRole('button', { name: /fit to view/i })).toBeNull();
  });

  it('says why a click selected nothing, and leads to the features', () => {
    useLabsStore.getState().enableFeature('model_editing');
    onTestFinished(() => void useLabsStore.getState().disableFeature('model_editing'));
    const base = { ...DEFAULT_BIN_PARAMS.base, stackingLip: false };
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, base, slant: { angleDeg: 15, side: 'back' } },
      wasmStatus: 'ready',
      generation: {
        ...DEFAULT_GENERATION_STATE,
        status: 'complete',
        mesh: {
          vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
          normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
          indices: new Uint32Array([0, 1, 2]),
          edgeVertices: new Float32Array(0),
          error: null,
          timingMs: 50,
        },
      },
    });
    render(<PreviewCanvas />);
    fireEvent.click(screen.getByTestId('unpickable'));
    const hint = screen.getByText("Parts of a slanted bin can't be selected.").parentElement;
    if (!hint) throw new Error('no hint');
    fireEvent.click(within(hint).getByRole('button', { name: 'Bin features' }));
    expect(hint).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Bin features' })).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('unpickable'));
    act(() => useDesignerStore.setState({ params: DEFAULT_BIN_PARAMS }));
    expect(screen.queryByText("Parts of a slanted bin can't be selected.")).toBeNull();
  });

  it('renders preview control buttons when mesh is available', () => {
    useDesignerStore.setState({
      wasmStatus: 'ready',
      generation: {
        ...DEFAULT_GENERATION_STATE,
        status: 'complete',
        mesh: {
          vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
          normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
          indices: new Uint32Array([0, 1, 2]),
          edgeVertices: new Float32Array(0),
          error: null,
          timingMs: 50,
        },
        progress: 0,
        epoch: 0,
      },
    });
    render(<PreviewCanvas />);

    // Desktop and mobile controls both render in DOM (visibility is CSS-based)
    expect(
      screen.getAllByLabelText('Front camera view, keyboard shortcut 1').length
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByLabelText('Reset camera view, keyboard shortcut R').length
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByLabelText('Toggle wireframe mode, keyboard shortcut W').length
    ).toBeGreaterThan(0);
    expect(screen.getAllByLabelText('Change preview color').length).toBeGreaterThan(0);
  });

  describe('error recovery', () => {
    it('shows revert button when generation error and history exists', () => {
      useDesignerStore.setState({
        wasmStatus: 'ready',
        generation: {
          ...DEFAULT_GENERATION_STATE,
          status: 'error',
          mesh: {
            vertices: null,
            normals: null,
            indices: null,
            edgeVertices: null,
            error: 'Test error',
            timingMs: 0,
          },
          progress: 0,
          epoch: 1,
        },
        history: {
          past: [{ params: DEFAULT_BIN_PARAMS, mesh: null }],
          future: [],
        },
      });
      render(<PreviewCanvas />);

      expect(screen.getByText('Generation failed')).toBeInTheDocument();
      expect(screen.getByLabelText('Revert')).toBeInTheDocument();
    });

    it.each([
      ['generating', 'ready', 1],
      ['idle', 'loading', 1],
      ['complete', 'loading', 1],
      ['complete', 'ready', 0],
    ] as const)('with a draft, %s and the engine %s: %i loading notes', (status, wasm, notes) => {
      useDesignerStore.setState((s) => ({
        wasmStatus: wasm,
        generation: {
          ...s.generation,
          status,
          isDraft: true,
          mesh: {
            vertices: new Float32Array(9),
            normals: new Float32Array(9),
            indices: new Uint32Array(3),
            edgeVertices: new Float32Array(0),
            error: null,
            timingMs: 0,
          },
        },
      }));
      render(<PreviewCanvas />);
      expect(screen.queryAllByRole('status')).toHaveLength(notes);
    });

    describe('with an earlier bin that did build', () => {
      const good: GoodBuild = {
        params: { ...DEFAULT_BIN_PARAMS, width: 3 },
        mesh: {
          vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
          normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
          indices: new Uint32Array([0, 1, 2]),
          edgeVertices: new Float32Array(0),
          error: null,
          timingMs: 0,
        },
        isDraft: false,
        session: 4,
      };
      const failAfter = (lastGood: GoodBuild | null, more: Partial<DesignerState> = {}): void => {
        useDesignerStore.setState({
          wasmStatus: 'ready',
          designSession: 4,
          params: { ...DEFAULT_BIN_PARAMS, width: 5 },
          generation: { ...DEFAULT_GENERATION_STATE, status: 'error', mesh: null, lastGood },
          ...more,
        });
        render(<PreviewCanvas />);
      };

      it('keeps that one on screen with the message', () => {
        failAfter(good);
        expect(screen.getByText('Generation failed')).toBeInTheDocument();
        expect(screen.getByRole('img', { name: /3×2/ })).toBeInTheDocument();
        expect(screen.getAllByTestId('spacemouse')).toHaveLength(1);
      });

      it.each<[string, GoodBuild | null, Partial<DesignerState>]>([
        ['nothing was built yet', null, {}],
        ['it is of the design before this one', { ...good, session: 3 }, {}],
        ['the engine does not run', good, { wasmStatus: 'error' }],
      ])('shows the message alone where %s', (_, lastGood, more) => {
        failAfter(lastGood, more);
        expect(screen.getByRole('status')).toBeInTheDocument();
        expect(screen.queryByRole('img')).not.toBeInTheDocument();
      });
    });

    it('does not show revert button when no history exists', () => {
      useDesignerStore.setState({
        wasmStatus: 'ready',
        generation: {
          ...DEFAULT_GENERATION_STATE,
          status: 'error',
          mesh: {
            vertices: null,
            normals: null,
            indices: null,
            edgeVertices: null,
            error: 'Test error',
            timingMs: 0,
          },
          progress: 0,
          epoch: 1,
        },
        history: {
          past: [],
          future: [],
        },
      });
      render(<PreviewCanvas />);

      expect(screen.getByText('Generation failed')).toBeInTheDocument();
      expect(screen.queryByLabelText('Revert')).not.toBeInTheDocument();
    });

    it('calls undo and shows toast when revert button clicked', () => {
      const undoSpy = vi.spyOn(useDesignerStore.getState(), 'undo');
      const addToastSpy = vi.spyOn(useToastStore.getState(), 'addToast');

      useDesignerStore.setState({
        wasmStatus: 'ready',
        generation: {
          ...DEFAULT_GENERATION_STATE,
          status: 'error',
          mesh: {
            vertices: null,
            normals: null,
            indices: null,
            edgeVertices: null,
            error: 'Test error',
            timingMs: 0,
          },
          progress: 0,
          epoch: 1,
        },
        history: {
          past: [{ params: DEFAULT_BIN_PARAMS, mesh: null }],
          future: [],
        },
      });
      render(<PreviewCanvas />);

      const revertButton = screen.getByLabelText('Revert');
      fireEvent.click(revertButton);

      expect(undoSpy).toHaveBeenCalled();
      expect(addToastSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'Reverted to last working configuration',
          type: 'info',
        })
      );

      undoSpy.mockRestore();
      addToastSpy.mockRestore();
    });

    it('does not show revert button for WASM errors (only retry)', () => {
      useDesignerStore.setState({
        wasmStatus: 'error',
        generation: {
          ...DEFAULT_GENERATION_STATE,
          status: 'idle',
          mesh: null,
          progress: 0,
          epoch: 0,
        },
        history: {
          past: [{ params: DEFAULT_BIN_PARAMS, mesh: null }],
          future: [],
        },
      });
      render(<PreviewCanvas />);

      expect(screen.getByText('Engine failed to load')).toBeInTheDocument();
      expect(screen.getByLabelText('Retry loading')).toBeInTheDocument();
      expect(screen.queryByLabelText('Revert')).not.toBeInTheDocument();
    });
  });

  describe('lid slider', () => {
    function flushSlideLid(stackingLip: boolean): BinParams {
      return {
        ...DEFAULT_BIN_PARAMS,
        base: { ...DEFAULT_BIN_PARAMS.base, stackingLip },
        lid: {
          ...DEFAULT_BIN_PARAMS.lid,
          enabled: true,
          attachment: 'slide',
          slide: { ...DEFAULT_LID_SLIDE_CONFIG, placement: 'flush' },
        },
      };
    }

    function renderWithMesh(params: BinParams): void {
      useDesignerStore.setState({
        params,
        wasmStatus: 'ready',
        generation: {
          ...DEFAULT_GENERATION_STATE,
          status: 'complete',
          mesh: {
            vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
            normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
            indices: new Uint32Array([0, 1, 2]),
            edgeVertices: new Float32Array(0),
            error: null,
            timingMs: 50,
          },
          progress: 0,
          epoch: 0,
        },
      });
      render(<PreviewCanvas />);
    }

    it('aims the camera rig and the orbit controls at the hinged lid framing centre', () => {
      const params: BinParams = {
        ...DEFAULT_BIN_PARAMS,
        width: 2,
        depth: 2,
        height: 3,
        lid: {
          ...DEFAULT_BIN_PARAMS.lid,
          enabled: true,
          attachment: 'hinge',
          hinge: { ...DEFAULT_LID_HINGE_CONFIG, side: 'back' },
        },
      };
      renderWithMesh(params);
      const c = framingCenter(previewFramingBox(params));
      const expected = [c.x, c.y, c.z];
      const rigTarget: unknown = JSON.parse(
        screen.getByTestId('camera-rig').getAttribute('data-target') ?? 'null'
      );
      const controlsTarget: unknown = JSON.parse(
        screen.getByTestId('orbit-controls').getAttribute('data-target') ?? 'null'
      );
      expect(c.z).toBeGreaterThan((params.height * params.heightUnitMm) / 2);
      expect(rigTarget).toEqual(expected);
      expect(controlsTarget).toEqual(expected);
    });

    it('offers the slider for a flush sliding lid, which is built with no stacking lip', () => {
      const params = flushSlideLid(false);
      expect(shouldGenerateLid(params)).toBe(true);
      renderWithMesh(params);
      expect(screen.getByLabelText('Lid open/close')).toBeInTheDocument();
    });

    it('gives its place on a phone to the Cut view panel until that is done', () => {
      const width = vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390);
      renderWithMesh(flushSlideLid(false));
      fireEvent.click(screen.getAllByRole('button', { name: 'Cut view' })[0]);
      expect(screen.getByLabelText('Lid open/close').closest('.hidden')).not.toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
      expect(screen.getByLabelText('Lid open/close').closest('.hidden')).toBeNull();
      width.mockRestore();
    });

    describe('with editing on the model', () => {
      const viewBar = () => screen.queryByRole('toolbar', { name: 'View controls' });
      const toolBar = () => screen.queryByRole('toolbar', { name: '3D tools' });
      beforeEach(() => {
        useLabsStore.getState().enableFeature('model_editing');
      });
      afterEach(() => {
        useLabsStore.getState().disableFeature('model_editing');
      });

      it('has the two bars in place of all the older controls', () => {
        renderWithMesh(flushSlideLid(false));
        expect(viewBar()).toBeInTheDocument();
        expect(toolBar()).toBeInTheDocument();
        expect(screen.queryByLabelText('Lid open/close')).toBeNull();
        expect(screen.queryByLabelText('Change preview color')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Take apart' }));
        expect(screen.getByRole('slider', { name: 'Lid open/close' })).toBeInTheDocument();
      });

      it('says that parts can be clicked until one is, also a cutout with its editor open', () => {
        const { ui } = useDesignerStore.getState();
        onTestFinished(() => {
          useDesignerStore.setState({ ui });
          useSettingsStore.getState().updateSetting('dismissedHints', []);
        });
        const hint = () => screen.queryByText('Click a part to edit it.');
        const cutouts = [createDefaultCutout('a', 'rectangle', 5, 5, 20, 10)];
        const base = { ...DEFAULT_BIN_PARAMS.base, solid: true };
        renderWithMesh({ ...DEFAULT_BIN_PARAMS, style: 'solid', base, cutouts });
        expect(hint()).toBeInTheDocument();
        const select = (selectedPartKey: string | null): void =>
          act(() =>
            useDesignerStore.setState(({ ui }) => ({
              ui: { ...ui, cutoutEditorOpen: true, selectedPartKey },
            }))
          );
        select('cutout:a');
        select(null);
        expect(hint()).toBeNull();
      });

      it('gives the bottom of a phone to the Cut view panel until that is done', () => {
        const width = vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390);
        renderWithMesh(flushSlideLid(false));
        fireEvent.click(screen.getByRole('button', { name: 'Cut view' }));
        expect(toolBar()).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Done' }));
        expect(toolBar()).toBeInTheDocument();
        width.mockRestore();
      });

      it('ends the tool in use on a phone when the Cut view panel opens, and closes it for one', () => {
        const width = vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(390);
        renderWithMesh(DEFAULT_BIN_PARAMS);
        const panel = () => screen.queryByRole('region', { name: 'Cut view' });
        const measuring = () => useDesignerStore.getState().ui.measure.active;
        const cut = () => fireEvent.click(screen.getByRole('button', { name: 'Cut view' }));
        fireEvent.click(screen.getByRole('button', { name: 'Measure' }));
        cut();
        expect(panel()).toBeInTheDocument();
        expect(measuring()).toBe(false);
        act(() => useDesignerStore.getState().setMeasureActive(true));
        expect(panel()).toBeNull();
        expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
        expect(screen.queryByRole('status', { name: 'Touch gesture hints' })).toBeNull();
        cut();
        expect(panel()).toBeInTheDocument();
        expect(measuring()).toBe(false);
        width.mockRestore();
      });

      it('never shows the touch hint with Reset view, which it would cover on a small phone', () => {
        const width = vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(320);
        const touch = vi
          .spyOn(window, 'matchMedia')
          .mockImplementation(
            (query) => Object.assign(new EventTarget(), { matches: /coarse/.test(query) }) as never
          );
        renderWithMesh(DEFAULT_BIN_PARAMS);
        const hint = () => screen.queryByRole('status', { name: 'Touch gesture hints' });
        const next = () => screen.queryByText('Tap a part to edit it.');
        const reset = () => screen.queryByRole('button', { name: 'Reset view' });
        expect(hint()).toBeInTheDocument();
        expect(next()).toBeNull();
        expect(reset()).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Views' }));
        fireEvent.click(screen.getByRole('button', { name: 'Top' }));
        expect(reset()).toBeInTheDocument();
        expect(hint()).toBeNull();
        expect(next()).toBeInTheDocument();
        touch.mockRestore();
        width.mockRestore();
      });

      it.each([
        ['a short screen', 'innerHeight'],
        ['a phone', 'innerWidth'],
      ] as const)('says that a bin is being built beside the Cut view panel on %s', (_, side) => {
        const size = vi.spyOn(window, side, 'get').mockReturnValue(390);
        renderWithMesh(DEFAULT_BIN_PARAMS);
        useSettingsStore.getState().updateSetting('dismissedHints', ['model-parts']);
        const building = () => screen.queryByRole('status');
        act(() => useDesignerStore.getState().setGenerationStatus('generating'));
        expect(building()).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Cut view' }));
        expect(toolBar()).toBeNull();
        expect(building()).toBeInTheDocument();
        size.mockRestore();
      });

      it('leaves both out of a picture of the bin', () => {
        renderWithMesh(DEFAULT_BIN_PARAMS);
        cleanup();
        render(<PreviewCanvas hideChrome />);
        expect(viewBar()).toBeNull();
        expect(toolBar()).toBeNull();
        expect(screen.queryAllByLabelText('Change preview color')).toHaveLength(0);
      });
    });

    it('hides the slider when the lid is blocked and never built', () => {
      const params = flushSlideLid(true);
      expect(shouldGenerateLid(params)).toBe(false);
      renderWithMesh(params);
      expect(screen.queryByLabelText('Lid open/close')).not.toBeInTheDocument();
    });

    const withTray: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      slide: { ...DEFAULT_BIN_PARAMS.slide, enabled: true },
    };

    it('seats the sliding tray on its rails when there is no lid to lift it', () => {
      slideTrayOffsets.length = 0;
      expect(shouldGenerateLid(withTray)).toBe(false);
      renderWithMesh(withTray);
      expect(slideTrayOffsets.at(-1)).toBe(0);
    });

    it('lifts the sliding tray with the lid', () => {
      const params: BinParams = { ...withTray, lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true } };
      slideTrayOffsets.length = 0;
      expect(shouldGenerateLid(params)).toBe(true);
      renderWithMesh(params);
      expect(slideTrayOffsets.at(-1)).toBe(LID_OFFSET_DEFAULT);
    });

    it('is as if there were no lid once the lid is hidden', () => {
      useLabsStore.getState().enableFeature('model_editing');
      renderWithMesh({ ...withTray, lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true } });
      expect(slideTrayOffsets.at(-1)).toBe(LID_OFFSET_DEFAULT);
      const arrangement = () => screen.getByTestId('measure-tool').dataset.arrangement;
      const before = arrangement();
      act(() => useDesignerStore.getState().setHiddenParts(['lid']));
      expect(slideTrayOffsets.at(-1)).toBe(0);
      expect(slideTrayInPictures.at(-1)).toBe(LID_OFFSET_DEFAULT);
      expect(arrangement(), 'ends a measurement on the lid').not.toBe(before);
      // Without the view bar, nothing could bring it back.
      act(() => useLabsStore.getState().disableFeature('model_editing'));
      expect(useDesignerStore.getState().ui.hiddenParts).toEqual([]);
      expect(slideTrayOffsets.at(-1)).toBe(LID_OFFSET_DEFAULT);
    });
  });
});

describe('PreviewCanvas with a bin in pieces', () => {
  const MESH = {
    vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: new Uint32Array([0, 1, 2]),
    edgeVertices: new Float32Array(0),
    error: null,
    timingMs: 50,
  };
  const PIECE = {
    label: 'A',
    col: 0,
    row: 0,
    widthUnits: 4,
    depthUnits: 2,
    offsetX: 0,
    offsetY: 0,
    builtFrom: DEFAULT_BIN_PARAMS,
    mesh: {
      vertices: MESH.vertices,
      normals: MESH.normals,
      indices: MESH.indices,
      edgeVertices: MESH.edgeVertices,
    },
  };

  beforeEach(() => {
    resetAllStores();
  });

  afterEach(() => {
    useDesignerStore.setState({ params: DEFAULT_BIN_PARAMS, ui: DEFAULT_UI_STATE });
  });

  function showPieces(splitViewMode: 'assembled' | 'exploded'): void {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, width: 12, depth: 2 },
      wasmStatus: 'ready',
      generation: { ...DEFAULT_GENERATION_STATE, status: 'complete', mesh: MESH },
      ui: { ...DEFAULT_UI_STATE, splitPieceMeshes: [PIECE], splitViewMode },
    });
  }

  it('keeps the size lines while the pieces sit together', () => {
    showPieces('assembled');
    render(<PreviewCanvas />);

    expect(screen.getByTestId('split-pieces')).toBeInTheDocument();
    expect(screen.getByTestId('bin-dimensions')).toBeInTheDocument();
  });

  it('drops the whole-bin lines while the pieces sit apart', () => {
    showPieces('exploded');
    render(<PreviewCanvas />);

    expect(screen.getByTestId('split-pieces')).toBeInTheDocument();
    expect(screen.queryByTestId('bin-dimensions')).not.toBeInTheDocument();
  });
});

describe('PreviewCanvas preview role', () => {
  const MESH = {
    vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: new Uint32Array([0, 1, 2]),
    edgeVertices: new Float32Array(0),
    error: null,
    timingMs: 50,
  };
  const proposal: DisplayedOverride = {
    params: { ...DEFAULT_BIN_PARAMS, width: 3 },
    generation: { status: 'complete', mesh: MESH, isDraft: false },
    splitPieceMeshes: [],
  };
  const api = createDisplayedDesignerApi({
    getOverride: () => proposal,
    subscribe: () => () => {},
  });

  function renderPreview() {
    return render(
      <DisplayedDesignProvider value={api}>
        <PreviewCanvas canvasRole="preview" />
      </DisplayedDesignProvider>
    );
  }

  beforeEach(() => {
    vi.clearAllMocks();
    useDesignerStore.setState({
      params: DEFAULT_BIN_PARAMS,
      wasmStatus: 'ready',
      history: { past: [{ params: DEFAULT_BIN_PARAMS, mesh: null }], future: [] },
      generation: { ...DEFAULT_GENERATION_STATE, status: 'complete', mesh: MESH },
    });
  });

  it('draws the displayed design, not the live one', () => {
    useDesignerStore.setState({
      generation: { ...DEFAULT_GENERATION_STATE, status: 'idle', mesh: null },
    });
    renderPreview();
    expect(screen.getByTestId('r3f-canvas')).toBeInTheDocument();
  });

  it('owns none of what the live canvas owns', () => {
    const { unmount } = renderPreview();

    expect(setPreviewCanvas, 'no capture registration').not.toHaveBeenCalled();
    expect(useSplitPreview, 'no split driver').not.toHaveBeenCalled();
    expect(screen.queryByTestId('spacemouse')).not.toBeInTheDocument();
    expect(screen.queryByTestId('measure-tool')).not.toBeInTheDocument();
    expect(screen.queryAllByLabelText('Toggle the measuring tool')).toHaveLength(0);
    expect(screen.getByTestId('r3f-canvas')).toHaveAttribute('data-preserve-buffer', 'false');

    unmount();
    expect(
      clearPreviewCanvas,
      'its unmount leaves the live registration alone'
    ).not.toHaveBeenCalled();
  });

  it('has the view bar and no tools with editing on the model', () => {
    useLabsStore.getState().enableFeature('model_editing');
    renderPreview();
    expect(screen.getByRole('toolbar', { name: 'View controls' })).toBeInTheDocument();
    expect(screen.queryByRole('toolbar', { name: '3D tools' })).toBeNull();
    useLabsStore.getState().disableFeature('model_editing');
  });

  it('leaves the live canvas its own', () => {
    const { unmount } = render(<PreviewCanvas />);

    expect(setPreviewCanvas).toHaveBeenCalled();
    expect(useSplitPreview).toHaveBeenCalled();
    expect(screen.getByTestId('spacemouse')).toBeInTheDocument();
    expect(screen.getByTestId('measure-tool')).toBeInTheDocument();
    expect(screen.getByTestId('r3f-canvas')).toHaveAttribute('data-preserve-buffer', 'true');

    unmount();
    expect(clearPreviewCanvas).toHaveBeenCalled();
  });

  it('takes no colour-tool picks', () => {
    const coloured = { ...DEFAULT_BIN_PARAMS.featureColors, enabled: true };
    useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, featureColors: coloured } });
    const live = render(<PreviewCanvas />);
    expect(screen.getByLabelText('Pick a color zone from the preview')).toBeInTheDocument();
    live.unmount();

    const colouredProposal: DisplayedOverride = {
      ...proposal,
      params: { ...proposal.params, featureColors: coloured },
    };
    const colouredApi = createDisplayedDesignerApi({
      getOverride: () => colouredProposal,
      subscribe: () => () => {},
    });
    render(
      <DisplayedDesignProvider value={colouredApi}>
        <PreviewCanvas canvasRole="preview" />
      </DisplayedDesignProvider>
    );
    expect(screen.queryByLabelText('Pick a color zone from the preview')).not.toBeInTheDocument();
  });

  it('runs one undo per Ctrl+Z with both canvases up', () => {
    const undo = vi.fn();
    useDesignerStore.setState({ undo });
    render(
      <>
        <PreviewCanvas />
        <DisplayedDesignProvider value={api}>
          <PreviewCanvas canvasRole="preview" />
        </DisplayedDesignProvider>
      </>
    );

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it('sends view keys to the preview while it is up', () => {
    const { container } = render(
      <>
        <div data-testid="live">
          <PreviewCanvas />
        </div>
        <div data-testid="preview">
          <DisplayedDesignProvider value={api}>
            <PreviewCanvas canvasRole="preview" />
          </DisplayedDesignProvider>
        </div>
      </>
    );
    const xrayPressed = (id: string) =>
      container
        .querySelector(`[data-testid="${id}"]`)
        ?.querySelector('[aria-label="Toggle X-ray mode, keyboard shortcut X"]')
        ?.getAttribute('aria-pressed');

    fireEvent.keyDown(window, { key: 'x' });
    expect(xrayPressed('preview')).toBe('true');
    expect(xrayPressed('live')).toBe('false');
  });
});

describe('PreviewCanvas snow', () => {
  const mesh = {
    vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: new Uint32Array([0, 1, 2]),
    edgeVertices: new Float32Array(0),
    error: null,
    timingMs: 50,
  };
  beforeEach(() => {
    resetAllStores();
    useDesignerStore.setState({
      params: DEFAULT_BIN_PARAMS,
      generation: { ...DEFAULT_GENERATION_STATE, status: 'complete', mesh },
      wasmStatus: 'ready',
      ui: DEFAULT_UI_STATE,
    });
    winter.snow = { on: true, toggle: vi.fn() };
  });
  afterEach(() => {
    winter.snow = null;
  });
  const button = () => screen.queryAllByRole('button', { name: 'Snow' })[0];
  const settles = () => screen.getByTestId('snow').dataset.settles;

  it.each([false, true])('has its button and settles, with model editing %s', (editing) => {
    if (editing) useLabsStore.getState().enableFeature('model_editing');
    onTestFinished(() => void useLabsStore.getState().disableFeature('model_editing'));
    render(<PreviewCanvas />);
    expect(settles()).toBe('true');
    fireEvent.click(button());
    expect(winter.snow?.toggle).toHaveBeenCalledOnce();
  });

  it('leaves the model bare while it is measured', () => {
    render(<PreviewCanvas />);
    act(() => useDesignerStore.getState().setMeasureActive(true));
    expect(settles()).toBe('false');
  });

  it('leaves the model bare for a measurement made without the tool', () => {
    render(<PreviewCanvas />);
    const measure = useDesignerStore.getState().ui.measure;
    const point = { x: 0, y: 0, z: 0 } as MeasurePoint;
    const place = (points: readonly MeasurePoint[]) =>
      act(() =>
        useDesignerStore.setState(({ ui }) => ({ ui: { ...ui, measure: { ...measure, points } } }))
      );
    place([point]);
    expect(settles()).toBe('false');
    place([]);
    expect(settles()).toBe('true');
  });

  it('keeps the button when it is off', () => {
    winter.snow = { on: false, toggle: vi.fn() };
    render(<PreviewCanvas />);
    expect(screen.queryByTestId('snow')).toBeNull();
    expect(button()).toHaveAttribute('aria-pressed', 'false');
  });

  it('has neither out of season', () => {
    winter.snow = null;
    render(<PreviewCanvas />);
    expect(screen.queryByTestId('snow')).toBeNull();
    expect(button()).toBeUndefined();
  });

  it('has neither in a thumbnail', () => {
    render(<PreviewCanvas hideChrome />);
    expect(screen.queryByTestId('snow')).toBeNull();
    expect(button()).toBeUndefined();
  });
});
