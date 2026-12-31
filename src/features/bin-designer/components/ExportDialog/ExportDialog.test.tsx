import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor, within } from '@testing-library/react';
import { ExportDialog } from '@/features/bin-designer/components/ExportDialog';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { useDesignPreviewStore } from '@/features/bin-designer/store/designPreview';
import {
  DEFAULT_BIN_PARAMS,
  DEFAULT_GENERATION_STATE,
  DEFAULT_UI_STATE,
} from '@/features/bin-designer/constants/defaults';
import type { BinParams } from '@/features/bin-designer/types';
import { DEFAULT_LID_HINGE_CONFIG } from '@/features/bin-designer/types/lid';
import { makeUniformLipCells } from '@/features/bin-designer/types/featureColors';
import { DEFAULT_EXPORT_FILE_NAME_CONFIG } from '@/features/bin-designer/utils/fileNaming';
import { resetPlaceBinOfferForTests } from '@/features/bin-designer/utils/placeBinOffer';
import { resetLayoutExportOfferForTests } from '@/features/bin-designer/utils/layoutExportOffer';
import { ok } from '@/core/result';
import { setDesignOrigin } from '@/core/store/designOrigin';
import { useLayoutStore } from '@/core/store/layout';
import { useViewStore } from '@/core/store/view';
import { binId, designId, layoutId } from '@/core/types';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import type { AddToLayout } from '@/features/bin-designer/hooks/useAddToLayout';
import { onShakeSnow } from '@/shared/components/preview/Snow/shakeSnow';
import type * as ToastStore from '@/core/store/toast';
import type * as DesignerStorage from '@/features/bin-designer/storage/DesignerStorage';
import type * as SharedExportDialog from '@/shared/components/ExportDialog';
import type { TryBuild } from '@/features/bin-designer/utils/findBuildCause';
import type { ExportCauseSearch } from '@/features/bin-designer/hooks/useExport';

const mockDownloadBin = vi.fn().mockResolvedValue(undefined);
const mockDownloadSplit = vi.fn().mockResolvedValue(undefined);
const mockAddToast = vi.fn();
const mockOpenPublish = vi.fn();
const mockLoadDesign = vi.fn();
let mockShouldPromptSupport = false;
const mockRecordExport = vi.fn();
/** Split state the mocked hook reports; reset to "fits the bed" per test. */
let mockSplitState = {
  needsSplit: false,
  fitsDiagonally: false,
  keptWhole: false,
  splitPieceCount: 1,
};
const mockDownloadPlates = vi.fn(async () => true);
let mockFindCause: ExportCauseSearch | null = null;
let mockMeshFault = false;
const mockDownloadAnyway = vi.fn((download: () => void) => download());
let mockPlatesFault = false;
const mockPlatesAnyway = vi.fn((download: () => void) => download());
let mockExportingPlates = false;
let mockPlates: { widthU: number; text: string }[] = [];
const ENGINE_READY = { canExport: true, engineReady: true, isExporting: false };
const ENGINE_AWAY = { canExport: false, engineReady: false, isExporting: false };
let mockEngine = ENGINE_READY;
vi.mock('@/shared/hooks/useEngineReady', () => ({
  useEngineReady: () => mockEngine.engineReady,
}));

const mockReloadApp = vi.hoisted(() => vi.fn());
vi.mock('@/shared/pwa/staleRecovery', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  reloadApp: mockReloadApp,
}));

vi.mock('@/core/store/toast', async (importOriginal) => {
  const actual = await importOriginal<typeof ToastStore>();
  return {
    ...actual,
    useToastStore: Object.assign(
      (selector: (s: { addToast: typeof mockAddToast }) => unknown) =>
        selector({ addToast: mockAddToast }),
      {
        getState: () => ({ addToast: mockAddToast }),
        setState: actual.useToastStore.setState,
      }
    ),
  };
});

vi.mock('@/features/bin-designer/hooks/useCommunityPublish', () => ({
  useCommunityPublishEntry: () => ({
    canPublish: true,
    openPublish: mockOpenPublish,
  }),
}));

vi.mock('@/features/bin-designer/storage/DesignerStorage', async (importOriginal) => {
  const actual = await importOriginal<typeof DesignerStorage>();
  return { ...actual, loadDesign: (...args: unknown[]) => mockLoadDesign(...args) };
});

vi.mock('@/shared/components/ExportDialog', async (importOriginal) => {
  const actual = await importOriginal<typeof SharedExportDialog>();
  return {
    ...actual,
    recordExport: () => mockRecordExport(),
    claimSupportPrompt: () => mockShouldPromptSupport,
  };
});

const mockTrackExportOpened = vi.hoisted(() => vi.fn());
const mockTrackEvent = vi.hoisted(() => vi.fn());
vi.mock('@/shared/analytics/posthog', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  trackExportOpened: mockTrackExportOpened,
  trackEvent: mockTrackEvent,
}));

const mockAdd = vi.fn(async () => undefined);
let mockAddToLayout: Pick<AddToLayout, 'placeable' | 'needsName' | 'suggestedName' | 'add'> = {
  placeable: true,
  needsName: false,
  suggestedName: 'Pen cup',
  add: mockAdd,
};
vi.mock('@/features/bin-designer/hooks/useAddToLayout', () => ({
  useAddToLayout: () => mockAddToLayout,
}));

vi.mock('@/features/bin-designer/utils/designJson', () => ({
  downloadDesignAsFile: vi.fn(async () => ({ ok: true, value: undefined })),
}));

vi.mock('@/features/bin-designer/hooks/useLabelPlateExport', () => ({
  useLabelPlateExport: () => ({
    plates: mockPlates,
    isExporting: mockExportingPlates,
    canExport: true,
    downloadPlates: mockDownloadPlates,
    meshFault: mockPlatesFault,
    downloadAnyway: mockPlatesAnyway,
    fetchPreviewStl: vi.fn(),
  }),
}));

vi.mock('@/features/bin-designer/hooks/useExport', () => ({
  useExport: () => ({
    ...mockEngine,
    isExportingBin: mockEngine.isExporting,
    estimates: {
      volumeMm3: 15000,
      gramsFilament: 18.6,
      metersFilament: 5.02,
      printTimeMinutes: 34,
      cost: 0.47,
    },
    downloadBin: mockDownloadBin,
    downloadSplit: mockDownloadSplit,
    hasDividers: false,
    needsSplit: mockSplitState.needsSplit,
    fitsDiagonally: mockSplitState.fitsDiagonally,
    keptWhole: mockSplitState.keptWhole,
    splitPieceCount: mockSplitState.splitPieceCount,
    maxGridUnits: 6,
    findCause: mockFindCause,
    meshFault: mockMeshFault,
    meshFaultMessage: 'The shape has a fault.',
    downloadAnyway: mockDownloadAnyway,
  }),
}));

function setupStore(overrides: Record<string, unknown> = {}) {
  useDesignerStore.setState({
    params: { ...DEFAULT_BIN_PARAMS },
    designName: 'Untitled Bin',
    itemKind: 'bin',
    wasmStatus: 'ready',
    exportFileNameConfig: { ...DEFAULT_EXPORT_FILE_NAME_CONFIG },
    generation: {
      ...DEFAULT_GENERATION_STATE,
      status: 'complete',
      mesh: {
        vertices: new Float32Array(108),
        normals: new Float32Array(108),
        indices: new Uint32Array(36), // 12 triangles
        edgeVertices: new Float32Array(0),
        error: null,
        timingMs: 10,
      },
      progress: 1,
      epoch: 1,
    },
    ui: {
      ...DEFAULT_UI_STATE,
      exportDialogOpen: true,
      wireframeMode: false,
      designListOpen: false,
      halfGridMode: false,
    },
    ...overrides,
  });
}

describe('ExportDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAllStores();
    resetPlaceBinOfferForTests();
    useLayoutStore.setState({ layout: createTestLayout({ bins: [createTestBin()] }) });
    mockAddToLayout = { placeable: true, needsName: false, suggestedName: 'Pen cup', add: mockAdd };
    mockSplitState = {
      needsSplit: false,
      fitsDiagonally: false,
      keptWhole: false,
      splitPieceCount: 1,
    };
    mockPlates = [];
    mockFindCause = null;
    mockMeshFault = false;
    mockPlatesFault = false;
    mockEngine = ENGINE_READY;
    setupStore();
  });

  describe('while the export is off', () => {
    const download = (): HTMLElement => screen.getByRole('button', { name: 'Download STL' });
    const reload = (): HTMLElement | null => screen.queryByRole('button', { name: 'Reload' });

    afterEach(() => {
      mockEngine = ENGINE_READY;
      useDesignPreviewStore.setState({ session: null });
    });

    it('says that the engine is still loading', () => {
      mockEngine = ENGINE_AWAY;
      setupStore({ wasmStatus: 'loading' });
      render(<ExportDialog />);
      expect(screen.getByRole('button', { name: 'Getting the 3D model ready...' })).toBeDisabled();
      expect(reload()).toBeNull();
    });

    it.each([
      ['ready', 'The 3D engine stopped. Reload the page to start it again.'],
      ['error', 'Engine failed to load'],
    ])('offers a reload when the engine is away in the state %s', (wasmStatus, text) => {
      mockEngine = ENGINE_AWAY;
      setupStore({ wasmStatus });
      render(<ExportDialog />);
      expect(download()).toBeDisabled();
      expect(screen.getByText(text)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
      expect(mockReloadApp).toHaveBeenCalledExactlyOnceWith('designer_export', {
        dropWasmCache: true,
      });
    });

    it('offers no reload in a browser that cannot run the engine', () => {
      mockEngine = ENGINE_AWAY;
      setupStore({ wasmStatus: 'unsupported' });
      render(<ExportDialog />);
      expect(download()).toBeDisabled();
      expect(screen.getByText('Engine not supported')).toBeInTheDocument();
      expect(reload()).toBeNull();
    });

    it.each(['bin', 'toolRack'])('says that the build of a %s failed', (itemKind) => {
      mockEngine = { ...ENGINE_READY, canExport: false };
      setupStore({
        itemKind,
        generation: { ...DEFAULT_GENERATION_STATE, status: 'error', mesh: null },
      });
      render(<ExportDialog />);
      expect(download()).toBeDisabled();
      expect(
        screen.getByText("The last change can't be built, so there is no file yet.")
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled();
      expect(reload()).toBeNull();
    });

    it('gives the preview as the only reason, once', () => {
      mockEngine = ENGINE_AWAY;
      const { params } = useDesignerStore.getState();
      useDesignPreviewStore.setState({
        session: {
          id: 1,
          phase: 'open',
          error: null,
          params,
          proposal: params,
          generation: { status: 'complete', mesh: null, isDraft: false },
          splitPieceMeshes: [],
        },
      });
      render(<ExportDialog />);
      expect(
        screen.getAllByText("This change isn't applied yet. Apply it to export it.")
      ).toHaveLength(1);
      expect(reload()).toBeNull();
    });

    it.each(['ready', 'error'])('offers the reload for several sizes too (%s)', (wasmStatus) => {
      mockEngine = ENGINE_AWAY;
      setupStore({ wasmStatus });
      render(<ExportDialog />);
      fireEvent.click(screen.getByRole('radio', { name: 'Several sizes' }));
      expect(reload()).toBeEnabled();
      expect(screen.getByRole('button', { name: /^Download/ })).toBeDisabled();
    });

    it('gives no estimates before there is a model', () => {
      setupStore({ generation: DEFAULT_GENERATION_STATE });
      render(<ExportDialog />);
      expect(screen.queryByText('Triangles')).toBeNull();
    });

    it('offers no reload while an export runs, which starts a new engine by itself', () => {
      mockEngine = { ...ENGINE_AWAY, isExporting: true };
      render(<ExportDialog />);
      expect(screen.queryByText(/The 3D engine stopped/)).toBeNull();
      expect(reload()).toBeNull();
    });
  });

  describe('a bin whose mesh has a fault', () => {
    beforeEach(() => {
      mockMeshFault = true;
      mockShouldPromptSupport = false;
      mockDownloadBin.mockResolvedValue(true);
      mockLoadDesign.mockResolvedValue(ok({ publishedId: 'Pub123456789' }));
    });

    it('warns first, and downloads the file anyway', async () => {
      render(<ExportDialog />);
      expect(screen.getByRole('alert')).toHaveTextContent('The shape has a fault.Download anyway');

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Download anyway' }));
      });

      expect(mockDownloadAnyway).toHaveBeenCalledBefore(mockDownloadBin);
      expect(mockDownloadBin).toHaveBeenCalledOnce();
      expect(useDesignerStore.getState().ui.exportDialogOpen).toBe(false);
    });

    it('warns of its label plates, and downloads them anyway', async () => {
      mockMeshFault = false;
      mockPlatesFault = true;
      mockPlates = [{ widthU: 1, text: 'Å' }];
      render(<ExportDialog />);
      expect(screen.getByRole('alert')).toHaveTextContent(
        /^The shape of a label plate has a fault/
      );

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Download anyway' }));
      });
      expect(mockPlatesAnyway).toHaveBeenCalledBefore(mockDownloadPlates);
      expect(mockDownloadPlates).toHaveBeenCalledOnce();
      expect(mockDownloadBin).not.toHaveBeenCalled();
    });

    it('keeps both warnings after a change of the choices, each with its own button', () => {
      mockPlatesFault = true;
      setupStore({
        params: {
          ...DEFAULT_BIN_PARAMS,
          label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, mode: 'socket' },
          labelList: [{ texts: ['M3'] }],
        },
        exportFileNameConfig: { ...DEFAULT_EXPORT_FILE_NAME_CONFIG, format: 'step' },
      });
      render(<ExportDialog />);
      for (const description of [
        'The shape has a fault.',
        /^The shape of a label plate has a fault/,
      ]) {
        const button = { name: 'Download anyway', description };
        expect(screen.getByRole('button', button)).toBeInTheDocument();
      }
    });

    it('waits for the label plates', () => {
      mockExportingPlates = true;
      render(<ExportDialog />);
      mockExportingPlates = false;
      expect(screen.getByRole('button', { name: 'Download anyway' })).toBeDisabled();
    });
  });

  describe('the snow in the preview', () => {
    const shaken = vi.fn();
    let stop = (): void => undefined;
    beforeEach(() => {
      mockShouldPromptSupport = false;
      mockDownloadBin.mockResolvedValue(true);
      mockLoadDesign.mockResolvedValue(ok({ publishedId: 'Pub123456789' }));
      stop = onShakeSnow(shaken);
    });
    afterEach(() => stop());
    const download = (): void => {
      fireEvent.click(screen.getByRole('button', { name: /download stl/i }));
    };

    it('is shaken once the dialog no longer covers it', async () => {
      mockShouldPromptSupport = true;
      render(<ExportDialog />);
      await act(async () => download());
      expect(shaken).not.toHaveBeenCalled();
      act(() => useDesignerStore.getState().setExportDialogOpen(false));
      expect(shaken).toHaveBeenCalledOnce();
      act(() => useDesignerStore.getState().setExportDialogOpen(true));
      act(() => useDesignerStore.getState().setExportDialogOpen(false));
      expect(shaken).toHaveBeenCalledOnce();
    });

    it('is shaken by an export that ends after the dialog closed', async () => {
      let settle = (_ok: boolean): void => undefined;
      mockDownloadBin.mockReturnValueOnce(new Promise<boolean>((resolve) => (settle = resolve)));
      render(<ExportDialog />);
      download();
      act(() => useDesignerStore.getState().setExportDialogOpen(false));
      expect(shaken).not.toHaveBeenCalled();
      await act(async () => settle(true));
      expect(shaken).toHaveBeenCalledOnce();
    });

    it('stays as it is after an export that failed', async () => {
      mockDownloadBin.mockResolvedValue(false);
      render(<ExportDialog />);
      await act(async () => download());
      act(() => useDesignerStore.getState().setExportDialogOpen(false));
      expect(shaken).not.toHaveBeenCalled();
    });
  });

  it.each([
    ['stl', 'STL'],
    ['3mf', '3MF'],
    ['step', 'STEP'],
  ] as const)("offers the design's label plates beside the bin as %s", (format, label) => {
    mockPlates = [{ widthU: 1, text: 'M3' }];
    setupStore({ exportFileNameConfig: { ...DEFAULT_EXPORT_FILE_NAME_CONFIG, format } });
    render(<ExportDialog />);

    fireEvent.click(screen.getByRole('button', { name: `Download label plates (${label})` }));

    expect(mockDownloadPlates).toHaveBeenCalledWith(format);
  });

  describe('a design with label plates', () => {
    beforeEach(() => {
      mockPlates = [{ widthU: 1, text: 'M3' }];
      mockShouldPromptSupport = false;
      mockDownloadBin.mockResolvedValue(true);
      mockLoadDesign.mockResolvedValue(ok({ publishedId: 'Pub123456789' }));
    });

    const click = async (name: string | RegExp): Promise<void> => {
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name }));
      });
    };

    it('keeps the plates on offer after the bin downloads, then closes', async () => {
      render(<ExportDialog />);

      await click(/download stl/i);
      expect(useDesignerStore.getState().ui.exportDialogOpen).toBe(true);

      await click('Download label plates (STL)');
      expect(useDesignerStore.getState().ui.exportDialogOpen).toBe(false);
    });

    it('keeps the bin on offer after the plates download, then closes', async () => {
      render(<ExportDialog />);

      await click('Download label plates (STL)');
      expect(useDesignerStore.getState().ui.exportDialogOpen).toBe(true);

      await click(/download stl/i);
      expect(useDesignerStore.getState().ui.exportDialogOpen).toBe(false);
    });

    it('counts a bin downloaded alone, and offers to publish when the dialog closes', async () => {
      mockLoadDesign.mockResolvedValue(ok({ publishedId: undefined }));
      localStorage.clear();
      useDesignerStore.setState({ currentDesignId: 'design-1' });
      render(<ExportDialog />);

      await click(/download stl/i);
      expect(mockRecordExport).toHaveBeenCalledTimes(1);
      await click('Close dialog');

      expect(useDesignerStore.getState().ui.exportDialogOpen).toBe(false);
      await vi.waitFor(() =>
        expect(mockAddToast).toHaveBeenCalledWith(
          expect.objectContaining({ message: 'Nice bin. Share it with the community?' })
        )
      );
    });

    it('lets a plate download settling after a reopen leave the new dialog alone', async () => {
      let settle = (_ok: boolean): void => undefined;
      mockDownloadPlates.mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => {
            settle = resolve;
          })
      );
      render(<ExportDialog />);

      await click('Download label plates (STL)');
      await click('Close dialog');
      act(() => useDesignerStore.getState().setExportDialogOpen(true));
      await act(async () => settle(true));
      await click(/download stl/i);

      expect(useDesignerStore.getState().ui.exportDialogOpen).toBe(true);
      expect(
        screen.getByRole('button', { name: 'Download label plates (STL)' })
      ).toBeInTheDocument();
    });

    it('shows the support prompt only once both are downloaded', async () => {
      mockShouldPromptSupport = true;
      render(<ExportDialog />);

      await click(/download stl/i);
      expect(
        screen.getByRole('button', { name: 'Download label plates (STL)' })
      ).toBeInTheDocument();

      await click('Download label plates (STL)');
      expect(screen.queryByRole('button', { name: /download stl/i })).toBeNull();
      expect(useDesignerStore.getState().ui.exportDialogOpen).toBe(true);
    });
  });

  it('lets several sizes build while this one fails', () => {
    useDesignerStore.setState((state) => ({
      generation: { ...state.generation, status: 'error' },
    }));
    render(<ExportDialog />);
    fireEvent.click(screen.getByRole('radio', { name: 'Several sizes' }));
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Download/ })).toBeEnabled();
  });

  it('turns the download off while a design preview shows, and says why', () => {
    useDesignPreviewStore.setState({
      session: {
        id: 1,
        phase: 'open',
        error: null,
        params: useDesignerStore.getState().params,
        proposal: useDesignerStore.getState().params,
        generation: { status: 'complete', mesh: null, isDraft: false },
        splitPieceMeshes: [],
      },
    });
    mockMeshFault = true;
    render(<ExportDialog />);

    expect(screen.queryByRole('button', { name: 'Download anyway' })).toBeNull();
    expect(screen.getByRole('button', { name: /download stl/i })).toBeDisabled();
    expect(
      screen.getByText("This change isn't applied yet. Apply it to export it.")
    ).toBeInTheDocument();
    useDesignPreviewStore.setState({ session: null });
  });

  it('offers the cause search after the worker refuses the export, and only then', async () => {
    const { unmount } = render(<ExportDialog />);
    expect(screen.queryByText('The export of this bin failed.')).toBeNull();
    unmount();

    const trial = vi.fn<TryBuild>().mockResolvedValue({ built: true });
    mockFindCause = { trial, format: 'stl', split: false, parts: 'all', smooth: false };
    render(<ExportDialog />);
    expect(screen.getByText('The export of this bin failed.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Find the cause' }));

    expect(
      await screen.findByText('The export works now. Download the bin again.')
    ).toBeInTheDocument();
    expect(trial).toHaveBeenCalledWith(useDesignerStore.getState().params, expect.any(AbortSignal));
  });

  it('hides the cause search while the dialog would send another export', () => {
    const trial = vi.fn<TryBuild>();
    mockFindCause = { trial, format: 'step', split: false, parts: 'all', smooth: false };
    const { unmount } = render(<ExportDialog />);
    expect(screen.queryByText('The export of this bin failed.')).toBeNull();
    unmount();

    mockFindCause = { trial, format: 'stl', split: true, parts: 'all', smooth: false };
    render(<ExportDialog />);
    expect(screen.queryByText('The export of this bin failed.')).toBeNull();
  });

  describe('with a texture', () => {
    const include = () => screen.queryByRole('checkbox', { name: 'Include the texture' });
    const openOn = (format: 'stl' | 'step', over: Partial<BinParams> = {}) => {
      setupStore({
        params: { ...DEFAULT_BIN_PARAMS, floorTexture: { pattern: 'diamond' }, ...over },
        exportFileNameConfig: { ...DEFAULT_EXPORT_FILE_NAME_CONFIG, format },
      });
      return render(<ExportDialog />);
    };

    it('offers to leave the texture out of a STEP file only, and says what it adds', () => {
      const stl = openOn('stl');
      expect(include()).toBeNull();
      stl.unmount();
      const plain = openOn('step', { floorTexture: undefined });
      expect(include()).toBeNull();
      plain.unmount();
      const solid = openOn('step', { base: { ...DEFAULT_BIN_PARAMS.base, solid: true } });
      expect(include()).toBeNull();
      solid.unmount();
      const noRoom = openOn('step', { width: 0.5, depth: 0.5, wallThickness: 8 });
      expect(include()).toBeNull();
      noRoom.unmount();

      openOn('step');
      expect(include()).toBeChecked();
      expect(screen.getByText(/^The texture adds about \d+ MB to the file\.$/)).toBeInTheDocument();
    });

    it('offers the choice for textured walls, also when all of them have holes', () => {
      const walls: Partial<BinParams> = {
        floorTexture: undefined,
        wallThickness: 2,
        wallTexture: { pattern: 'ribs' },
      };
      const plain = openOn('step', walls);
      expect(include()).toBeChecked();
      plain.unmount();
      const wallPattern = { ...DEFAULT_BIN_PARAMS.wallPattern, enabled: true };
      openOn('step', { ...walls, wallPattern });
      expect(include()).toBeChecked();
    });

    it('offers the choice only for the parts that have a texture', () => {
      const lid = { ...DEFAULT_BIN_PARAMS.lid, enabled: true, stackableTop: false };
      const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }));
      const floor = openOn('step', { lid });
      expect(include()).toBeChecked();
      pick('Lid only');
      expect(include()).toBeNull();
      floor.unmount();

      openOn('step', {
        floorTexture: undefined,
        lid: { ...lid, topThicknessMm: 2, texture: { pattern: 'diamond' } },
      });
      expect(include()).toBeChecked();
      pick('Bin only');
      expect(include()).toBeNull();
      pick('Lid only');
      expect(include()).toBeChecked();
    });

    it('sends the choice with the download', async () => {
      mockDownloadBin.mockResolvedValue(true);
      const first = openOn('step');
      fireEvent.click(screen.getByRole('button', { name: /download step/i }));
      await waitFor(() => expect(mockDownloadBin).toHaveBeenCalledOnce());
      expect(mockDownloadBin.mock.calls[0]).toHaveLength(3);

      first.unmount();

      mockDownloadBin.mockClear();
      openOn('step');
      const toggle = include();
      if (!toggle) throw new Error('no texture choice');
      fireEvent.click(toggle);
      expect(screen.getByText(/^This file has no texture/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /download step/i }));
      await waitFor(() => expect(mockDownloadBin).toHaveBeenCalledOnce());
      expect(mockDownloadBin.mock.calls[0]?.[3]).toEqual({ labelList: false, smooth: true });
    });

    it('includes the texture again when the dialog opens again', () => {
      openOn('step');
      const toggle = include();
      if (!toggle) throw new Error('no texture choice');
      fireEvent.click(toggle);
      expect(include()).not.toBeChecked();
      const open = (exportDialogOpen: boolean) =>
        act(() => useDesignerStore.setState((s) => ({ ui: { ...s.ui, exportDialogOpen } })));
      open(false);
      open(true);
      expect(include()).toBeChecked();
    });

    it('sends the choice with a split download', async () => {
      mockSplitState = { ...mockSplitState, needsSplit: true, splitPieceCount: 2 };
      mockDownloadSplit.mockResolvedValue(true);
      openOn('step', { width: 8 });
      const toggle = include();
      if (!toggle) throw new Error('no texture choice');
      fireEvent.click(toggle);
      fireEvent.click(screen.getByRole('button', { name: /download split step/i }));
      await waitFor(() => expect(mockDownloadSplit).toHaveBeenCalledOnce());
      expect(mockDownloadSplit.mock.calls[0]?.[4]).toEqual({ smooth: true });
    });

    it('searches the cause of a failed export only with the same choice', () => {
      const trial = vi.fn<TryBuild>();
      mockFindCause = { trial, format: 'step', split: false, parts: 'all', smooth: true };
      openOn('step');
      expect(screen.queryByText('The export of this bin failed.')).toBeNull();
      const toggle = include();
      if (!toggle) throw new Error('no texture choice');
      fireEvent.click(toggle);
      expect(screen.getByText('The export of this bin failed.')).toBeInTheDocument();
    });
  });

  it('offers no plate download for a bin without label plates', () => {
    render(<ExportDialog />);

    expect(screen.queryByRole('button', { name: /Download label plates/ })).toBeNull();
  });

  it('does not render when dialog is closed', () => {
    setupStore({
      ui: {
        ...DEFAULT_UI_STATE,
        exportDialogOpen: false,
        wireframeMode: false,
        designListOpen: false,
        halfGridMode: false,
      },
    });
    const { container } = render(<ExportDialog />);
    expect(container.innerHTML).toBe('');
  });

  it('renders when dialog is open', () => {
    render(<ExportDialog />);
    expect(screen.getByText('Export')).toBeInTheDocument();
  });

  it('shows file name preview in descriptive mode', () => {
    render(<ExportDialog />);
    // The file name from generateFileName with default 2x2x3 params
    expect(screen.getByText(/gridfinity.*2x2x3/)).toBeInTheDocument();
  });

  it('shows print estimates', () => {
    render(<ExportDialog />);
    expect(screen.getByText('Filament')).toBeInTheDocument();
    expect(screen.getByText('Weight')).toBeInTheDocument();
    expect(screen.getByText('Time')).toBeInTheDocument();
    expect(screen.getByText('Cost')).toBeInTheDocument();
    expect(screen.getByText('$0.47')).toBeInTheDocument();
  });

  it('shows Download STL button by default', () => {
    render(<ExportDialog />);
    const button = screen.getByRole('button', { name: /download stl/i });
    expect(button).toBeInTheDocument();
    expect(button).not.toBeDisabled();
  });

  it('triggers downloadBin with stl format on button click', async () => {
    render(<ExportDialog />);
    const button = screen.getByRole('button', { name: /download stl/i });
    await act(async () => {
      fireEvent.click(button);
    });
    expect(mockDownloadBin).toHaveBeenCalledWith(
      'stl',
      expect.objectContaining({ style: 'descriptive' }),
      'Untitled Bin'
    );
  });

  it('shows format selector with STL, STEP, and 3MF options', () => {
    render(<ExportDialog />);
    expect(screen.getByText('STL')).toBeInTheDocument();
    expect(screen.getByText('STEP')).toBeInTheDocument();
    expect(screen.getByText('3MF')).toBeInTheDocument();
  });

  it('switches format to STEP and updates button text', () => {
    render(<ExportDialog />);

    fireEvent.click(screen.getByText('STEP'));

    // Store should be updated
    expect(useDesignerStore.getState().exportFileNameConfig.format).toBe('step');
  });

  it('switches format to 3MF and updates file extension', () => {
    render(<ExportDialog />);

    fireEvent.click(screen.getByText('3MF'));

    expect(useDesignerStore.getState().exportFileNameConfig.format).toBe('3mf');
  });

  it('closes on close button click', () => {
    render(<ExportDialog />);
    const closeButton = screen.getByLabelText('Close dialog');
    fireEvent.click(closeButton);
    expect(useDesignerStore.getState().ui.exportDialogOpen).toBe(false);
  });

  it('toggles name style between descriptive and compact', () => {
    render(<ExportDialog />);

    // Initially descriptive
    expect(screen.getByText(/gridfinity/)).toBeInTheDocument();

    fireEvent.click(screen.getByText('Compact'));

    // Store should be updated
    expect(useDesignerStore.getState().exportFileNameConfig.style).toBe('compact');

    // Should show compact format
    expect(screen.getByText(/gf_/)).toBeInTheDocument();
  });

  it('switches to custom mode and shows editable input', () => {
    render(<ExportDialog />);

    fireEvent.click(screen.getByText('Custom'));

    // Store should be updated to custom with pre-filled name
    const config = useDesignerStore.getState().exportFileNameConfig;
    expect(config.style).toBe('custom');
    expect(config.customName).toBe('gridfinity_2x2x3');

    // Should show editable input
    const input = screen.getByLabelText('Custom file name');
    expect(input).toBeInTheDocument();
    expect(input).toHaveValue('gridfinity_2x2x3');
  });

  it('updates custom name on input change', () => {
    setupStore({
      exportFileNameConfig: { style: 'custom', customName: 'my-bin', format: 'stl' },
    });
    render(<ExportDialog />);

    const input = screen.getByLabelText('Custom file name');
    fireEvent.change(input, { target: { value: 'new-bin-name' } });

    expect(useDesignerStore.getState().exportFileNameConfig.customName).toBe('new-bin-name');
  });

  it('uses design name as prefix when set', () => {
    setupStore({ designName: 'Screwdriver Bin' });
    render(<ExportDialog />);

    // Should show design name as prefix in descriptive mode
    expect(screen.getByText(/Screwdriver Bin_2x2x3/)).toBeInTheDocument();
  });

  it('falls back to gridfinity prefix when design is Untitled Bin', () => {
    setupStore({ designName: 'Untitled Bin' });
    render(<ExportDialog />);

    expect(screen.getByText(/gridfinity_2x2x3/)).toBeInTheDocument();
  });

  it('shows the format extension separately', () => {
    render(<ExportDialog />);
    expect(screen.getByText('.stl')).toBeInTheDocument();
  });

  it('shows triangle count', () => {
    render(<ExportDialog />);
    expect(screen.getByText('Triangles')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
  });

  it('has proper aria attributes', () => {
    render(<ExportDialog />);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    // Dialog.Root generates a dynamic titleId — just verify it's set
    expect(dialog).toHaveAttribute('aria-labelledby');
  });

  it('shows all three style buttons', () => {
    render(<ExportDialog />);
    expect(screen.getByText('Descriptive')).toBeInTheDocument();
    expect(screen.getByText('Compact')).toBeInTheDocument();
    expect(screen.getByText('Custom')).toBeInTheDocument();
  });

  it('switches to custom mode when clicking the file name display', () => {
    render(<ExportDialog />);

    // In descriptive mode, the file name display should be clickable
    const nameDisplay = screen.getByRole('button', { name: 'Custom file name' });
    expect(nameDisplay.tagName).toBe('SPAN');

    fireEvent.click(nameDisplay);

    // Should switch to custom mode with pre-filled name
    const config = useDesignerStore.getState().exportFileNameConfig;
    expect(config.style).toBe('custom');
    expect(config.customName).toBe('gridfinity_2x2x3');

    // Should now show editable input
    const input = screen.getByLabelText('Custom file name');
    expect(input.tagName).toBe('INPUT');
  });

  it('shows 3D model section', () => {
    render(<ExportDialog />);

    // Check for section heading
    expect(screen.getByText('3D model')).toBeInTheDocument();

    // Check for description
    expect(screen.getByText(/Export a printable 3D model file/i)).toBeInTheDocument();
  });

  it('format selector has proper radiogroup accessibility', () => {
    render(<ExportDialog />);
    const radiogroup = screen.getByRole('radiogroup', { name: 'Format' });
    expect(radiogroup).toBeInTheDocument();

    const radios = within(radiogroup).getAllByRole('radio');
    expect(radios).toHaveLength(3);

    // Active radio (STL, second) has tabIndex 0, others have -1
    expect(radios[0]).toHaveAttribute('tabindex', '-1'); // 3MF
    expect(radios[1]).toHaveAttribute('tabindex', '0'); // STL (active)
    expect(radios[2]).toHaveAttribute('tabindex', '-1'); // STEP
  });

  it('format selector supports arrow key navigation', () => {
    render(<ExportDialog />);
    const radios = within(screen.getByRole('radiogroup', { name: 'Format' })).getAllByRole('radio');

    // Active format starts as STL (index 1). ArrowRight → STEP
    radios[1].focus();
    fireEvent.keyDown(radios[1], { key: 'ArrowRight' });
    expect(useDesignerStore.getState().exportFileNameConfig.format).toBe('step');

    // Press ArrowRight again → should wrap to 3MF
    fireEvent.keyDown(radios[2], { key: 'ArrowRight' });
    expect(useDesignerStore.getState().exportFileNameConfig.format).toBe('3mf');

    // Press ArrowRight again → should select STL
    fireEvent.keyDown(radios[0], { key: 'ArrowRight' });
    expect(useDesignerStore.getState().exportFileNameConfig.format).toBe('stl');
  });

  describe('multi-color defaults', () => {
    function setupMultiColorOpen({
      open,
      multiColor,
      format,
      enabled = multiColor,
    }: {
      open: boolean;
      multiColor: boolean;
      format: 'stl' | 'step' | '3mf';
      /** Override the toggle independently of whether zone colors diverge. */
      enabled?: boolean;
    }) {
      const single = '#3b82f6';
      const featureColors = multiColor
        ? {
            enabled,
            body: single,
            lip: { corners: 1 as const, bands: 1 as const, cells: makeUniformLipCells('#ef4444') },
            labelTab: '#22c55e',
            base: single,
            scoop: single,
            dividers: single,
          }
        : {
            enabled,
            body: single,
            lip: { corners: 1 as const, bands: 1 as const, cells: makeUniformLipCells(single) },
            labelTab: single,
            base: single,
            scoop: single,
            dividers: single,
          };

      setupStore({
        params: {
          ...DEFAULT_BIN_PARAMS,
          base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true },
          label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
          featureColors,
        },
        exportFileNameConfig: { ...DEFAULT_EXPORT_FILE_NAME_CONFIG, format },
        ui: {
          ...DEFAULT_UI_STATE,
          exportDialogOpen: open,
          wireframeMode: false,
          designListOpen: false,
          halfGridMode: false,
        },
      });
    }

    it('switches the format to 3MF when opening on a multi-color design saved as STL', () => {
      // Pre-open state: closed dialog, STL format.
      setupMultiColorOpen({ open: false, multiColor: true, format: 'stl' });
      const { rerender } = render(<ExportDialog />);

      // Now open the dialog (mimicking the user clicking the export button).
      act(() => {
        setupMultiColorOpen({ open: true, multiColor: true, format: 'stl' });
      });
      rerender(<ExportDialog />);

      expect(useDesignerStore.getState().exportFileNameConfig.format).toBe('3mf');
    });

    it('does not change the format on open when the design is single-color', () => {
      setupMultiColorOpen({ open: false, multiColor: false, format: 'stl' });
      const { rerender } = render(<ExportDialog />);
      act(() => {
        setupMultiColorOpen({ open: true, multiColor: false, format: 'stl' });
      });
      rerender(<ExportDialog />);
      expect(useDesignerStore.getState().exportFileNameConfig.format).toBe('stl');
    });

    it('disables STL and STEP radios when the design is multi-color', () => {
      setupMultiColorOpen({ open: true, multiColor: true, format: '3mf' });
      render(<ExportDialog />);
      expect(screen.getByRole('radio', { name: 'STL' })).toHaveAttribute('aria-disabled', 'true');
      expect(screen.getByRole('radio', { name: 'STEP' })).toHaveAttribute('aria-disabled', 'true');
      expect(screen.getByRole('radio', { name: '3MF' })).not.toHaveAttribute('aria-disabled');
    });

    it('disables STL and STEP for a colored compartment with feature colors off', () => {
      setupStore({
        params: {
          ...DEFAULT_BIN_PARAMS,
          compartments: { ...DEFAULT_BIN_PARAMS.compartments, compartmentColors: ['#ef4444'] },
        },
        exportFileNameConfig: { ...DEFAULT_EXPORT_FILE_NAME_CONFIG, format: '3mf' },
        ui: { ...DEFAULT_UI_STATE, exportDialogOpen: true },
      });
      render(<ExportDialog />);
      expect(screen.getByRole('radio', { name: 'STL' })).toHaveAttribute('aria-disabled', 'true');
      expect(screen.getByRole('radio', { name: 'STEP' })).toHaveAttribute('aria-disabled', 'true');
    });

    it('keeps the filament mapping and gives no color warning for a split 3MF', () => {
      mockSplitState = { ...mockSplitState, needsSplit: true, splitPieceCount: 2 };
      setupMultiColorOpen({ open: true, multiColor: true, format: '3mf' });
      render(<ExportDialog />);
      expect(screen.getByLabelText(/split into pieces/i)).toBeChecked();
      expect(screen.getByText('Show filament mapping')).toBeInTheDocument();
      expect(screen.queryByText(/drops color data/i)).not.toBeInTheDocument();
    });

    it('does not auto-switch when multi-color is disabled on the design with diverged colors', () => {
      // Critical case: zone colors are diverged (red lip, green labelTab) but
      // featureColors.enabled is false. The toggle alone must suppress the
      // multi-color export path; underlying color data is preserved on disable.
      setupMultiColorOpen({ open: false, multiColor: true, format: 'stl', enabled: false });
      const { rerender } = render(<ExportDialog />);
      act(() => {
        setupMultiColorOpen({ open: true, multiColor: true, format: 'stl', enabled: false });
      });
      rerender(<ExportDialog />);
      expect(useDesignerStore.getState().exportFileNameConfig.format).toBe('stl');
      expect(screen.getByRole('radio', { name: 'STL' })).not.toHaveAttribute('aria-disabled');
    });
  });

  // A mesh imprint is subtracted from the tessellated mesh, so there is no BREP
  // solid for STEP to carry and `binExporter` throws outright. Offering STEP
  // anyway turned a known limitation into a failed download and an auto-filed
  // issue.
  describe('mesh imprint cutouts', () => {
    function setupImprintOpen(open: boolean, format: 'stl' | 'step' | '3mf'): void {
      setupStore({
        params: {
          ...DEFAULT_BIN_PARAMS,
          cutouts: [
            {
              id: 'c1',
              shape: 'mesh',
              meshId: 'a1',
              x: 10,
              y: 10,
              width: 10,
              depth: 10,
              cutDepth: 5,
              rotation: 0,
              cornerRadius: 0,
              label: '',
              groupId: null,
            },
          ],
          meshAssets: {
            a1: {
              name: 'spanner',
              data: 'x',
              triangleCount: 12,
              sizeMm: { x: 10, y: 10, z: 5 },
              outlines: [],
            },
          },
        },
        exportFileNameConfig: { ...DEFAULT_EXPORT_FILE_NAME_CONFIG, format },
        ui: {
          ...DEFAULT_UI_STATE,
          exportDialogOpen: open,
          wireframeMode: false,
          designListOpen: false,
          halfGridMode: false,
        },
      });
    }

    it('disables the STEP radio and leaves STL and 3MF alone', () => {
      setupImprintOpen(true, 'stl');
      render(<ExportDialog />);
      expect(screen.getByRole('radio', { name: 'STEP' })).toHaveAttribute('aria-disabled', 'true');
      expect(screen.getByRole('radio', { name: 'STL' })).not.toHaveAttribute('aria-disabled');
      expect(screen.getByRole('radio', { name: '3MF' })).not.toHaveAttribute('aria-disabled');
    });

    it('switches a design saved as STEP over to STL on open', () => {
      setupImprintOpen(false, 'step');
      const { rerender } = render(<ExportDialog />);
      act(() => setupImprintOpen(true, 'step'));
      rerender(<ExportDialog />);
      expect(useDesignerStore.getState().exportFileNameConfig.format).toBe('stl');
    });

    it('leaves STEP selectable when the only mesh cutout is hidden', () => {
      // `hidden` cutouts are not cut, so the solid is complete and STEP is
      // genuinely available — the gate has to track what gets subtracted, not
      // what is merely listed.
      setupImprintOpen(true, 'step');
      const params = useDesignerStore.getState().params;
      expect(params.cutouts).toHaveLength(1);
      act(() => {
        useDesignerStore.setState({
          params: { ...params, cutouts: [{ ...params.cutouts[0], hidden: true }] },
        });
      });
      render(<ExportDialog />);
      expect(screen.getByRole('radio', { name: 'STEP' })).not.toHaveAttribute('aria-disabled');
    });
  });

  describe('oversized bin under STEP (#3501)', () => {
    beforeEach(() => {
      mockSplitState = { ...mockSplitState, needsSplit: true, splitPieceCount: 4 };
      mockDownloadSplit.mockResolvedValue(true);
      setupStore({
        exportFileNameConfig: { ...DEFAULT_EXPORT_FILE_NAME_CONFIG, format: 'step' },
      });
    });

    it('offers the split checkbox, same as STL', () => {
      render(<ExportDialog />);
      expect(screen.getByLabelText(/split into pieces/i)).toBeInTheDocument();
      expect(screen.getByText(/exceeds your print bed/i)).toBeInTheDocument();
    });

    it('routes the download through downloadSplit, not downloadBin', async () => {
      render(<ExportDialog />);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /download split step/i }));
      });
      expect(mockDownloadSplit).toHaveBeenCalledWith(
        'step',
        expect.objectContaining({ format: 'step' }),
        expect.anything()
      );
      expect(mockDownloadBin).not.toHaveBeenCalled();
    });

    it('names the download a ZIP — a split STEP is many files', () => {
      render(<ExportDialog />);
      expect(screen.getByText(/\.zip$/)).toBeInTheDocument();
    });
  });

  describe('choosing the parts of a bin with a lid', () => {
    const withLid = {
      ...DEFAULT_BIN_PARAMS,
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
      base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true },
    };

    beforeEach(() => {
      mockDownloadBin.mockResolvedValue(true);
      mockDownloadSplit.mockResolvedValue(true);
    });

    it('offers no parts choice for a bin without a lid', () => {
      render(<ExportDialog />);
      expect(screen.queryByRole('radiogroup', { name: 'Parts to export' })).toBeNull();
    });

    it('exports the lid alone, whole even when the bin would split', async () => {
      mockSplitState = { ...mockSplitState, needsSplit: true, splitPieceCount: 4 };
      setupStore({ params: withLid });
      render(<ExportDialog />);

      fireEvent.click(screen.getByRole('radio', { name: 'Lid only' }));
      expect(screen.queryByLabelText(/split into pieces/i)).toBeNull();
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /download stl/i }));
      });

      expect(mockDownloadBin).toHaveBeenCalledWith(
        'stl',
        expect.anything(),
        'Untitled Bin',
        expect.objectContaining({ parts: 'lid', labelList: false })
      );
      expect(mockDownloadSplit).not.toHaveBeenCalled();
    });

    it('keeps the lid suffix out of the name the user edits', () => {
      setupStore({ params: withLid });
      render(<ExportDialog />);
      fireEvent.click(screen.getByRole('radio', { name: 'Lid only' }));

      expect(screen.getByText('_lid.stl')).toBeInTheDocument();
      fireEvent.click(screen.getByText('Custom'));

      const config = useDesignerStore.getState().exportFileNameConfig;
      expect(config.customName).not.toContain('_lid');
      expect(screen.getByText('_lid.stl')).toBeInTheDocument();
    });

    it('offers the cause search only for the parts whose export failed', () => {
      const trial = vi.fn<TryBuild>();
      mockFindCause = { trial, format: 'stl', split: false, parts: 'lid', smooth: false };
      setupStore({ params: withLid });
      render(<ExportDialog />);
      expect(screen.queryByText('The export of this bin failed.')).toBeNull();

      fireEvent.click(screen.getByRole('radio', { name: 'Lid only' }));
      expect(screen.getByText('The export of this bin failed.')).toBeInTheDocument();
    });

    it('leaves the lid out of a bin-only export, split or whole', async () => {
      setupStore({ params: withLid });
      const { unmount } = render(<ExportDialog />);
      fireEvent.click(screen.getByRole('radio', { name: 'Bin only' }));
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /download stl/i }));
      });
      expect(mockDownloadBin).toHaveBeenCalledWith(
        'stl',
        expect.anything(),
        'Untitled Bin',
        expect.objectContaining({ parts: 'bin' })
      );
      unmount();

      mockSplitState = { ...mockSplitState, needsSplit: true, splitPieceCount: 4 };
      setupStore({ params: withLid });
      render(<ExportDialog />);
      fireEvent.click(screen.getByRole('radio', { name: 'Bin only' }));
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /download split stl/i }));
      });
      expect(mockDownloadSplit).toHaveBeenCalledWith(
        'stl',
        expect.anything(),
        'Untitled Bin',
        'bin'
      );
    });
  });

  describe('bin that fits the bed only lying diagonally', () => {
    beforeEach(() => {
      mockSplitState = { ...mockSplitState, fitsDiagonally: true, splitPieceCount: 2 };
      mockDownloadBin.mockResolvedValue(true);
      mockDownloadSplit.mockResolvedValue(true);
      setupStore({
        exportFileNameConfig: { ...DEFAULT_EXPORT_FILE_NAME_CONFIG, format: 'stl' },
      });
    });

    it('says so and leaves the split unticked', () => {
      render(<ExportDialog />);
      expect(screen.getByText(/only when laid diagonally/i)).toBeInTheDocument();
      expect(screen.queryByText(/exceeds your print bed/i)).not.toBeInTheDocument();
      expect(screen.getByLabelText(/split into pieces/i)).not.toBeChecked();
    });

    it('exports the bin whole by default', async () => {
      render(<ExportDialog />);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /^download stl$/i }));
      });
      expect(mockDownloadBin).toHaveBeenCalled();
      expect(mockDownloadSplit).not.toHaveBeenCalled();
    });

    it('splits once the box is ticked', async () => {
      render(<ExportDialog />);
      fireEvent.click(screen.getByLabelText(/split into pieces/i));
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /download split stl/i }));
      });
      expect(mockDownloadSplit).toHaveBeenCalled();
      expect(mockDownloadBin).not.toHaveBeenCalled();
    });

    it('opens with pieces when the window opened with them, and the box still decides', async () => {
      useDesignerStore.getState().setExportDialogOpen(true, true);
      render(<ExportDialog />);
      expect(screen.getByLabelText(/split into pieces/i)).toBeChecked();

      fireEvent.click(screen.getByLabelText(/split into pieces/i));
      expect(screen.getByLabelText(/split into pieces/i)).not.toBeChecked();
      expect(useDesignerStore.getState().ui.exportSplit).toBeNull();
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /^download stl$/i }));
      });
      expect(mockDownloadBin).toHaveBeenCalled();
      expect(mockDownloadSplit).not.toHaveBeenCalled();
    });

    it("keeps the maker's own tick after the window closes", () => {
      const { unmount } = render(<ExportDialog />);
      fireEvent.click(screen.getByLabelText(/split into pieces/i));
      expect(useDesignerStore.getState().ui.exportSplitChoice).toBe(true);
      useDesignerStore.getState().setExportDialogOpen(false);
      unmount();
      useDesignerStore.getState().setExportDialogOpen(true);
      render(<ExportDialog />);
      expect(screen.getByLabelText(/split into pieces/i)).toBeChecked();
    });

    it('forgets the opening choice when the window closes', () => {
      useDesignerStore.getState().setExportDialogOpen(true, true);
      useDesignerStore.getState().setExportDialogOpen(false);
      expect(useDesignerStore.getState().ui.exportSplit).toBeNull();
      useDesignerStore.getState().setExportDialogOpen(true);
      render(<ExportDialog />);
      expect(screen.getByLabelText(/split into pieces/i)).not.toBeChecked();
    });
  });

  describe('a design that turns splitting off', () => {
    beforeEach(() => {
      mockDownloadBin.mockResolvedValue(true);
      mockDownloadSplit.mockResolvedValue(true);
      setupStore({
        params: { ...DEFAULT_BIN_PARAMS, width: 8, depth: 3, splitToFitBed: false },
        exportFileNameConfig: { ...DEFAULT_EXPORT_FILE_NAME_CONFIG, format: 'stl' },
      });
    });

    it('says the bin is larger than the bed and offers no split', () => {
      mockSplitState = { ...mockSplitState, keptWhole: true };
      render(<ExportDialog />);
      expect(
        screen.getByText('Larger than your 256 × 256 mm print bed. It exports in one piece.')
      ).toBeInTheDocument();
      expect(screen.queryByLabelText(/split into pieces/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/exceeds your print bed/i)).not.toBeInTheDocument();
    });

    it('exports the bin in one piece', async () => {
      mockSplitState = { ...mockSplitState, keptWhole: true };
      render(<ExportDialog />);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /^download stl$/i }));
      });
      expect(mockDownloadBin).toHaveBeenCalled();
      expect(mockDownloadSplit).not.toHaveBeenCalled();
    });

    it('reminds about turning a bin that fits diagonally, with no split to offer', () => {
      mockSplitState = { ...mockSplitState, fitsDiagonally: true, splitPieceCount: 2 };
      render(<ExportDialog />);
      expect(screen.getByText(/laid diagonally\. Turn it in your slicer/i)).toBeInTheDocument();
      expect(screen.queryByLabelText(/split into pieces/i)).not.toBeInTheDocument();
    });
  });

  it('reminds about turning a slanted bin, with no split to offer', () => {
    setupStore({
      params: {
        ...DEFAULT_BIN_PARAMS,
        width: 1.5,
        depth: 6,
        height: 4,
        slant: { angleDeg: 30, side: 'back' },
      },
    });
    render(<ExportDialog />);
    expect(screen.getByText(/laid diagonally\. Turn it in your slicer/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/split into pieces/i)).not.toBeInTheDocument();
  });

  describe('a design with a label list', () => {
    const LIST = Array.from({ length: 12 }, (_, i) => [`A${i}`, `B${i}`, `C${i}`]);
    const withList = (mode: 'text' | 'socket') =>
      setupStore({
        params: {
          ...DEFAULT_BIN_PARAMS,
          label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, mode },
          labelList: LIST,
        },
      });

    it('says what the list export gives and exports it', async () => {
      withList('text');
      mockDownloadBin.mockResolvedValue(true);
      render(<ExportDialog />);

      expect(screen.getByText('You get 12 bins in one ZIP file.')).toBeInTheDocument();
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /download stl/i }));
      });
      expect(mockDownloadBin).toHaveBeenCalledWith('stl', expect.anything(), 'Untitled Bin', {
        labelList: true,
      });
    });

    it('counts one bin and the plates of each line with swappable labels', () => {
      withList('socket');
      render(<ExportDialog />);
      expect(
        screen.getByText('You get 1 bin and 12 label plates in one ZIP file.')
      ).toBeInTheDocument();
    });

    it('counts every plate of a line with several labels', () => {
      withList('socket');
      useDesignerStore.getState().setCompartmentGrid(1, 3);
      render(<ExportDialog />);
      expect(
        screen.getByText('You get 1 bin and 36 label plates in one ZIP file.')
      ).toBeInTheDocument();
    });

    it('splits each bin of the list when the bin is larger than the bed', async () => {
      withList('text');
      mockSplitState = { ...mockSplitState, needsSplit: true, splitPieceCount: 2 };
      mockDownloadBin.mockResolvedValue(true);
      render(<ExportDialog />);

      expect(screen.getByLabelText(/split into pieces/i)).toBeChecked();
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /download split stl/i }));
      });
      expect(mockDownloadSplit).not.toHaveBeenCalled();
      expect(mockDownloadBin).toHaveBeenCalledWith('stl', expect.anything(), 'Untitled Bin', {
        labelList: true,
        split: true,
      });
    });

    it('exports only this bin when the list is turned off', async () => {
      withList('text');
      mockDownloadBin.mockResolvedValue(true);
      render(<ExportDialog />);

      fireEvent.click(screen.getByRole('checkbox', { name: 'Export the label list' }));
      expect(
        screen.getByText('You get this bin with the labels of the panel.')
      ).toBeInTheDocument();
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /download stl/i }));
      });
      expect(mockDownloadBin).toHaveBeenCalledWith('stl', expect.anything(), 'Untitled Bin', {
        labelList: false,
      });
    });
  });

  describe('hinge hardware', () => {
    it('quotes the pin the design needs, cut to length', () => {
      // The pin is hardware the user supplies, so it is a part of this design
      // and not a footnote — and it is the one number nobody can measure off
      // the model. Someone exporting at 11pm should not have to go and find it.
      setupStore({
        params: {
          ...DEFAULT_BIN_PARAMS,
          width: 3,
          depth: 2,
          lid: {
            ...DEFAULT_BIN_PARAMS.lid,
            enabled: true,
            attachment: 'hinge',
            hinge: { ...DEFAULT_LID_HINGE_CONFIG },
          },
        },
      });
      render(<ExportDialog />);
      expect(screen.getByText(/filament offcut, cut to/)).toBeInTheDocument();
    });

    it('says nothing about pins for a lid that is not hinged', () => {
      setupStore();
      render(<ExportDialog />);
      expect(screen.queryByText(/filament offcut/)).not.toBeInTheDocument();
    });
  });

  describe('publish nudge', () => {
    beforeEach(() => {
      localStorage.clear();
      mockShouldPromptSupport = false;
      mockDownloadBin.mockResolvedValue(true);
      mockLoadDesign.mockResolvedValue(ok({ publishedId: undefined }));
      useDesignerStore.setState({ currentDesignId: 'design-1' });
    });

    async function download() {
      const view = render(<ExportDialog />);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /download stl/i }));
      });
      return view;
    }

    it('offers to publish after a successful export', async () => {
      await download();
      expect(mockAddToast).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'Nice bin. Share it with the community?',
          action: expect.objectContaining({ label: 'Publish it' }),
        })
      );
    });

    it('opens the publish dialog from the toast action', async () => {
      await download();
      const nudge = mockAddToast.mock.calls
        .map(([toast]) => toast)
        .find((toast) => toast.action !== undefined);
      nudge.action.onClick();
      expect(mockOpenPublish).toHaveBeenCalledTimes(1);
    });

    it('offers once, ever', async () => {
      const first = await download();
      mockAddToast.mockClear();
      first.unmount();

      // The export closed the dialog; a second export reopens it.
      setupStore({ currentDesignId: 'design-1' });
      await download();
      expect(mockAddToast).not.toHaveBeenCalledWith(
        expect.objectContaining({ message: 'Nice bin. Share it with the community?' })
      );
    });

    it('stays quiet for a design that is already published', async () => {
      mockLoadDesign.mockResolvedValue(ok({ publishedId: 'Pub123456789' }));
      await download();
      expect(mockAddToast).not.toHaveBeenCalledWith(
        expect.objectContaining({ message: 'Nice bin. Share it with the community?' })
      );
    });

    it('yields to the support prompt rather than stacking two asks', async () => {
      mockShouldPromptSupport = true;
      await download();
      expect(mockAddToast).not.toHaveBeenCalledWith(
        expect.objectContaining({ message: 'Nice bin. Share it with the community?' })
      );
    });

    it('offers nothing more when the support view is closed', async () => {
      mockShouldPromptSupport = true;
      await download();
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
      });
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(mockAddToast).not.toHaveBeenCalledWith(
        expect.objectContaining({ message: 'Nice bin. Share it with the community?' })
      );
    });
  });

  describe('the offers of the success view', () => {
    const CARD = 'Planning a whole drawer? Put this bin in your layout and choose its place.';
    const PLACE = 'Place this bin in a layout';
    const SHARE = expect.objectContaining({ message: 'Nice bin. Share it with the community?' });

    beforeEach(() => {
      localStorage.clear();
      mockShouldPromptSupport = false;
      mockDownloadBin.mockResolvedValue(true);
      mockLoadDesign.mockResolvedValue(ok({ publishedId: undefined }));
      useLayoutStore.setState({ layout: createTestLayout({ bins: [] }) });
      useDesignerStore.setState({ currentDesignId: 'design-1' });
    });

    const click = async (name: string | RegExp): Promise<void> => {
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name }));
      });
    };
    const isOpen = (): boolean => useDesignerStore.getState().ui.exportDialogOpen;
    const reopen = (): void => act(() => useDesignerStore.getState().setExportDialogOpen(true));

    it('stays open with the card on a layout with no bins, and records it once', async () => {
      const { rerender } = render(<ExportDialog />);
      await click(/download stl/i);
      rerender(<ExportDialog />);

      expect(isOpen()).toBe(true);
      expect(screen.getByText(CARD)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: PLACE })).toBeInTheDocument();
      expect(screen.queryByText('Support me on Ko-fi')).toBeNull();
      expect(mockTrackEvent.mock.calls).toEqual([
        ['designer_planner_bridge', { action: 'shown', surface: 'success_view' }],
      ]);
    });

    it('closes as before on a layout with a bin', async () => {
      useLayoutStore.setState({ layout: createTestLayout({ bins: [createTestBin()] }) });
      render(<ExportDialog />);
      await click(/download stl/i);

      expect(isOpen()).toBe(false);
      expect(mockTrackEvent).not.toHaveBeenCalled();
      expect(mockAddToast).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'Export complete' })
      );
    });

    it('keeps the offer for later when the design cannot go in a layout', async () => {
      mockAddToLayout = { ...mockAddToLayout, placeable: false };
      render(<ExportDialog />);
      await click(/download stl/i);
      expect(isOpen()).toBe(false);

      mockAddToLayout = { ...mockAddToLayout, placeable: true };
      reopen();
      await click(/download stl/i);
      expect(screen.getByText(CARD)).toBeInTheDocument();
    });

    it('closes the window and places the bin under its own name', async () => {
      render(<ExportDialog />);
      await click(/download stl/i);
      await click(PLACE);

      expect(isOpen()).toBe(false);
      expect(mockAdd.mock.calls).toEqual([[{ kind: 'open' }]]);
      expect(mockTrackEvent).toHaveBeenLastCalledWith('designer_planner_bridge', {
        action: 'clicked',
        surface: 'success_view',
      });
      expect(mockAddToast).not.toHaveBeenCalledWith(SHARE);
    });

    it('gives a design with no name the suggested one', async () => {
      mockAddToLayout = { ...mockAddToLayout, needsName: true, suggestedName: '2×3 bin' };
      render(<ExportDialog />);
      await click(/download stl/i);
      await click(PLACE);

      expect(mockAdd.mock.calls).toEqual([[{ kind: 'open' }, '2×3 bin']]);
    });

    it('puts the card above the support ask when both are due', async () => {
      mockShouldPromptSupport = true;
      render(<ExportDialog />);
      await click(/download stl/i);

      const support = screen.getByText('Support me on Ko-fi');
      expect(
        screen.getByText(CARD).compareDocumentPosition(support) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();

      await click('Done');
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(mockAddToast).not.toHaveBeenCalledWith(SHARE);
    });

    it.each(['Done', 'Close dialog'])(
      'offers to share after %s, and shows no second card',
      async (closeWith) => {
        render(<ExportDialog />);
        await click(/download stl/i);
        await click(closeWith);

        expect(isOpen()).toBe(false);
        await vi.waitFor(() => expect(mockAddToast).toHaveBeenCalledWith(SHARE));

        reopen();
        await click(/download stl/i);
        expect(isOpen()).toBe(false);
        expect(mockTrackEvent).toHaveBeenCalledTimes(1);
      }
    );

    it('leaves the card out of a later support view', async () => {
      render(<ExportDialog />);
      await click(/download stl/i);
      await click('Done');

      mockShouldPromptSupport = true;
      reopen();
      await click(/download stl/i);
      expect(screen.getByText('Support me on Ko-fi')).toBeInTheDocument();
      expect(screen.queryByText(CARD)).toBeNull();
    });

    it('waits for both files of a design with label plates', async () => {
      mockPlates = [{ widthU: 1, text: 'M3' }];
      render(<ExportDialog />);

      await click(/download stl/i);
      expect(screen.queryByText(CARD)).toBeNull();
      expect(mockTrackEvent).not.toHaveBeenCalled();

      await click('Download label plates (STL)');
      expect(screen.getByText(CARD)).toBeInTheDocument();
      expect(isOpen()).toBe(true);
    });

    describe('for the ZIP of the layout', () => {
      const ALL = 'Download all 3 bins of this layout';
      const openDesign = (id: string): void => {
        setDesignOrigin({ layoutId: layoutId('drawer'), binId: binId('bin'), designId: id });
        useDesignerStore.setState({ currentDesignId: id });
      };
      const download = async (id: string): Promise<void> => {
        act(() => openDesign(id));
        reopen();
        await click(/download stl/i);
      };

      beforeEach(() => {
        resetLayoutExportOfferForTests();
        window.history.replaceState(null, '', '/designer');
        const linked = ['a', 'b', 'c'].map((id) => createTestBin({ linkedDesignId: designId(id) }));
        const layout = createTestLayout({ bins: [...linked, createTestBin()] });
        useLayoutStore.setState({ layout, activeLayoutId: layoutId('drawer') });
        render(<ExportDialog />);
      });

      it('comes after the second design, and gives way to the offer to share', async () => {
        await download('a');
        expect(isOpen()).toBe(false);
        localStorage.removeItem('gridfinity-community-publish-nudge-v1');
        mockAddToast.mockClear();
        await download('b');
        expect(screen.getByRole('button', { name: ALL })).toBeInTheDocument();
        expect(screen.queryByText('Support me on Ko-fi')).toBeNull();
        const shown = ['layout_export_offer', { action: 'shown', bins: 3 }];
        expect(mockTrackEvent.mock.calls).toEqual([shown]);
        await click('Done');
        await vi.waitFor(() => expect(mockAddToast).toHaveBeenCalledWith(SHARE));
      });

      it('counts no lid without its bin, and waits for the plates, above the support ask', async () => {
        const lid = { ...DEFAULT_BIN_PARAMS.lid, enabled: true };
        act(() => useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, lid } }));
        await download('a');
        localStorage.clear();
        reopen();
        fireEvent.click(screen.getByRole('radio', { name: 'Lid only' }));
        await download('a');
        await download('b');
        expect(isOpen()).toBe(false);
        mockShouldPromptSupport = true;
        mockPlates = [{ widthU: 1, text: 'M3' }];
        await download('a');
        fireEvent.click(screen.getByRole('radio', { name: 'Lid only' }));
        await click(/download stl/i);
        expect(screen.queryByRole('button', { name: ALL })).toBeNull();
        await click('Download label plates (STL)');
        const support = screen.getByText('Support me on Ko-fi');
        const order = screen.getByRole('button', { name: ALL }).compareDocumentPosition(support);
        expect(order).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      });

      it('counts no design that opened during a download, and opens the layout on a click', async () => {
        await download('a');
        const pending = Promise.withResolvers<boolean>();
        mockDownloadBin.mockReturnValueOnce(pending.promise);
        await download('a');
        act(() => openDesign('b'));
        await act(async () => pending.resolve(true));
        expect(isOpen()).toBe(false);
        await download('b');
        await click(ALL);
        expect(isOpen()).toBe(false);
        expect(useViewStore.getState().layoutExportFormat).toBe('stl');
        expect(mockTrackEvent.mock.lastCall?.[1]).toEqual({ action: 'clicked', bins: 3 });
      });
    });
  });
});

describe('ExportDialog — export_opened', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupStore({ ui: { ...DEFAULT_UI_STATE, exportDialogOpen: false } });
  });

  function setOpen(open: boolean): void {
    act(() => {
      useDesignerStore.setState((s) => ({ ui: { ...s.ui, exportDialogOpen: open } }));
    });
  }

  it('records export_opened each time the dialog opens', () => {
    render(<ExportDialog />);
    expect(mockTrackExportOpened).not.toHaveBeenCalled();

    setOpen(true);
    expect(mockTrackExportOpened.mock.calls).toEqual([['designer']]);

    setOpen(false);
    setOpen(true);
    expect(mockTrackExportOpened.mock.calls).toEqual([['designer'], ['designer']]);
  });

  it('records export_opened when it mounts already open', () => {
    setOpen(true);
    const { rerender } = render(<ExportDialog />);
    rerender(<ExportDialog />);

    expect(mockTrackExportOpened.mock.calls).toEqual([['designer']]);
  });
});

describe('ExportDialog — design JSON', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSplitState = {
      needsSplit: false,
      fitsDiagonally: false,
      keptWhole: false,
      splitPieceCount: 1,
    };
    setupStore();
  });

  it('offers the design JSON alongside the 3D formats', async () => {
    const { downloadDesignAsFile } = await import('@/features/bin-designer/utils/designJson');
    render(<ExportDialog />);
    const link = screen.getByRole('button', { name: 'Download design JSON' });
    fireEvent.click(link);
    expect(downloadDesignAsFile).toHaveBeenCalledTimes(1);
    // Still open: the source file is usually taken alongside a 3D export.
    expect(screen.getByText('Export')).toBeInTheDocument();
  });

  describe('keeps the chosen sizes', () => {
    beforeEach(() => {
      useDesignerStore.setState({ currentDesignId: null });
    });
    const widthTo = (): string =>
      (screen.getAllByRole('spinbutton', { name: 'To' })[0] as HTMLInputElement).value;
    const chooseWidthTo = (value: string): void => {
      fireEvent.click(screen.getByRole('radio', { name: 'Several sizes' }));
      const input = screen.getAllByRole('spinbutton', { name: 'To' })[0];
      fireEvent.focus(input);
      fireEvent.change(input, { target: { value } });
      fireEvent.keyDown(input, { key: 'Enter' });
    };

    it('through the first save of a new design', () => {
      render(<ExportDialog />);
      chooseWidthTo('5');
      act(() => {
        useDesignerStore.setState({ currentDesignId: 'first-save' });
      });
      expect(widthTo()).toBe('5');
    });

    it('for that design only, so the next new design starts from its own', () => {
      render(<ExportDialog />);
      chooseWidthTo('5');
      act(() => {
        useDesignerStore.getState().newDesign();
        setupStore();
      });
      fireEvent.click(screen.getByRole('radio', { name: 'Several sizes' }));
      expect(widthTo()).toBe('3');
    });
  });

  it('offers several sizes only for a bin', () => {
    setupStore({ itemKind: 'importedMesh' });
    render(<ExportDialog />);
    expect(screen.getByText('File name')).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Several sizes' })).not.toBeInTheDocument();
  });

  it('offers the design at several sizes, and opens again at this size', () => {
    const { unmount } = render(<ExportDialog />);
    expect(screen.getByText('File name')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Several sizes' }));
    expect(screen.getByText('Width × depth')).toBeInTheDocument();
    expect(screen.queryByText('File name')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    expect(useDesignerStore.getState().ui.exportDialogOpen).toBe(false);
    unmount();
    setupStore();
    render(<ExportDialog />);
    expect(screen.getByRole('radio', { name: 'This size' })).toHaveAttribute(
      'aria-checked',
      'true'
    );
  });

  it('opens at Several sizes with the ranges that a chat card asked for', () => {
    useDesignerStore.getState().setExportDialogOpen(false);
    render(<ExportDialog />);
    const asked = {
      width: { from: 1, to: 4, step: 1 },
      depth: { from: 2, to: 2, step: 1 },
      height: { from: 3, to: 3, step: 1 },
    };
    act(() => useDesignerStore.getState().openSizeExport(asked));
    expect(screen.getByRole('radio', { name: 'Several sizes' })).toHaveAttribute(
      'aria-checked',
      'true'
    );
    const to = within(screen.getByRole('group', { name: 'Width' })).getByRole('spinbutton', {
      name: 'To',
    });
    expect(to).toHaveValue('4');
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    expect(useDesignerStore.getState().ui.exportSizes).toBeNull();
  });
});
