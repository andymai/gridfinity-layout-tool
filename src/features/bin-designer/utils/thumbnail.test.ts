// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  Group,
  Scene,
  PerspectiveCamera,
  OrthographicCamera,
  Mesh,
  BoxGeometry,
  MeshStandardMaterial,
  LineSegments,
  EdgesGeometry,
  LineBasicMaterial,
  InstancedBufferGeometry,
  BufferAttribute,
  Color,
} from 'three';
import { LineMaterial, LineSegments2, LineSegmentsGeometry } from 'three-stdlib';
import type { WebGLRenderer } from 'three';
import {
  captureThumbnail,
  captureCommunityThumbnails,
  drawCurrentView,
  drawViewAtPreset,
  exportCommunityGlb,
  setPreviewCanvas,
  setPreviewContext,
  setPreviewViewCamera,
  clearPreviewCanvas,
  __setEdgeVisibility,
} from './thumbnail';
import type { BinFramingDimensions } from './thumbnail';
import { useSettingsStore } from '@/core/store';
import {
  edgesInPictures,
  IN_PICTURES,
  inPicturesAt,
  VIEW_AID,
} from '@/shared/components/preview/cutView/viewAids';
import { isPreviewCaptureThemeOnly } from '@/shared/components/preview/usePreviewColors';

describe('thumbnail', () => {
  let mockCanvas: HTMLCanvasElement;
  let mockCtx: CanvasRenderingContext2D;

  beforeEach(() => {
    // Create a mock canvas that simulates the Three.js preview
    mockCanvas = document.createElement('canvas');
    mockCanvas.width = 800;
    mockCanvas.height = 600;

    // Mock getContext for the offscreen canvas used internally
    mockCtx = {
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D;

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
      contextId: string
    ) {
      if (contextId === '2d' && this !== mockCanvas) {
        return mockCtx;
      }
      return null;
    } as typeof HTMLCanvasElement.prototype.getContext);

    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/webp;base64,mockThumb'
    );
  });

  afterEach(() => {
    clearPreviewCanvas();
    vi.restoreAllMocks();
  });

  it('returns null when no canvas is registered', () => {
    expect(captureThumbnail()).toBeNull();
  });

  it('returns null after clearPreviewCanvas', () => {
    setPreviewCanvas(mockCanvas);
    clearPreviewCanvas();
    expect(captureThumbnail()).toBeNull();
  });

  it('captures a WebP data URL when canvas is registered', () => {
    setPreviewCanvas(mockCanvas);

    const result = captureThumbnail();

    expect(result).toBe('data:image/webp;base64,mockThumb');
  });

  it('draws the canvas center-cropped to 384x384', () => {
    setPreviewCanvas(mockCanvas);
    captureThumbnail();

    // Source is 800x600, so crop to 600x600 centered (srcX = 100, srcY = 0)
    expect(mockCtx.drawImage).toHaveBeenCalledWith(
      mockCanvas,
      100,
      0,
      600,
      600, // source: center-cropped square
      0,
      0,
      384,
      384 // destination: thumbnail size
    );
  });

  it('handles square canvas without offset', () => {
    mockCanvas.width = 500;
    mockCanvas.height = 500;
    setPreviewCanvas(mockCanvas);
    captureThumbnail();

    expect(mockCtx.drawImage).toHaveBeenCalledWith(mockCanvas, 0, 0, 500, 500, 0, 0, 384, 384);
  });

  it('handles tall canvas (portrait) with vertical center crop', () => {
    mockCanvas.width = 400;
    mockCanvas.height = 800;
    setPreviewCanvas(mockCanvas);
    captureThumbnail();

    // Min dimension is 400, so srcY = (800-400)/2 = 200
    expect(mockCtx.drawImage).toHaveBeenCalledWith(mockCanvas, 0, 200, 400, 400, 0, 0, 384, 384);
  });

  it('calls toDataURL with WebP format at 0.9 quality', () => {
    setPreviewCanvas(mockCanvas);
    captureThumbnail();

    // toDataURL is called on the offscreen canvas (not the source)
    expect(HTMLCanvasElement.prototype.toDataURL).toHaveBeenCalledWith('image/webp', 0.9);
  });

  it('returns null if offscreen getContext fails', () => {
    vi.restoreAllMocks();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

    setPreviewCanvas(mockCanvas);
    expect(captureThumbnail()).toBeNull();
  });
});

const DIMS: BinFramingDimensions = {
  width: 2,
  depth: 1,
  height: 3,
  gridUnitMm: 42,
  heightUnitMm: 7,
};

describe('captureCommunityThumbnails', () => {
  let mockCanvas: HTMLCanvasElement;
  let mockCtx: CanvasRenderingContext2D;

  beforeEach(() => {
    mockCanvas = document.createElement('canvas');
    mockCanvas.width = 800;
    mockCanvas.height = 600;

    mockCtx = {
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D;

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
      contextId: string
    ) {
      if (contextId === '2d' && this !== mockCanvas) {
        return mockCtx;
      }
      return null;
    } as typeof HTMLCanvasElement.prototype.getContext);

    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/webp;base64,mockThumb'
    );
  });

  afterEach(() => {
    clearPreviewCanvas();
    vi.restoreAllMocks();
  });

  it('returns null when no preview context is registered, even with a canvas', async () => {
    setPreviewCanvas(mockCanvas);
    await expect(captureCommunityThumbnails(DIMS)).resolves.toBeNull();
  });

  it('captures three WebP shots from distinct camera positions', async () => {
    setPreviewCanvas(mockCanvas);
    const scene = new Scene();
    const camera = new PerspectiveCamera(45);
    const renderPositions: { x: number; y: number; z: number }[] = [];
    const renderer = {
      render: vi.fn(() => {
        renderPositions.push({
          x: camera.position.x,
          y: camera.position.y,
          z: camera.position.z,
        });
      }),
    } as unknown as WebGLRenderer;
    setPreviewContext(renderer, scene, camera);

    const result = await captureCommunityThumbnails(DIMS);

    expect(result).toHaveLength(3);
    for (const url of result ?? []) {
      expect(url.startsWith('data:image/webp')).toBe(true);
    }

    // Each capture renders twice (preset frame + restore), so the preset
    // positions are the even-indexed render calls.
    expect(renderPositions).toHaveLength(6);
    const presets = [renderPositions[0], renderPositions[2], renderPositions[4]];
    for (let i = 0; i < presets.length; i++) {
      for (let j = i + 1; j < presets.length; j++) {
        const same =
          Math.abs(presets[i].x - presets[j].x) < 1e-6 &&
          Math.abs(presets[i].y - presets[j].y) < 1e-6 &&
          Math.abs(presets[i].z - presets[j].z) < 1e-6;
        expect(same).toBe(false);
      }
    }
  });

  it('uses the default WebP encoder settings for every shot', async () => {
    setPreviewCanvas(mockCanvas);
    const renderer = { render: vi.fn() } as unknown as WebGLRenderer;
    setPreviewContext(renderer, new Scene(), new PerspectiveCamera(45));

    await captureCommunityThumbnails(DIMS);

    expect(HTMLCanvasElement.prototype.toDataURL).toHaveBeenCalledTimes(3);
    expect(HTMLCanvasElement.prototype.toDataURL).toHaveBeenCalledWith('image/webp', 0.9);
  });

  it('returns null when the context is registered but no canvas yields pixels', async () => {
    const renderer = { render: vi.fn() } as unknown as WebGLRenderer;
    setPreviewContext(renderer, new Scene(), new PerspectiveCamera(45));

    await expect(captureCommunityThumbnails(DIMS)).resolves.toBeNull();
  });
});

describe('captures on a custom preview background', () => {
  let mockCanvas: HTMLCanvasElement;
  let drawnInTheme: boolean[];

  beforeEach(() => {
    mockCanvas = document.createElement('canvas');
    mockCanvas.width = 800;
    mockCanvas.height = 600;
    drawnInTheme = [];
    const mockCtx = {
      drawImage: vi.fn(() => drawnInTheme.push(isPreviewCaptureThemeOnly())),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
      contextId: string
    ) {
      return contextId === '2d' && this !== mockCanvas ? mockCtx : null;
    } as typeof HTMLCanvasElement.prototype.getContext);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/webp;base64,mockThumb'
    );
    setPreviewCanvas(mockCanvas);
  });

  afterEach(() => {
    clearPreviewCanvas();
    useSettingsStore.getState().resetSettingKeys(['previewBackground']);
    vi.restoreAllMocks();
  });

  function registerRenderer(invalidate?: () => void): boolean[] {
    const renderedInTheme: boolean[] = [];
    const renderer = {
      render: vi.fn(() => renderedInTheme.push(isPreviewCaptureThemeOnly())),
    } as unknown as WebGLRenderer;
    setPreviewContext(renderer, new Scene(), new PerspectiveCamera(45), invalidate);
    return renderedInTheme;
  }

  it('renders each community shot in theme colors, then repaints in the chosen ones', async () => {
    useSettingsStore.getState().updateSetting('previewBackground', '#ffffff');
    const renderedInTheme = registerRenderer();

    await captureCommunityThumbnails(DIMS);

    expect(renderedInTheme).toEqual([true, false, true, false, true, false]);
    expect(drawnInTheme).toEqual([true, true, true]);
  });

  it('redraws the current view in theme colors before it captures', () => {
    useSettingsStore.getState().updateSetting('previewBackground', '#ffffff');
    const renderedInTheme = registerRenderer();

    expect(captureThumbnail()).toBe('data:image/webp;base64,mockThumb');
    expect(renderedInTheme).toEqual([true, false]);
    expect(drawnInTheme).toEqual([true]);
  });

  it('redraws the view through the camera on screen in orthographic mode', () => {
    useSettingsStore.getState().updateSetting('previewBackground', '#ffffff');
    const cameras: unknown[] = [];
    const renderer = {
      render: vi.fn((_scene: Scene, camera: unknown) => cameras.push(camera)),
    } as unknown as WebGLRenderer;
    setPreviewContext(renderer, new Scene(), new PerspectiveCamera(45));
    const ortho = new OrthographicCamera();
    setPreviewViewCamera(ortho);

    captureThumbnail();

    expect(cameras).toEqual([ortho, ortho]);
  });

  it('draws the whole model for every picture while the view is cut', async () => {
    const seen: string[] = [];
    const scene = new Scene();
    const aid = new Mesh();
    aid.userData = { ...VIEW_AID };
    scene.add(aid);
    const renderer = {
      localClippingEnabled: true,
      render: vi.fn(() =>
        seen.push(renderer.localClippingEnabled || aid.visible ? 'cut' : 'whole')
      ),
    } as unknown as WebGLRenderer;
    setPreviewContext(renderer, scene, new PerspectiveCamera(45));

    captureThumbnail();
    expect(seen.splice(0)).toEqual(['whole', 'cut']);
    drawCurrentView(() => seen.push('picture'));
    expect(seen.splice(0)).toEqual(['whole', 'picture', 'cut']);
    drawViewAtPreset(DIMS, { x: 1, y: 0, z: 0 }, () => seen.push('picture'));
    expect(seen.splice(0)).toEqual(['whole', 'picture', 'cut']);
    await captureCommunityThumbnails(DIMS);
    expect(seen).toEqual(['whole', 'cut', 'whole', 'cut', 'whole', 'cut']);
  });

  it('keeps a picture when the view cannot be drawn again after it', () => {
    const renderer = {
      localClippingEnabled: true,
      render: vi
        .fn()
        .mockImplementationOnce(() => {})
        .mockImplementation(() => {
          throw new Error('context lost');
        }),
    } as unknown as WebGLRenderer;
    setPreviewContext(renderer, new Scene(), new PerspectiveCamera(45));
    expect(drawCurrentView(() => 'picture')).toBe('picture');
  });

  it('shows in each picture what it would show without the cut', () => {
    const scene = new Scene();
    const [pieces, plateRow] = [new Mesh(), new Mesh()];
    plateRow.renderOrder = 2;
    for (const part of [pieces, plateRow]) {
      part.userData = { ...IN_PICTURES };
      part.visible = false;
      scene.add(part);
    }
    const seen: boolean[][] = [];
    const renderer = {
      localClippingEnabled: true,
      render: vi.fn(() => seen.push([pieces.visible, plateRow.visible])),
    } as unknown as WebGLRenderer;
    setPreviewContext(renderer, scene, new PerspectiveCamera(45));

    drawCurrentView(() => null);
    expect(seen.splice(0)).toEqual([
      [true, true],
      [false, false],
    ]);
    drawViewAtPreset(DIMS, { x: 1, y: 0, z: 0 }, () => null);
    expect(seen).toEqual([
      [true, false],
      [false, false],
    ]);
  });

  it('draws the current view anew, for the screen also has the view cube on it', () => {
    const renderedInTheme = registerRenderer();
    const rendersAt: number[] = [];
    drawCurrentView(() => rendersAt.push(renderedInTheme.length));
    expect(rendersAt).toEqual([1]);

    expect(captureThumbnail()).toBe('data:image/webp;base64,mockThumb');
    expect(renderedInTheme).toHaveLength(4);
    expect(drawnInTheme).toEqual([false]);
  });

  it('has the view drawn in full again after every picture', () => {
    const invalidate = vi.fn();
    registerRenderer(invalidate);
    captureThumbnail();
    expect(invalidate).toHaveBeenCalledTimes(1);
    drawCurrentView(() => null);
    expect(invalidate).toHaveBeenCalledTimes(2);
    drawViewAtPreset(DIMS, { x: 1, y: 0, z: 0 }, () => null);
    expect(invalidate).toHaveBeenCalledTimes(3);
  });
});

interface Positions {
  readonly count: number;
  readonly min: readonly number[];
}

interface GlbJson {
  readonly meshes: { primitives: { attributes: { POSITION: number } }[] }[];
  readonly accessors: Positions[];
  readonly materials: { pbrMetallicRoughness: { baseColorFactor?: number[] } }[];
}

function glbJson(base64: string): GlbJson {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  const jsonLength = new DataView(bytes.buffer).getUint32(12, true);
  return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength))) as GlbJson;
}

describe('exportCommunityGlb', () => {
  afterEach(() => {
    clearPreviewCanvas();
    vi.restoreAllMocks();
  });

  it('returns null when no preview scene is registered', async () => {
    await expect(exportCommunityGlb()).resolves.toBeNull();
  });

  it('returns base64 GLB with glTF magic bytes for a registered scene', async () => {
    const scene = new Scene();
    scene.add(new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ color: 0x808080 })));
    const renderer = { render: vi.fn() } as unknown as WebGLRenderer;
    setPreviewContext(renderer, scene, new PerspectiveCamera(45));

    const result = await exportCommunityGlb();

    expect(result).not.toBeNull();
    const decoded = atob(result ?? '');
    expect(decoded.slice(0, 4)).toBe('glTF');
    expect(decoded.length).toBeGreaterThan(12);
  });

  it('returns null for a scene with no visible meshes', async () => {
    const renderer = { render: vi.fn() } as unknown as WebGLRenderer;
    setPreviewContext(renderer, new Scene(), new PerspectiveCamera(45));

    await expect(exportCommunityGlb()).resolves.toBeNull();
  });

  it('takes the edges of the model in their own colors, and no other lines', async () => {
    const scene = new Scene();
    const box = new BoxGeometry(1, 1, 1);
    scene.add(new Mesh(box, new MeshStandardMaterial()));
    const onScreen = new LineBasicMaterial({ color: '#ff0000' });
    for (const userData of [
      edgesInPictures('#000000'),
      edgesInPictures('#6b7484'),
      edgesInPictures('#000000'),
      {},
    ]) {
      const lines = new LineSegments(new EdgesGeometry(box), onScreen);
      lines.userData = userData;
      scene.add(lines);
    }
    setPreviewContext({} as WebGLRenderer, scene, new PerspectiveCamera(45));

    const { materials } = glbJson((await exportCommunityGlb()) ?? '');
    const colors = materials.flatMap(({ pbrMetallicRoughness: { baseColorFactor } }) =>
      baseColorFactor ? [`#${new Color().fromArray(baseColorFactor).getHexString()}`] : []
    );
    expect(colors).toEqual(['#000000', '#6b7484']);
  });

  describe('annotation overlays', () => {
    /**
     * The real class behind drei's fat `<Line>`, which the dimension drawings
     * use. `LineSegments2` extends `Mesh`, so the plain `isMesh` sweep took it,
     * and its shape lives in `instanceStart`/`instanceEnd` rather than in the
     * base quad that `position` holds.
     */
    function fatLine(): Mesh {
      const geometry = new LineSegmentsGeometry();
      geometry.setPositions([0, 0, 0, 10, 10, 10]);
      return new LineSegments2(geometry, new LineMaterial({ color: 0xffffff }));
    }

    /**
     * Stands in for troika's `<Text>`, whose `GlyphsGeometry` is likewise an
     * `InstancedBufferGeometry` on a `Mesh`. Troika is drei's dependency rather
     * than ours, so it is modelled here instead of imported.
     */
    function textLabel(): Mesh {
      const geometry = new InstancedBufferGeometry();
      geometry.setAttribute(
        'position',
        new BufferAttribute(
          new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0]),
          3
        )
      );
      geometry.instanceCount = 13;
      return new Mesh(geometry, new MeshStandardMaterial({ color: 0xffffff }));
    }

    function positionsOf(base64: string): Positions[] {
      const { meshes, accessors } = glbJson(base64);
      return meshes.flatMap((mesh) =>
        mesh.primitives.map((prim) => accessors[prim.attributes.POSITION])
      );
    }
    const positionCounts = (base64: string): number[] =>
      positionsOf(base64).map(({ count }) => count);

    it.each([
      ['a fat dimension line', fatLine],
      ['a text label', textLabel],
    ])('exports nothing for a scene that is only %s', async (_label, build) => {
      const scene = new Scene();
      scene.add(build());
      const renderer = { render: vi.fn() } as unknown as WebGLRenderer;
      setPreviewContext(renderer, scene, new PerspectiveCamera(45));

      await expect(exportCommunityGlb()).resolves.toBeNull();
    });

    it('exports the parts beside the model that a cut hides', async () => {
      const scene = new Scene();
      const pieces = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial());
      pieces.userData = { ...IN_PICTURES };
      pieces.visible = false;
      scene.add(pieces);
      setPreviewContext({} as WebGLRenderer, scene, new PerspectiveCamera(45));

      expect(await exportCommunityGlb()).not.toBeNull();
    });

    it('exports a part where pictures have it, and leaves it where the view does', async () => {
      const scene = new Scene();
      const tray = new Mesh(new BoxGeometry(2, 2, 2), new MeshStandardMaterial());
      tray.userData = inPicturesAt([0, 0, 21]);
      scene.add(tray);
      setPreviewContext({} as WebGLRenderer, scene, new PerspectiveCamera(45));

      const lowest = positionsOf((await exportCommunityGlb()) ?? '')[0].min[2];
      expect(lowest).toBeCloseTo(20, 1);
      expect(tray.position.z).toBe(0);
    });

    it('skips selection chrome marked with renderOrder >= 2', async () => {
      const renderer = { render: vi.fn() } as unknown as WebGLRenderer;

      const chromeOnly = new Scene();
      const ring = new Mesh(
        new BoxGeometry(1, 1, 1),
        new MeshStandardMaterial({ color: 0x5aa7ff })
      );
      ring.renderOrder = 2;
      chromeOnly.add(ring);
      setPreviewContext(renderer, chromeOnly, new PerspectiveCamera(45));
      await expect(exportCommunityGlb()).resolves.toBeNull();

      const bare = new Scene();
      bare.add(new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ color: 0x808080 })));
      setPreviewContext(renderer, bare, new PerspectiveCamera(45));
      const withoutChrome = positionCounts((await exportCommunityGlb()) ?? '');

      const selected = new Scene();
      const chrome = new Mesh(
        new BoxGeometry(1, 1, 1),
        new MeshStandardMaterial({ color: 0x5aa7ff })
      );
      chrome.renderOrder = 2;
      selected.add(
        new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ color: 0x808080 })),
        chrome
      );
      setPreviewContext(renderer, selected, new PerspectiveCamera(45));
      const withChrome = positionCounts((await exportCommunityGlb()) ?? '');

      expect(withChrome).toEqual(withoutChrome);
    });

    it('exports the model without what a cut adds to the scene', async () => {
      const renderer = { render: vi.fn() } as unknown as WebGLRenderer;
      const solid = (): Mesh =>
        new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ color: 0x808080 }));

      const plain = new Scene();
      plain.add(solid());
      setPreviewContext(renderer, plain, new PerspectiveCamera(45));
      const whole = positionCounts((await exportCommunityGlb()) ?? '');

      const cut = new Scene();
      const aid = new Group();
      aid.userData = { ...VIEW_AID };
      aid.add(solid(), solid());
      cut.add(solid(), aid);
      setPreviewContext(renderer, cut, new PerspectiveCamera(45));

      expect(positionCounts((await exportCommunityGlb()) ?? '')).toEqual(whole);
    });

    it('leaves the model untouched when annotations sit alongside it', async () => {
      const renderer = { render: vi.fn() } as unknown as WebGLRenderer;

      const bare = new Scene();
      bare.add(new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ color: 0x808080 })));
      setPreviewContext(renderer, bare, new PerspectiveCamera(45));
      const withoutAnnotations = positionCounts((await exportCommunityGlb()) ?? '');

      const annotated = new Scene();
      annotated.add(
        new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ color: 0x808080 })),
        fatLine(),
        textLabel()
      );
      setPreviewContext(renderer, annotated, new PerspectiveCamera(45));
      const withAnnotations = positionCounts((await exportCommunityGlb()) ?? '');

      // A baked annotation would have merged its base quad in, adding vertices
      // and drawing a stray white square wherever its label sat.
      expect(withAnnotations).toEqual(withoutAnnotations);
    });
  });

  describe('__setEdgeVisibility', () => {
    function sceneWithEdges(): { scene: Scene; edges: LineSegments; mesh: Mesh } {
      const scene = new Scene();
      const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial());
      const edges = new LineSegments(
        new EdgesGeometry(new BoxGeometry(1, 1, 1)),
        new LineBasicMaterial()
      );
      scene.add(mesh, edges);
      return { scene, edges, mesh };
    }

    it('hides every edge overlay and reports how many it touched', () => {
      const { scene, edges } = sceneWithEdges();
      const renderer = { render: vi.fn() } as unknown as WebGLRenderer;
      setPreviewContext(renderer, scene, new PerspectiveCamera(45));

      expect(__setEdgeVisibility(false)).toBe(1);
      expect(edges.visible).toBe(false);
    });

    it('leaves meshes alone', () => {
      const { scene, mesh } = sceneWithEdges();
      const renderer = { render: vi.fn() } as unknown as WebGLRenderer;
      setPreviewContext(renderer, scene, new PerspectiveCamera(45));

      __setEdgeVisibility(false);

      expect(mesh.visible).toBe(true);
    });

    it('redraws, since frameloop="demand" would otherwise keep the old frame', () => {
      const { scene } = sceneWithEdges();
      const renderer = { render: vi.fn() } as unknown as WebGLRenderer;
      setPreviewContext(renderer, scene, new PerspectiveCamera(45));

      __setEdgeVisibility(false);

      expect(renderer.render).toHaveBeenCalledTimes(1);
    });

    it('is reversible', () => {
      const { scene, edges } = sceneWithEdges();
      const renderer = { render: vi.fn() } as unknown as WebGLRenderer;
      setPreviewContext(renderer, scene, new PerspectiveCamera(45));

      __setEdgeVisibility(false);
      __setEdgeVisibility(true);

      expect(edges.visible).toBe(true);
    });

    it('reports zero when no context is registered', () => {
      clearPreviewCanvas();

      expect(__setEdgeVisibility(false)).toBe(0);
    });
  });
});
