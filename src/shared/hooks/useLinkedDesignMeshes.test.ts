import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { binId, designId, gridUnits, mm } from '@/core/types';
import type { Bin } from '@/core/types';
import { createDefaultLayout } from '@/core/constants';
import { useSettingsStore } from '@/core/store';
import { useLayoutStore } from '@/core/store/layout';
import { ok, err } from '@/core/result';
import type { StorageError } from '@/core/result';
import {
  useLinkedDesignMeshes,
  clearLinkedDesignMeshCache,
  MAX_CACHE_ENTRIES,
} from '@/shared/hooks/useLinkedDesignMeshes';
import {
  loadDesign,
  useCustomBins,
  type SavedDesign,
  type CustomBinRef,
  type BinParams,
} from '@/features/bin-designer';
import { _resetBridgeLease } from '@/features/bin-designer/utils/bridgeLease';
import { decodeMeshData } from '@/shared/generation/meshAsset';
import { meshAssetFile, storeMeshAsset } from '@/shared/generation/meshRefs';
import { putMeshFile } from '@/shared/generation/meshStore';
import { loadPersistedBinMesh, savePersistedBinMesh } from '@/shared/generation/meshPersistence';
import { bridgeManager } from '@/shared/generation/bridge';
import type { KernelName } from '@/shared/generation/bridge';
import type { MeshData } from '@/shared/types/generation';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { withSocketNozzle } from '@/shared/generation/socketNozzle';
import { placedBinExport } from '@/shared/utils/placedBinExport';

let mockActiveKernel: KernelName = 'occt-wasm';

vi.mock('@/features/bin-designer', async () => ({
  ...(await vi.importActual('@/features/bin-designer/utils/storableParams')),
  ...(await vi.importActual('@/features/bin-designer/backgroundBuildApi')),
  loadDesign: vi.fn(),
  useCustomBins: vi.fn(() => []),
}));

vi.mock('@/shared/generation/meshAsset', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  decodeMeshData: vi.fn(),
}));

vi.mock('@/shared/generation/meshPersistence', () => ({
  // Kernel-sensitive so the per-kernel namespacing is observable.
  binMeshCacheKey: vi.fn(
    (p: BinParams, kernel: KernelName) =>
      `persist-key-${kernel}${
        p.slant ? `-slant-${p.slant.side}${p.base.stackingLip ? '-lip' : ''}` : ''
      }`
  ),
  itemMeshCacheKey: vi.fn((_i: unknown, kernel: KernelName) => `item-key-${kernel}`),
  loadPersistedBinMesh: vi.fn(async () => null),
  savePersistedBinMesh: vi.fn(),
}));

vi.mock('@/shared/generation/bridge', async () => ({
  ...(await vi.importActual('@/features/generation/bridge/generationTimeout')),
  computeItemTimeoutMs: () => 20_000,
  bridgeManager: { acquire: vi.fn(), release: vi.fn() },
  getActiveKernel: () => mockActiveKernel,
}));

const mockLoadDesign = vi.mocked(loadDesign);
const mockUseCustomBins = vi.mocked(useCustomBins);
const mockDecodeMeshData = vi.mocked(decodeMeshData);
const mockLoadPersistedBinMesh = vi.mocked(loadPersistedBinMesh);
const mockSavePersistedBinMesh = vi.mocked(savePersistedBinMesh);
const mockAcquire = vi.mocked(bridgeManager.acquire);
const mockRelease = vi.mocked(bridgeManager.release);

const D1 = designId('design-1');
const B1 = binId('bin-1');

function makeMesh(): MeshData {
  return {
    vertices: new Float32Array([0, 0, 0, 10, 0, 0, 10, 10, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: new Uint32Array([0, 1, 2]),
    edgeVertices: new Float32Array(0),
    triangleCount: 1,
  };
}

function makeRegistryRef(overrides: Partial<CustomBinRef> = {}): CustomBinRef {
  return {
    id: D1,
    name: 'Test Design',
    width: 2,
    depth: 1,
    height: 6,
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeBinDesign(params: Partial<BinParams> = {}): SavedDesign {
  return {
    id: D1,
    name: 'Test Design',
    params: { ...DEFAULT_BIN_PARAMS, width: 2, depth: 1, overhang: undefined, ...params },
    thumbnail: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    exportFileNameConfig: null,
  };
}

function makeImportedDesign(): SavedDesign {
  return {
    id: D1,
    name: 'Imported STL',
    kind: 'importedMesh',
    envelope: {
      width: 1,
      depth: 1,
      gridUnitMm: 42,
      heightUnitMm: 7,
      attachment: {
        magnetHoles: false,
        magnetDiameter: 6.5,
        magnetDepth: 2.4,
        screwHoles: false,
        screwDiameter: 3,
      },
      featureColors: { enabled: false },
    } as unknown as SavedDesign['envelope'],
    structure: {
      kind: 'importedMesh',
      heightUnits: 4,
      asset: {
        name: 'holder',
        data: 'base64-gma1',
        triangleCount: 1,
        sizeMm: { x: 40, y: 40, z: 28 },
        outlines: [],
      },
    },
    thumbnail: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    exportFileNameConfig: null,
  };
}

function makeAssemblyDesign(): SavedDesign {
  return {
    id: D1,
    name: 'Workshop Holder',
    kind: 'assembly',
    envelope: {
      width: 2,
      depth: 1,
      gridUnitMm: 42,
      heightUnitMm: 7,
      attachment: {
        magnetHoles: false,
        magnetDiameter: 6.5,
        magnetDepth: 2.4,
        screwHoles: false,
        screwDiameter: 3,
      },
      featureColors: { enabled: false },
    } as unknown as SavedDesign['envelope'],
    structure: {
      kind: 'assembly',
      schemaVersion: 1,
      base: { floorThickness: 2 },
      mirrorAxis: 'x',
      parts: [],
    } as unknown as SavedDesign['structure'],
    thumbnail: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    exportFileNameConfig: null,
  };
}

describe('useLinkedDesignMeshes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAllStores();
    clearLinkedDesignMeshCache();
    _resetBridgeLease();
    mockActiveKernel = 'occt-wasm';
    mockUseCustomBins.mockReturnValue([]);
    mockLoadPersistedBinMesh.mockResolvedValue(null);
  });

  it('returns an empty map when no bins are linked', () => {
    const bins = [createTestBin()];
    const { result } = renderHook(() => useLinkedDesignMeshes(bins));

    expect(result.current.size).toBe(0);
    expect(mockLoadDesign).not.toHaveBeenCalled();
  });

  it('uses the persisted mesh cache without touching the worker bridge', async () => {
    const mesh = makeMesh();
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockResolvedValue(ok(makeBinDesign()));
    mockLoadPersistedBinMesh.mockResolvedValue(mesh);

    const bins = [createTestBin({ id: B1, linkedDesignId: D1 })];
    const { result } = renderHook(() => useLinkedDesignMeshes(bins));

    await waitFor(() => {
      expect(result.current.get(B1)).toBeDefined();
    });
    const entry = result.current.get(B1);
    expect(entry?.mesh).toBe(mesh);
    expect(entry?.width).toBe(2);
    expect(entry?.depth).toBe(1);
    expect(entry?.sig).toContain('2026-01-01T00:00:00.000Z');
    expect(mockAcquire).not.toHaveBeenCalled();
  });

  it('generates via the bridge on a persisted-cache miss and persists the result', async () => {
    const mesh = makeMesh();
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockResolvedValue(ok(makeBinDesign()));
    mockAcquire.mockResolvedValue({
      generateImmediate: vi.fn(async () => ({ mesh })),
    } as unknown as Awaited<ReturnType<typeof bridgeManager.acquire>>);

    const bins = [createTestBin({ id: B1, linkedDesignId: D1 })];
    const { result } = renderHook(() => useLinkedDesignMeshes(bins));

    await waitFor(() => {
      // No plates present, so the mesh passes through untouched rather than
      // being re-wrapped by the strip.
      expect(result.current.get(B1)?.mesh).toBe(mesh);
    });
    expect(mockSavePersistedBinMesh).toHaveBeenCalledWith('persist-key-occt-wasm', mesh);
    expect(mockRelease).toHaveBeenCalledTimes(1);
  });

  it('shows a mesh built while a mesh file was missing without persisting it', async () => {
    const mesh = makeMesh();
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockResolvedValue(ok(makeBinDesign()));
    mockAcquire.mockResolvedValue({
      generateImmediate: vi.fn(async () => ({ mesh, meshesPending: true })),
    } as unknown as Awaited<ReturnType<typeof bridgeManager.acquire>>);

    const bins = [createTestBin({ id: B1, linkedDesignId: D1 })];
    const { result } = renderHook(() => useLinkedDesignMeshes(bins));

    await waitFor(() => {
      expect(result.current.get(B1)?.mesh).toBe(mesh);
    });
    expect(mockSavePersistedBinMesh).not.toHaveBeenCalled();
  });

  /** A mesh file not yet on this device; `data` keeps each test's bytes distinct. */
  async function absentMeshFile(
    data: string
  ): Promise<NonNullable<Awaited<ReturnType<typeof meshAssetFile>>>> {
    const file = await meshAssetFile({
      name: 'wrench',
      data,
      triangleCount: 1,
      sizeMm: { x: 20, y: 10, z: 5 },
      outlines: [
        [
          { x: 0, y: 0 },
          { x: 20, y: 0 },
          { x: 0, y: 10 },
        ],
      ],
    });
    if (!file) throw new Error('fixture');
    return file;
  }

  it('rebuilds a mesh built without a file once that file arrives', async () => {
    const file = await absentMeshFile('AAAB');
    const uncut = makeMesh();
    const cut = makeMesh();
    const generateImmediate = vi
      .fn()
      .mockResolvedValueOnce({ mesh: uncut, meshesPending: true })
      .mockResolvedValueOnce({ mesh: cut });
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockResolvedValue(ok(makeBinDesign({ meshAssets: { m1: file.ref } })));
    mockAcquire.mockResolvedValue({ generateImmediate } as unknown as Awaited<
      ReturnType<typeof bridgeManager.acquire>
    >);

    const bins = [createTestBin({ id: B1, linkedDesignId: D1 })];
    const { result } = renderHook(() => useLinkedDesignMeshes(bins));
    await waitFor(() => {
      expect(result.current.get(B1)?.mesh).toBe(uncut);
    });

    await putMeshFile(file.bytes);

    await waitFor(() => {
      expect(result.current.get(B1)?.mesh).toBe(cut);
    });
    expect(generateImmediate).toHaveBeenCalledTimes(2);
    expect(mockSavePersistedBinMesh).toHaveBeenCalledTimes(1);
    expect(mockSavePersistedBinMesh).toHaveBeenCalledWith('persist-key-occt-wasm', cut);
  });

  it('rebuilds a mesh whose file arrived while it was being built', async () => {
    const file = await absentMeshFile('AAAC');
    const uncut = makeMesh();
    const cut = makeMesh();
    const generateImmediate = vi
      .fn()
      .mockImplementationOnce(async () => {
        await putMeshFile(file.bytes);
        return { mesh: uncut, meshesPending: true };
      })
      .mockResolvedValueOnce({ mesh: cut });
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockResolvedValue(ok(makeBinDesign({ meshAssets: { m1: file.ref } })));
    mockAcquire.mockResolvedValue({ generateImmediate } as unknown as Awaited<
      ReturnType<typeof bridgeManager.acquire>
    >);

    const bins = [createTestBin({ id: B1, linkedDesignId: D1 })];
    const { result } = renderHook(() => useLinkedDesignMeshes(bins));

    await waitFor(() => {
      expect(result.current.get(B1)?.mesh).toBe(cut);
    });
    expect(generateImmediate).toHaveBeenCalledTimes(2);
  });

  // This reader returns a persisted hit and stops, with no regeneration
  // behind it, so a key shared across engines would strand the other engine's
  // mesh in the layout preview until LRU eviction.
  it('reads and writes under a key namespaced by the active kernel', async () => {
    const mesh = makeMesh();
    mockActiveKernel = 'brepkit';
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockResolvedValue(ok(makeBinDesign()));
    mockAcquire.mockResolvedValue({
      generateImmediate: vi.fn(async () => ({ mesh })),
    } as unknown as Awaited<ReturnType<typeof bridgeManager.acquire>>);

    const bins = [createTestBin({ id: B1, linkedDesignId: D1 })];
    const { result } = renderHook(() => useLinkedDesignMeshes(bins));

    await waitFor(() => {
      expect(result.current.get(B1)?.mesh).toBe(mesh);
    });
    expect(mockLoadPersistedBinMesh).toHaveBeenCalledWith('persist-key-brepkit');
    expect(mockSavePersistedBinMesh).toHaveBeenCalledWith('persist-key-brepkit', mesh);
  });

  // Label plates are a bin-designer affordance and aren't requested here, but
  // the bridge's params cache is shared across callers, so one can alias in.
  // Baking plate buffers into every cross-session cache entry would inflate it
  // for geometry the layout never renders.
  it("builds in the layout's units, and again when they change", async () => {
    const generateImmediate = vi.fn(async (_params: BinParams) => ({ mesh: makeMesh() }));
    mockAcquire.mockResolvedValue({ generateImmediate } as never);
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockResolvedValue(ok(makeBinDesign()));
    useLayoutStore.setState({ layout: createTestLayout({ gridUnitMm: mm(50) }) });

    const bins = [createTestBin({ id: B1, linkedDesignId: D1 })];
    const { result } = renderHook(() => useLinkedDesignMeshes(bins));
    await waitFor(() => expect(result.current.get(B1)).toBeDefined());
    expect(generateImmediate.mock.calls[0][0]).toMatchObject({ gridUnitMm: 50, heightUnitMm: 7 });

    const taller = createTestLayout({ gridUnitMm: mm(50), heightUnitMm: mm(10) });
    act(() => useLayoutStore.setState({ layout: taller }));
    await waitFor(() => expect(generateImmediate).toHaveBeenCalledTimes(2));
    expect(generateImmediate.mock.calls[1][0]).toMatchObject({ gridUnitMm: 50, heightUnitMm: 10 });
  });

  it('builds a turned bin apart, with the pitches of the cells that it stands on', async () => {
    const generateImmediate = vi.fn(async (_params: BinParams) => ({ mesh: makeMesh() }));
    mockAcquire.mockResolvedValue({ generateImmediate } as never);
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    const design = makeBinDesign();
    mockLoadDesign.mockResolvedValue(ok(design));
    const { width, depth } = makeRegistryRef();
    expect(width).not.toBe(depth);
    useLayoutStore.setState({
      layout: createTestLayout({ gridUnitMm: mm(60), gridUnitMmY: mm(50) }),
    });

    const bins = [
      createTestBin({
        id: B1,
        linkedDesignId: D1,
        width: gridUnits(width),
        depth: gridUnits(depth),
      }),
      createTestBin({
        id: binId('turned'),
        linkedDesignId: D1,
        width: gridUnits(depth),
        depth: gridUnits(width),
      }),
    ];
    const { result } = renderHook(() => useLinkedDesignMeshes(bins));
    await waitFor(() => expect(result.current.size).toBe(2));
    expect(
      generateImmediate.mock.calls.map(([params]) => [params.gridUnitMm, params.gridUnitMmY])
    ).toEqual([
      [60, 50],
      [50, 60],
    ]);
  });

  it('builds a knife rest with its block, whichever way its own footprint lies', async () => {
    const generateImmediate = vi.fn(async (_params: BinParams) => ({ mesh: makeMesh() }));
    mockAcquire.mockResolvedValue({ generateImmediate } as never);
    const ref = makeRegistryRef();
    mockUseCustomBins.mockReturnValue([ref]);
    mockLoadDesign.mockResolvedValue(ok(makeBinDesign()));
    useLayoutStore.setState({
      layout: createTestLayout({ gridUnitMm: mm(60), gridUnitMmY: mm(50) }),
    });
    const pair = { linkedDesignId: D1, pairId: 'p1' };
    const size = { width: gridUnits(ref.width), depth: gridUnits(ref.depth) };
    const swapped = { width: size.depth, depth: size.width };
    const bins = [
      createTestBin({ id: B1, ...pair, ...swapped }),
      createTestBin({ id: binId('rest'), ...pair, ...size, pairRole: 'rest' }),
    ];
    const { result } = renderHook(() => useLinkedDesignMeshes(bins));
    await waitFor(() => expect(result.current.size).toBe(2));
    expect(generateImmediate).toHaveBeenCalledTimes(1);
    expect(generateImmediate.mock.calls[0][0]).toMatchObject({ gridUnitMm: 50, gridUnitMmY: 60 });
    expect(result.current.get(B1)?.units).toMatchObject({ gridUnitMm: 50, gridUnitMmY: 60 });
  });

  it('strips label plates before persisting a generated mesh', async () => {
    const mesh = { ...makeMesh(), labelPlates: { plates: [], omittedCount: 0 } };
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockResolvedValue(ok(makeBinDesign()));
    mockAcquire.mockResolvedValue({
      generateImmediate: vi.fn(async () => ({ mesh })),
    } as unknown as Awaited<ReturnType<typeof bridgeManager.acquire>>);

    const bins = [createTestBin({ id: B1, linkedDesignId: D1 })];
    const { result } = renderHook(() => useLinkedDesignMeshes(bins));

    await waitFor(() => {
      expect(result.current.get(B1)).toBeDefined();
    });

    const persisted = mockSavePersistedBinMesh.mock.calls[0][1];
    expect(persisted).not.toHaveProperty('labelPlates');
    expect(result.current.get(B1)?.mesh).not.toHaveProperty('labelPlates');
  });

  it('generates an assembly through the item bridge and persists under the item key', async () => {
    const mesh = makeMesh();
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockResolvedValue(ok(makeAssemblyDesign()));
    const generateItemImmediate = vi.fn(async () => ({ mesh }));
    mockAcquire.mockResolvedValue({
      generateItemImmediate,
    } as unknown as Awaited<ReturnType<typeof bridgeManager.acquire>>);

    const bins = [createTestBin({ id: B1, linkedDesignId: D1 })];
    const { result } = renderHook(() => useLinkedDesignMeshes(bins));

    await waitFor(() => {
      expect(result.current.get(B1)?.mesh).toBe(mesh);
    });
    expect(generateItemImmediate).toHaveBeenCalledWith(
      expect.objectContaining({ structure: expect.objectContaining({ kind: 'assembly' }) })
    );
    expect(mockLoadPersistedBinMesh).toHaveBeenCalledWith('item-key-occt-wasm', 'item');
    expect(mockSavePersistedBinMesh).toHaveBeenCalledWith('item-key-occt-wasm', mesh);
    expect(result.current.get(B1)).toMatchObject({ width: 2, depth: 1 });
    expect(mockRelease).toHaveBeenCalledTimes(1);
  });

  it('serves a persisted assembly mesh without touching the bridge', async () => {
    const mesh = makeMesh();
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockResolvedValue(ok(makeAssemblyDesign()));
    mockLoadPersistedBinMesh.mockResolvedValue(mesh);

    const bins = [createTestBin({ id: B1, linkedDesignId: D1 })];
    const { result } = renderHook(() => useLinkedDesignMeshes(bins));

    await waitFor(() => {
      expect(result.current.get(B1)?.mesh).toBe(mesh);
    });
    expect(mockAcquire).not.toHaveBeenCalled();
  });

  it('decodes imported STL designs on the main thread, centered on XY', async () => {
    mockUseCustomBins.mockReturnValue([makeRegistryRef({ width: 1, depth: 1 })]);
    mockLoadDesign.mockResolvedValue(ok(makeImportedDesign()));
    mockDecodeMeshData.mockResolvedValue(
      ok({
        positions: new Float32Array([0, 0, 0, 40, 40, 28]),
        indices: new Uint32Array([0, 1, 0]),
      })
    );

    const bins = [createTestBin({ id: B1, linkedDesignId: D1 })];
    const { result } = renderHook(() => useLinkedDesignMeshes(bins));

    await waitFor(() => {
      expect(result.current.get(B1)).toBeDefined();
    });
    const entry = result.current.get(B1);
    // Stored frame has bbox min at origin; preview frame is XY-centered
    expect(Array.from(entry?.mesh.vertices ?? [])).toEqual([-20, -20, 0, 20, 20, 28]);
    expect(entry?.width).toBe(1);
    expect(mockAcquire).not.toHaveBeenCalled();
  });

  it('decodes an imported STL design stored as a ref from its mesh file', async () => {
    const ref = await storeMeshAsset({
      name: 'holder',
      data: 'AAAA',
      triangleCount: 1,
      sizeMm: { x: 40, y: 40, z: 28 },
      outlines: [
        [
          { x: 0, y: 0 },
          { x: 40, y: 0 },
          { x: 0, y: 40 },
        ],
      ],
    });
    const design = makeImportedDesign();
    const structure = design.structure;
    if (!ref || structure?.kind !== 'importedMesh') throw new Error('fixture');
    mockUseCustomBins.mockReturnValue([makeRegistryRef({ width: 1, depth: 1 })]);
    mockLoadDesign.mockResolvedValue(ok({ ...design, structure: { ...structure, asset: ref } }));
    mockDecodeMeshData.mockResolvedValue(
      ok({
        positions: new Float32Array([0, 0, 0, 40, 40, 28]),
        indices: new Uint32Array([0, 1, 0]),
      })
    );

    const bins = [createTestBin({ id: B1, linkedDesignId: D1 })];
    const { result } = renderHook(() => useLinkedDesignMeshes(bins));

    await waitFor(() => {
      expect(result.current.get(B1)).toBeDefined();
    });
    expect(mockDecodeMeshData).toHaveBeenCalledWith('AAAA', 1);
  });

  it('caches failures so a broken design does not retry every render', async () => {
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockResolvedValue(
      err({ type: 'not_found', message: 'gone' } as unknown as StorageError)
    );

    const bins = [createTestBin({ id: B1, linkedDesignId: D1 })];
    const { result, rerender } = renderHook(() => useLinkedDesignMeshes(bins));

    await waitFor(() => {
      expect(mockLoadDesign).toHaveBeenCalledTimes(1);
    });
    expect(result.current.size).toBe(0);

    rerender();
    expect(mockLoadDesign).toHaveBeenCalledTimes(1);
  });

  it('builds no mesh for a design with a setting of the wrong type', async () => {
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockResolvedValue(ok(makeBinDesign({ wallThickness: 'abc' as never })));

    const bins = [createTestBin({ id: B1, linkedDesignId: D1 })];
    const { result } = renderHook(() => useLinkedDesignMeshes(bins));

    await waitFor(() => expect(mockLoadDesign).toHaveBeenCalledTimes(1));
    await act(async () => {});
    expect(mockAcquire).not.toHaveBeenCalled();
    expect(result.current.size).toBe(0);
  });

  it('builds a design with a setting missing, with that part complete', async () => {
    const base = { ...DEFAULT_BIN_PARAMS.base, trayBottom: { attachment: 'friction' } as never };
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockResolvedValue(ok(makeBinDesign({ base })));
    const generateImmediate = vi.fn(async (_params: BinParams) => ({ mesh: makeMesh() }));
    mockAcquire.mockResolvedValue({ generateImmediate } as never);

    const bins = [createTestBin({ id: B1, linkedDesignId: D1 })];
    const { result } = renderHook(() => useLinkedDesignMeshes(bins));

    await waitFor(() => expect(result.current.has(B1)).toBe(true));
    const { trayBottom } = generateImmediate.mock.calls[0][0].base;
    expect(trayBottom).toMatchObject({ attachment: 'friction', extraHeightMm: 0 });
  });

  it('shows a stored mesh while the mesh of another design is built', async () => {
    const stored = { id: designId('stored'), updatedAt: '2026-01-02T00:00:00.000Z' };
    const mesh = makeMesh();
    mockUseCustomBins.mockReturnValue([makeRegistryRef(), makeRegistryRef(stored)]);
    mockLoadDesign.mockImplementation(async (id) => ok({ ...makeBinDesign(), id }));
    mockLoadPersistedBinMesh.mockResolvedValueOnce(null).mockResolvedValueOnce(mesh);
    const generateImmediate = vi.fn(() => new Promise(() => undefined));
    mockAcquire.mockResolvedValue({ generateImmediate } as never);

    const bins = [D1, stored.id].map((id) => createTestBin({ id: binId(id), linkedDesignId: id }));
    const { result } = renderHook(() => useLinkedDesignMeshes(bins));

    await waitFor(() => expect(generateImmediate).toHaveBeenCalledTimes(1));
    expect([...result.current].map(([id, shown]) => [id, shown.mesh])).toEqual([['stored', mesh]]);
  });

  it('builds again after a cancel, but only while a preview shows the bin', async () => {
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockResolvedValue(ok(makeBinDesign()));
    let reject: (error: Error) => void = () => undefined;
    const cancel = (): void => reject(new Error('Generation cancelled'));
    const generateImmediate = vi.fn(() => new Promise((_, no) => (reject = no)));
    mockAcquire.mockResolvedValue({ generateImmediate } as never);
    const bins = [createTestBin({ id: B1, linkedDesignId: D1 })];

    const { unmount } = renderHook(() => useLinkedDesignMeshes(bins));
    await waitFor(() => expect(generateImmediate).toHaveBeenCalledTimes(1));
    act(cancel);
    await waitFor(() => expect(generateImmediate).toHaveBeenCalledTimes(2));
    unmount();
    cancel();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(generateImmediate).toHaveBeenCalledTimes(2);

    renderHook(() => useLinkedDesignMeshes(bins));
    await waitFor(() => expect(generateImmediate).toHaveBeenCalledTimes(3));
  });

  it('releases the bridge when generation throws and caches the miss', async () => {
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockResolvedValue(ok(makeBinDesign()));
    mockAcquire.mockResolvedValue({
      generateImmediate: vi.fn(async () => {
        throw new Error('worker died');
      }),
    } as unknown as Awaited<ReturnType<typeof bridgeManager.acquire>>);

    const bins = [createTestBin({ id: B1, linkedDesignId: D1 })];
    const { result } = renderHook(() => useLinkedDesignMeshes(bins));

    await waitFor(() => {
      expect(mockRelease).toHaveBeenCalledTimes(1);
    });
    expect(result.current.size).toBe(0);
  });

  describe('a placement with an overhang', () => {
    const MARGIN_BIN = binId('bin-margin');
    const PLAIN_BIN = binId('bin-plain');
    const generateImmediate = vi.fn(async (_params: BinParams) => ({ mesh: makeMesh() }));

    function placeInPaddedDrawer(): Bin[] {
      const base = createDefaultLayout();
      useLayoutStore.setState({
        layout: {
          ...base,
          drawer: { ...base.drawer, width: gridUnits(5), depth: gridUnits(4) },
          baseplateParams: {
            magnetHoles: false,
            magnetDiameter: mm(6),
            magnetDepth: mm(2),
            paddingLeft: mm(4.5),
            paddingRight: mm(0),
            paddingFront: mm(0),
            paddingBack: mm(0),
          },
        },
      });
      return [
        createTestBin({ id: MARGIN_BIN, linkedDesignId: D1, extendToMargin: true }),
        createTestBin({ id: PLAIN_BIN, linkedDesignId: D1, x: gridUnits(2), y: gridUnits(1) }),
      ];
    }

    const built = (): BinParams[] => generateImmediate.mock.calls.map(([params]) => params);
    const printed = (bin: Bin, design: SavedDesign): BinParams => {
      if (!design.params) throw new Error('a bin design has params');
      return withSocketNozzle(
        placedBinExport(bin, design.params, useLayoutStore.getState().layout).params,
        useSettingsStore.getState().settings.printSettings.nozzleSizeMm
      );
    };

    beforeEach(() => {
      generateImmediate.mockClear();
      mockAcquire.mockResolvedValue({ generateImmediate } as unknown as Awaited<
        ReturnType<typeof bridgeManager.acquire>
      >);
    });

    afterEach(() => {
      resetAllStores();
    });

    it('builds the extended placement as it prints, the rest as designed', async () => {
      const design = makeBinDesign();
      mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
      mockLoadDesign.mockResolvedValue(ok(design));

      const bins = placeInPaddedDrawer();
      const { result } = renderHook(() => useLinkedDesignMeshes(bins));

      await waitFor(() => expect(result.current.size).toBe(2));
      expect(result.current.get(MARGIN_BIN)?.sig).not.toBe(result.current.get(PLAIN_BIN)?.sig);
      expect(built()).toEqual(bins.map((bin) => printed(bin, design)));
      expect(built().map((params) => params.overhang?.left)).toEqual([4.5, undefined]);
    });

    it("builds the placement's overhang in place of the design's own", async () => {
      const design = makeBinDesign({
        overhang: { left: 0, right: 3, front: 0, back: 0, enabled: true },
      });
      mockUseCustomBins.mockReturnValue([
        makeRegistryRef({ overhangMm: { left: 0, right: 3, front: 0, back: 0 } }),
      ]);
      mockLoadDesign.mockResolvedValue(ok(design));

      const bins = placeInPaddedDrawer();
      const { result } = renderHook(() => useLinkedDesignMeshes(bins));

      await waitFor(() => expect(result.current.size).toBe(2));
      expect(built()).toEqual(bins.map((bin) => printed(bin, design)));
      expect(built().map(({ overhang }) => [overhang?.left, overhang?.right])).toEqual([
        [4.5, 0],
        [0, 3],
      ]);
    });

    it("builds a turned placement's overhang on the design's own sides, taper included", async () => {
      const design = makeBinDesign();
      mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
      mockLoadDesign.mockResolvedValue(ok(design));

      const [margin] = placeInPaddedDrawer();
      const turned: Bin = {
        ...margin,
        y: gridUnits(1),
        width: gridUnits(1),
        depth: gridUnits(2),
        marginTaper: { enabled: true, profile: 'draft', bandHeight: 5, angleDeg: 6 },
      };
      const { result } = renderHook(() => useLinkedDesignMeshes([turned]));

      await waitFor(() => expect(result.current.size).toBe(1));
      expect(built()).toEqual([printed(turned, design)]);
      // The drawer's left is the back of a design that stands a quarter turn counterclockwise.
      expect(built()[0].overhang?.back).toBeGreaterThan(4.5);
      expect(built()[0].overhang?.left).toBe(0);
    });

    it("leans a draft over the design's own wall, which its bin can fall short of", async () => {
      const design = makeBinDesign({ height: 9 });
      mockUseCustomBins.mockReturnValue([makeRegistryRef({ height: 9 })]);
      mockLoadDesign.mockResolvedValue(ok(design));

      const [margin] = placeInPaddedDrawer();
      const leaning: Bin = {
        ...margin,
        marginTaper: { enabled: true, profile: 'draft', bandHeight: 5, angleDeg: 6 },
      };
      const { result } = renderHook(() => useLinkedDesignMeshes([leaning]));

      await waitFor(() => expect(result.current.size).toBe(1));
      expect(built()[0].overhang?.left).toBeCloseTo(
        printed(leaning, design).overhang?.left ?? 0,
        1
      );
    });

    it("draws a knife rest out of its block's mesh, wherever the rest stands", async () => {
      mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
      mockLoadDesign.mockResolvedValue(ok(makeBinDesign()));

      const [margin, plain] = placeInPaddedDrawer();
      const pair = { pairId: 'p1' };
      const bins: Bin[] = [
        { ...plain, ...pair },
        { ...margin, ...pair, pairRole: 'rest' },
      ];
      const { result } = renderHook(() => useLinkedDesignMeshes(bins));

      await waitFor(() => expect(result.current.size).toBe(2));
      expect(result.current.get(MARGIN_BIN)).toBe(result.current.get(PLAIN_BIN));
      expect(generateImmediate).toHaveBeenCalledTimes(1);
      expect(built()[0].overhang).toBeUndefined();
    });

    it('shares one mesh between placements that extend alike', async () => {
      mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
      mockLoadDesign.mockResolvedValue(ok(makeBinDesign()));

      const [margin] = placeInPaddedDrawer();
      const above: Bin = { ...margin, id: binId('bin-above'), y: gridUnits(2) };
      const { result } = renderHook(() => useLinkedDesignMeshes([margin, above]));

      await waitFor(() => expect(result.current.size).toBe(2));
      expect(result.current.get(above.id)).toBe(result.current.get(MARGIN_BIN));
      expect(generateImmediate).toHaveBeenCalledTimes(1);
    });

    it('builds no overhang that nobody waits for any more', async () => {
      mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
      let release = (): void => undefined;
      mockLoadDesign.mockImplementationOnce(
        () => new Promise((resolve) => (release = () => resolve(ok(makeBinDesign()))))
      );
      mockLoadDesign.mockResolvedValue(ok(makeBinDesign()));

      const bins = placeInPaddedDrawer();
      const pad = (paddingLeft: number): void => {
        const { layout } = useLayoutStore.getState();
        if (!layout.baseplateParams) throw new Error('the drawer is padded');
        const baseplateParams = { ...layout.baseplateParams, paddingLeft: mm(paddingLeft) };
        act(() => useLayoutStore.setState({ layout: { ...layout, baseplateParams } }));
      };
      const { result } = renderHook(() => useLinkedDesignMeshes([bins[0]]));
      await waitFor(() => expect(mockLoadDesign).toHaveBeenCalled());
      pad(5);
      pad(6);
      release();

      await waitFor(() => expect(result.current.size).toBe(1));
      expect(built().map((params) => params.overhang?.left)).not.toContain(5);
      expect(built().at(-1)?.overhang?.left).toBe(6);
    });

    it('keeps one shared mesh for an assembly, which never extends into the margin', async () => {
      mockUseCustomBins.mockReturnValue([
        makeRegistryRef({
          kind: 'assembly',
          overhangMm: { left: 3, right: 0, front: 0, back: 0 },
        }),
      ]);
      mockLoadDesign.mockResolvedValue(ok(makeAssemblyDesign()));
      mockAcquire.mockResolvedValue({
        generateItemImmediate: vi.fn(async () => ({ mesh: makeMesh() })),
      } as unknown as Awaited<ReturnType<typeof bridgeManager.acquire>>);

      const bins = placeInPaddedDrawer();
      const { result } = renderHook(() => useLinkedDesignMeshes(bins));

      await waitFor(() => {
        expect(result.current.get(MARGIN_BIN)).toBeDefined();
      });
      expect(result.current.get(MARGIN_BIN)).toBe(result.current.get(PLAIN_BIN));
      expect(mockLoadDesign).toHaveBeenCalledTimes(1);
    });
  });

  describe('a placed slant', () => {
    const SLANT = { angleDeg: 40, side: 'back' as const, endSupport: true };
    const persistedKeys = (): string[] => mockLoadPersistedBinMesh.mock.calls.map(([key]) => key);

    beforeEach(() => {
      mockLoadPersistedBinMesh.mockImplementation(async () => makeMesh());
      mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
      mockLoadDesign.mockResolvedValue(ok(makeBinDesign({ ...DEFAULT_BIN_PARAMS, width: 2 })));
    });

    afterEach(() => {
      resetAllStores();
    });

    it('builds the placement with its slant, apart from its upright copies', async () => {
      const bins = [
        createTestBin({ id: B1, linkedDesignId: D1, width: gridUnits(2) }),
        createTestBin({ id: binId('b2'), linkedDesignId: D1, width: gridUnits(2), slant: SLANT }),
      ];
      const { result } = renderHook(() => useLinkedDesignMeshes(bins));
      await waitFor(() => expect(result.current.size).toBe(2));
      expect(result.current.get(B1)?.sig).not.toBe(result.current.get(binId('b2'))?.sig);
      // The lip goes with the slant, as the export drops it.
      expect(persistedKeys().some((key) => key.endsWith('-slant-back'))).toBe(true);
    });

    it('builds a turned placement with the slant turned into the design', async () => {
      const turned = createTestBin({
        id: B1,
        linkedDesignId: D1,
        width: gridUnits(1),
        depth: gridUnits(2),
        slant: SLANT,
      });
      const { result } = renderHook(() => useLinkedDesignMeshes([turned]));
      await waitFor(() => expect(result.current.size).toBe(1));
      expect(persistedKeys().some((key) => key.endsWith('-slant-right'))).toBe(true);
    });

    it("builds a leaning design upright where the placement's overhang holds it", async () => {
      mockUseCustomBins.mockReturnValue([makeRegistryRef({ slant: { config: SLANT } })]);
      mockLoadDesign.mockResolvedValue(
        ok(makeBinDesign({ ...DEFAULT_BIN_PARAMS, width: 2, slant: SLANT }))
      );
      const expanded = createTestBin({
        id: B1,
        linkedDesignId: D1,
        width: gridUnits(2),
        overhang: { left: 5, right: 0, front: 0, back: 0 },
      });
      const { result } = renderHook(() => useLinkedDesignMeshes([expanded]));
      await waitFor(() => expect(result.current.size).toBe(1));
      expect(result.current.get(B1)?.sig.endsWith(':upright')).toBe(true);
      expect(persistedKeys().some((key) => key.includes('-slant-'))).toBe(false);
    });

    it('leaves the slant off where an overhang of the placement keeps it upright', async () => {
      const expanded = createTestBin({
        id: B1,
        linkedDesignId: D1,
        width: gridUnits(2),
        slant: SLANT,
        overhang: { left: 5, right: 0, front: 0, back: 0 },
      });
      const { result } = renderHook(() => useLinkedDesignMeshes([expanded]));
      await waitFor(() => expect(result.current.size).toBe(1));
      expect(persistedKeys().some((key) => key.includes('-slant-'))).toBe(false);
    });
  });

  describe('a layout label filling the blank caption', () => {
    const B2 = binId('bin-2');
    const B3 = binId('bin-3');
    const captionOf = (p: BinParams): string | undefined => p.compartments.compartmentTexts?.[0];
    const captionsBuilt = (generate: ReturnType<typeof vi.fn>): (string | undefined)[] =>
      generate.mock.calls.map(([p]) => captionOf(p as BinParams));

    function labeledDesign(params: Partial<BinParams> = {}): SavedDesign {
      return makeBinDesign({
        ...DEFAULT_BIN_PARAMS,
        width: 2,
        label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
        ...params,
      });
    }

    function useBridge(generateImmediate: ReturnType<typeof vi.fn>): void {
      mockAcquire.mockResolvedValue({ generateImmediate } as unknown as Awaited<
        ReturnType<typeof bridgeManager.acquire>
      >);
    }

    const bins = [
      createTestBin({ id: B1, linkedDesignId: D1, label: 'Screws' }),
      createTestBin({ id: B2, linkedDesignId: D1, label: 'Bolts', x: gridUnits(2) }),
      createTestBin({ id: B3, linkedDesignId: D1, x: gridUnits(4) }),
    ];

    beforeEach(() => {
      mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    });

    it('builds each labeled bin with its label as the caption', async () => {
      const generateImmediate = vi.fn(async () => ({ mesh: makeMesh() }));
      useBridge(generateImmediate);
      mockLoadDesign.mockResolvedValue(ok(labeledDesign()));

      const { result } = renderHook(() => useLinkedDesignMeshes(bins));

      await waitFor(() => {
        const sigs = new Set([B1, B2, B3].map((id) => result.current.get(id)?.sig));
        expect(sigs.size).toBe(3);
        expect(sigs.has(undefined)).toBe(false);
      });
      expect(captionsBuilt(generateImmediate).sort()).toEqual(['Bolts', 'Screws', undefined]);
    });

    it('shows the design mesh while the captioned one builds', async () => {
      const designMesh = makeMesh();
      const generateImmediate = vi.fn((p: BinParams) =>
        captionOf(p) === undefined
          ? Promise.resolve({ mesh: designMesh })
          : new Promise<never>(() => undefined)
      );
      useBridge(generateImmediate);
      mockLoadDesign.mockResolvedValue(ok(labeledDesign()));

      const { result } = renderHook(() => useLinkedDesignMeshes([bins[0]]));

      await waitFor(() => expect(generateImmediate).toHaveBeenCalledTimes(2));
      expect(captionsBuilt(generateImmediate)).toEqual([undefined, 'Screws']);
      expect(result.current.get(B1)?.mesh).toBe(designMesh);
    });

    it('builds each labeled bin with its label on the floor', async () => {
      const generateImmediate = vi.fn(async () => ({ mesh: makeMesh() }));
      useBridge(generateImmediate);
      const surfaceText = { floorText: 'HARDWARE', floorTextFromBin: true } as const;
      mockLoadDesign.mockResolvedValue(ok(makeBinDesign({ ...DEFAULT_BIN_PARAMS, surfaceText })));

      const { result } = renderHook(() => useLinkedDesignMeshes(bins));

      await waitFor(() => {
        const sigs = new Set([B1, B2, B3].map((id) => result.current.get(id)?.sig));
        expect(sigs.size).toBe(3);
        expect(sigs.has(undefined)).toBe(false);
      });
      const built = vi.mocked(generateImmediate).mock.calls as unknown as [BinParams][];
      expect(built.map(([params]) => params.surfaceText?.floorText).sort()).toEqual([
        'Bolts',
        'HARDWARE',
        'Screws',
      ]);
    });

    const flushMicrotasks = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

    it('skips a caption the label was typed past before its turn came', async () => {
      let release = (): void => undefined;
      const generateImmediate = vi.fn((p: BinParams) =>
        captionOf(p) === 'S'
          ? new Promise<{ mesh: MeshData }>((resolve) => {
              release = () => resolve({ mesh: makeMesh() });
            })
          : Promise.resolve({ mesh: makeMesh() })
      );
      useBridge(generateImmediate);
      mockLoadDesign.mockResolvedValue(ok(labeledDesign()));
      const labeled = (label: string): Bin[] => [
        createTestBin({ id: B1, linkedDesignId: D1, label }),
      ];

      const { rerender } = renderHook(({ bins }: { bins: Bin[] }) => useLinkedDesignMeshes(bins), {
        initialProps: { bins: labeled('S') },
      });
      await waitFor(() => expect(captionsBuilt(generateImmediate)).toEqual([undefined, 'S']));
      rerender({ bins: labeled('Sc') });
      rerender({ bins: labeled('Scr') });
      release();

      await waitFor(() =>
        expect(captionsBuilt(generateImmediate)).toEqual([undefined, 'S', 'Scr'])
      );
      await flushMicrotasks();
      expect(captionsBuilt(generateImmediate)).toEqual([undefined, 'S', 'Scr']);
    });

    it('keeps the caption of a newer save when the build of an older one ends', async () => {
      let end: (built: unknown) => void = () => undefined;
      const older = vi.fn(() => new Promise((resolve) => (end = resolve)));
      useBridge(older);
      mockLoadDesign.mockResolvedValue(ok(labeledDesign()));
      const { result, rerender } = renderHook(() => useLinkedDesignMeshes([bins[0]]));
      await waitFor(() => expect(older).toHaveBeenCalledTimes(1));

      mockLoadPersistedBinMesh.mockResolvedValue(makeMesh());
      mockUseCustomBins.mockReturnValue([makeRegistryRef({ updatedAt: '2026-01-02' })]);
      rerender();
      await waitFor(() => expect(result.current.get(B1)?.sig).toContain('Screws'));
      end({ mesh: makeMesh() });
      await act(flushMicrotasks);
      expect(result.current.get(B1)?.sig).toContain('Screws');
    });

    it('keeps every plain mesh a captioned bin is still showing', async () => {
      const count = MAX_CACHE_ENTRIES + 4;
      const refs: CustomBinRef[] = [];
      const many: Bin[] = [];
      for (let i = 0; i < count; i++) {
        const id = designId(`captioned-${i}`);
        refs.push(makeRegistryRef({ id }));
        many.push(
          createTestBin({ id: binId(`captioned-bin-${i}`), linkedDesignId: id, label: `Bin ${i}` })
        );
      }
      mockUseCustomBins.mockReturnValue(refs);
      mockLoadDesign.mockImplementation(async (id) => ok({ ...labeledDesign(), id }));
      const generateImmediate = vi.fn((p: BinParams) =>
        captionOf(p) === undefined
          ? Promise.resolve({ mesh: makeMesh() })
          : new Promise<never>(() => undefined)
      );
      useBridge(generateImmediate);

      const { result, rerender } = renderHook(
        ({ bins }: { bins: Bin[] }) => useLinkedDesignMeshes(bins),
        { initialProps: { bins: many } }
      );

      await waitFor(() => expect(captionsBuilt(generateImmediate)).toContain('Bin 0'));
      await flushMicrotasks();
      // An evicted fallback only shows once the hook renders again.
      rerender({ bins: [...many] });
      await flushMicrotasks();
      expect(result.current.size).toBe(count);
    });

    it.each([
      [
        'a design with its own caption',
        { compartments: { ...DEFAULT_BIN_PARAMS.compartments, compartmentTexts: ['HARDWARE'] } },
      ],
      [
        'a socket design, whose caption prints on the plate',
        {
          label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, mode: 'socket' as const, depth: 14 },
        },
      ],
      [
        'a design with several compartments',
        { compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols: 2, cells: [0, 1] } },
      ],
    ])('keeps one shared mesh for %s', async (_name, params) => {
      const generateImmediate = vi.fn(async () => ({ mesh: makeMesh() }));
      useBridge(generateImmediate);
      mockLoadDesign.mockResolvedValue(ok(labeledDesign(params)));

      const { result } = renderHook(() => useLinkedDesignMeshes(bins));

      await waitFor(() => expect(result.current.size).toBe(3));
      expect(result.current.get(B1)).toBe(result.current.get(B3));
      expect(result.current.get(B2)).toBe(result.current.get(B3));
      expect(generateImmediate).toHaveBeenCalledTimes(1);
    });
  });

  it('reuses cached meshes across mounts without reloading', async () => {
    const mesh = makeMesh();
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockResolvedValue(ok(makeBinDesign()));
    mockLoadPersistedBinMesh.mockResolvedValue(mesh);

    const bins = [createTestBin({ id: B1, linkedDesignId: D1 })];
    const first = renderHook(() => useLinkedDesignMeshes(bins));
    await waitFor(() => {
      expect(first.result.current.get(B1)).toBeDefined();
    });
    first.unmount();

    const second = renderHook(() => useLinkedDesignMeshes(bins));
    expect(second.result.current.get(B1)?.mesh).toBe(mesh);
    expect(mockLoadDesign).toHaveBeenCalledTimes(1);
  });

  describe('with more meshes in use than the cache bound', () => {
    function manyDesigns(from: number, count: number): { refs: CustomBinRef[]; bins: Bin[] } {
      const refs: CustomBinRef[] = [];
      const bins: Bin[] = [];
      for (let i = from; i < from + count; i++) {
        const id = designId(`design-${i}`);
        refs.push(makeRegistryRef({ id }));
        bins.push(createTestBin({ id: binId(`bin-${i}`), linkedDesignId: id }));
      }
      return { refs, bins };
    }

    beforeEach(() => {
      mockLoadDesign.mockImplementation(async (id) => ok({ ...makeBinDesign(), id }));
      mockLoadPersistedBinMesh.mockResolvedValue(makeMesh());
    });

    it('keeps every mesh a mounted preview is showing', async () => {
      const { refs, bins } = manyDesigns(0, MAX_CACHE_ENTRIES + 1);
      mockUseCustomBins.mockReturnValue(refs);

      const { result } = renderHook(() => useLinkedDesignMeshes(bins));

      await waitFor(() => {
        expect(mockLoadDesign).toHaveBeenCalledTimes(MAX_CACHE_ENTRIES + 1);
      });
      await waitFor(() => {
        expect(result.current.size).toBe(MAX_CACHE_ENTRIES + 1);
      });
    });

    const OVER = MAX_CACHE_ENTRIES + 8;
    const flushMicrotasks = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

    it('trims back to the bound once a preview stops showing its meshes', async () => {
      const { refs, bins } = manyDesigns(0, OVER);
      mockUseCustomBins.mockReturnValue(refs);

      const first = renderHook(() => useLinkedDesignMeshes(bins));
      await waitFor(() => {
        expect(first.result.current.size).toBe(OVER);
      });
      first.unmount();
      await flushMicrotasks();

      // Only the 8 least recently used were trimmed, so only they reload.
      const second = renderHook(() => useLinkedDesignMeshes(bins));
      await waitFor(() => {
        expect(second.result.current.size).toBe(OVER);
      });
      expect(mockLoadDesign).toHaveBeenCalledTimes(OVER + 8);
    });

    it('keeps the meshes a requests update still shows, without reloading them', async () => {
      const { refs, bins } = manyDesigns(0, OVER);
      mockUseCustomBins.mockReturnValue(refs);

      const { result, rerender } = renderHook(
        ({ bins }: { bins: Bin[] }) => useLinkedDesignMeshes(bins),
        { initialProps: { bins } }
      );
      await waitFor(() => {
        expect(result.current.size).toBe(OVER);
      });

      // A fresh array re-runs the loading effect: every key is unpinned and
      // pinned again in one commit.
      rerender({ bins: [...bins] });
      await flushMicrotasks();

      expect(result.current.size).toBe(OVER);
      expect(mockLoadDesign).toHaveBeenCalledTimes(OVER);
    });

    it('reloads a mesh evicted while nothing was showing it', async () => {
      const sets = [0, 1, 2].map((i) => manyDesigns(i * MAX_CACHE_ENTRIES, MAX_CACHE_ENTRIES));
      mockUseCustomBins.mockReturnValue(sets.flatMap((s) => s.refs));

      const { result, rerender } = renderHook(
        ({ bins }: { bins: Bin[] }) => useLinkedDesignMeshes(bins),
        { initialProps: { bins: sets[0].bins } }
      );
      // Two more full sets leave more unused entries than the bound holds, so
      // the oldest, the first set, is evicted.
      for (const set of [sets[1], sets[2], sets[0]]) {
        await waitFor(() => {
          expect(result.current.size).toBe(MAX_CACHE_ENTRIES);
        });
        rerender({ bins: set.bins });
      }
      await waitFor(() => {
        expect(result.current.size).toBe(MAX_CACHE_ENTRIES);
      });
      expect(mockLoadDesign).toHaveBeenCalledTimes(MAX_CACHE_ENTRIES * 4);
    });
  });
});
