import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { ok } from '@/core/result';
import { designId, gridUnits } from '@/core/types';
import type { Bin } from '@/core/types';
import { useLayoutStore } from '@/core/store/layout';
import { layoutCommands } from '@/test/layoutCommands';
import { createTestLayout, createTestBin, resetAllStores } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';

const h = vi.hoisted(() => ({
  bridge: {
    exportBin: vi.fn(),
    exportCombined: vi.fn(),
    exportSplitBin: vi.fn(),
    exportItem: vi.fn(),
    exportLabelPlates: vi.fn(),
  },
  triggerDownload: vi.fn(),
  trackEvent: vi.fn(),
  trackToolConverted: vi.fn(),
  buildBaseplateExportPieces: vi.fn(),
  loadDesign: vi.fn(),
  buildLayoutProjectFile: vi.fn(),
  bridgeAcquire: vi.fn(),
  bridgeRelease: vi.fn(),
  poolAcquire: vi.fn(),
  poolRelease: vi.fn(),
}));

vi.mock('@/shared/generation/bridge', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  bridgeManager: { acquire: h.bridgeAcquire, release: h.bridgeRelease },
  workerPoolManager: { acquire: h.poolAcquire, release: h.poolRelease },
}));
vi.mock('@/shared/generation/exportUtils', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  triggerDownload: h.triggerDownload,
}));
vi.mock('@/shared/analytics/posthog', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  trackEvent: h.trackEvent,
  trackToolConverted: h.trackToolConverted,
}));
vi.mock('@/shared/analytics/posthog/eventsErrors', { spy: true });
// Mock the defining module, not the feature barrel: useLayoutExport deep-imports
// it so the barrel does not drag the 3D stack onto first paint.
vi.mock('@/features/baseplate/utils/buildBaseplateExportPieces', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  buildBaseplateExportPieces: h.buildBaseplateExportPieces,
}));
vi.mock('@/features/bin-designer', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  loadDesign: h.loadDesign,
}));

vi.mock('@/shared/generation/buildProjectFile', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  buildLayoutProjectFile: h.buildLayoutProjectFile,
}));

import { useLayoutExport } from './useLayoutExport';
import { BaseplateBedOverageError } from '@/features/baseplate/utils/buildBaseplateExportPieces';
import { WorkerRequestError } from '@/features/generation/bridge/bridgeTypes';
import { useToastStore } from '@/core/store/toast';
import { captureException } from '@/shared/analytics/posthog/eventsErrors';
import { TooManyColorsError } from '@/shared/generation/export';
import type { ThreeMFObject } from '@/shared/generation/export';
import en from '@/i18n/locales/en';
import { boxStl } from '@/test/meshFixtures';

function design(id: string, name: string, params: Partial<typeof DEFAULT_BIN_PARAMS> = {}) {
  return ok({
    id: designId(id),
    name,
    params: { ...DEFAULT_BIN_PARAMS, width: 1, depth: 1, height: 6, ...params },
    thumbnail: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    exportFileNameConfig: null,
  });
}

beforeEach(() => {
  resetAllStores();
  vi.clearAllMocks();
  h.bridge.exportBin.mockResolvedValue({ data: new ArrayBuffer(8), fileName: 'x', format: 'stl' });
  h.buildBaseplateExportPieces.mockResolvedValue({
    pieces: [{ data: new ArrayBuffer(8), label: '' }],
    guideText: '',
    baseNameNoExt: 'plate',
    extension: '.stl',
  });
  h.loadDesign.mockImplementation((id: string) =>
    Promise.resolve(design(id, id === 'd2' ? 'Tray' : 'Box'))
  );
  h.bridge.exportCombined.mockResolvedValue({
    pieces: [{ data: new ArrayBuffer(8), label: 'bin' }],
    format: 'stl',
  });
  h.bridge.exportSplitBin.mockResolvedValue({
    pieces: [
      { data: new ArrayBuffer(8), label: 'A1', col: 0, row: 0 },
      { data: new ArrayBuffer(8), label: 'B1', col: 1, row: 0 },
    ],
  });
  h.bridgeAcquire.mockResolvedValue(h.bridge);
  h.poolAcquire.mockResolvedValue({ isDestroyed: false, size: 1 });

  const bins: Bin[] = [
    createTestBin({ linkedDesignId: designId('d1') }),
    { ...createTestBin({ x: gridUnits(1) }), x: gridUnits(1), linkedDesignId: designId('d1') },
    { ...createTestBin({ x: gridUnits(2) }), x: gridUnits(2), linkedDesignId: designId('d2') },
  ];
  useLayoutStore.setState({ layout: createTestLayout({ name: 'My Drawer', bins }) });
});

const CONFIG = { style: 'descriptive', customName: '', format: 'stl' } as const;

describe('useLayoutExport', () => {
  it('exports unique linked designs + baseplate as one ZIP and tracks it', async () => {
    const { result } = renderHook(() => useLayoutExport());

    const outcome = await result.current.exportLayout('stl', 'my-zip', CONFIG);

    expect(outcome).toBe('delivered');
    // Two unique designs (d1 deduped, d2) → two bin exports.
    expect(h.bridge.exportBin).toHaveBeenCalledTimes(2);
    expect(h.buildBaseplateExportPieces).toHaveBeenCalledTimes(1);
    expect(h.triggerDownload).toHaveBeenCalledWith(expect.any(Blob), 'my-zip.zip');
    expect(h.trackEvent).toHaveBeenCalledWith('ui.layoutExported', {
      format: 'zip',
      fileFormat: 'stl',
    });
    expect(h.bridgeRelease).toHaveBeenCalledTimes(1);
    expect(h.poolRelease).toHaveBeenCalledTimes(1);
  });

  it('exports lid/divider companion parts via the combined flow', async () => {
    // Single slotted design → removable dividers → combined export path.
    h.loadDesign.mockImplementation((id: string) =>
      Promise.resolve(design(id, 'Slotted', { style: 'slotted' }))
    );
    h.bridge.exportCombined.mockResolvedValue({
      pieces: [
        { data: new ArrayBuffer(8), label: 'bin' },
        { data: new ArrayBuffer(8), label: 'divider-horizontal' },
      ],
      format: 'stl',
    });
    useLayoutStore.setState({
      layout: createTestLayout({
        name: 'L',
        bins: [createTestBin({ linkedDesignId: designId('d1') })],
      }),
    });
    const { result } = renderHook(() => useLayoutExport());

    const outcome = await result.current.exportLayout('stl', 'z', CONFIG);

    expect(outcome).toBe('delivered');
    // Companion designs go through exportCombined, not the single-bin path.
    expect(h.bridge.exportCombined).toHaveBeenCalledTimes(1);
    expect(h.bridge.exportBin).not.toHaveBeenCalled();
    expect(h.triggerDownload).toHaveBeenCalledWith(expect.any(Blob), 'z.zip');
  });

  it('returns false without exporting when there are no linked bins', async () => {
    useLayoutStore.setState({ layout: createTestLayout({ name: 'Empty', bins: [] }) });
    const { result } = renderHook(() => useLayoutExport());

    const outcome = await result.current.exportLayout('stl', 'empty', CONFIG);

    expect(outcome).toBe('failed');
    expect(h.triggerDownload).not.toHaveBeenCalled();
    expect(h.buildBaseplateExportPieces).not.toHaveBeenCalled();
    // Bridge was never acquired, so it must not be released.
    expect(h.bridgeRelease).not.toHaveBeenCalled();
  });

  it('still ships a baseplate-only ZIP when every linked design fails to load', async () => {
    h.loadDesign.mockResolvedValue({ ok: false, error: { kind: 'storage' } });
    const { result } = renderHook(() => useLayoutExport());

    const outcome = await result.current.exportLayout('stl', 'z', CONFIG);

    expect(outcome).toBe('delivered');
    expect(h.bridge.exportBin).not.toHaveBeenCalled();
    expect(h.triggerDownload).toHaveBeenCalledWith(expect.any(Blob), 'z.zip');
  });

  it('still ships bins when the baseplate phase fails, and releases resources', async () => {
    h.buildBaseplateExportPieces.mockRejectedValue(new Error('degenerate drawer'));
    const { result } = renderHook(() => useLayoutExport());

    const outcome = await result.current.exportLayout('stl', 'z', CONFIG);

    expect(outcome).toBe('delivered');
    expect(h.bridge.exportBin).toHaveBeenCalledTimes(2);
    expect(h.triggerDownload).toHaveBeenCalledWith(expect.any(Blob), 'z.zip');
    expect(h.bridgeRelease).toHaveBeenCalledTimes(1);
    expect(h.poolRelease).toHaveBeenCalledTimes(1);
  });

  // This path calls the builder directly, so an over-bed custom split
  // must drop the baseplate here rather than ship pieces the slicer refuses —
  // and say which pieces, since the generic notice gives the user nothing to act on.
  it('drops the baseplate and names the pieces when a custom split exceeds the bed', async () => {
    const { addToast } = useToastStore.getState();
    const toasts: string[] = [];
    useToastStore.setState({
      addToast: ((message: string, ...rest: unknown[]) => {
        toasts.push(message);
        return (addToast as (...a: unknown[]) => unknown)(message, ...rest);
      }) as typeof addToast,
    });
    h.buildBaseplateExportPieces.mockRejectedValue(new BaseplateBedOverageError(['A1', 'B2']));
    const { result } = renderHook(() => useLayoutExport());

    const outcome = await result.current.exportLayout('stl', 'z', CONFIG);

    expect(outcome).toBe('delivered');
    expect(h.triggerDownload).toHaveBeenCalledWith(expect.any(Blob), 'z.zip');
    // Asserting the interpolated text, not the key: this suite resolves real
    // en.ts strings, so it also pins that the labels reach the user.
    expect(toasts).toEqual([expect.stringContaining("A1, B2 won't fit the print bed")]);
  });

  const HOLDER = {
    ...design('d1', 'Holder').value,
    params: undefined,
    kind: 'assembly',
    envelope: {
      width: 2,
      depth: 2,
      gridUnitMm: 42,
      heightUnitMm: 7,
      attachment: { magnetHoles: false, screwHoles: false },
      featureColors: DEFAULT_BIN_PARAMS.featureColors,
    },
    structure: {
      kind: 'assembly',
      schemaVersion: 1,
      base: { floorThickness: 2 },
      mirrorAxis: 'x',
      parts: [],
    },
  };

  describe('when the engine crashes twice on a bin', () => {
    const crash = new WorkerRequestError('Geometry kernel crashed', 'KERNEL_CRASHED');
    const LEFT_OUT = 'Left out of the ZIP because the 3D engine crashed:';
    const shown = () =>
      useToastStore.getState().toasts.map(({ type, message, duration }) => ({
        type,
        message,
        stays: duration === 0,
      }));

    it('names its design until the user closes the message, and delivers the rest', async () => {
      h.bridge.exportBin.mockRejectedValueOnce(crash).mockRejectedValueOnce(crash);
      const { result } = renderHook(() => useLayoutExport());

      expect(await result.current.exportLayout('stl', 'z', CONFIG)).toBe('binsLeftOut');

      expect(h.triggerDownload).toHaveBeenCalledWith(expect.any(Blob), 'z.zip');
      expect(shown()).toEqual([
        { type: 'error', message: `${LEFT_OUT} Box.`, stays: true },
        { type: 'success', message: 'Layout exported.', stays: false },
      ]);
    });

    it('does not say that the designs did not load when only the baseplate ships', async () => {
      h.bridge.exportBin.mockRejectedValue(crash);
      const { result } = renderHook(() => useLayoutExport());

      expect(await result.current.exportLayout('stl', 'z', CONFIG)).toBe('binsLeftOut');

      expect(shown().map(({ message }) => message)).toEqual([
        `${LEFT_OUT} Box, Tray.`,
        'Exported the baseplate only.',
      ]);
    });

    it('gives the size of designs that share a name', async () => {
      h.bridge.exportBin.mockRejectedValue(crash);
      const bins = ['d1', 'd2', 'd3'].map((id, i) =>
        createTestBin({ x: gridUnits(3 * i), linkedDesignId: designId(id) })
      );
      useLayoutStore.setState({ layout: createTestLayout({ name: 'L', bins }) });
      h.loadDesign.mockImplementation((id: string) =>
        Promise.resolve(
          id === 'd3' ? design(id, 'Box') : design(id, 'Tray', { width: id === 'd1' ? 2 : 3 })
        )
      );
      const { result } = renderHook(() => useLayoutExport());

      await result.current.exportLayout('stl', 'z', CONFIG);

      expect(shown()[0].message).toBe(`${LEFT_OUT} Tray (2×1×6), Tray (3×1×6), Box.`);
    });

    it('gives the size also when the other design of that name is in the ZIP', async () => {
      h.bridge.exportBin.mockRejectedValueOnce(crash).mockRejectedValueOnce(crash);
      h.loadDesign.mockImplementation((id: string) =>
        Promise.resolve(design(id, 'Tray', { width: id === 'd1' ? 2 : 3 }))
      );
      const { result } = renderHook(() => useLayoutExport());

      await result.current.exportLayout('stl', 'z', CONFIG);

      expect(shown()[0].message).toBe(`${LEFT_OUT} Tray (2×1×6).`);
    });

    it('names five designs at most', async () => {
      h.bridge.exportBin.mockRejectedValue(crash);
      const ids = ['d1', 'd2', 'd3', 'd4', 'd5', 'd6'];
      const bins = ids.map((id, i) =>
        createTestBin({ x: gridUnits(i), linkedDesignId: designId(id) })
      );
      useLayoutStore.setState({ layout: createTestLayout({ name: 'L', bins }) });
      h.loadDesign.mockImplementation((id: string) => Promise.resolve(design(id, `Box ${id}`)));
      const { result } = renderHook(() => useLayoutExport());

      await result.current.exportLayout('stl', 'z', CONFIG);

      expect(shown()[0].message).toBe(
        `${LEFT_OUT} Box d1, Box d2, Box d3, Box d4, Box d5, +1 more.`
      );
    });

    it('does not talk about a ZIP when there is none', async () => {
      h.bridge.exportBin.mockRejectedValue(crash);
      h.buildBaseplateExportPieces.mockRejectedValue(crash);
      const { result } = renderHook(() => useLayoutExport());

      expect(await result.current.exportLayout('stl', 'z', CONFIG)).toBe('failed');

      expect(h.triggerDownload).not.toHaveBeenCalled();
      expect(shown().map(({ message }) => message)).toEqual([
        'Nothing could be exported because the 3D engine crashed.',
      ]);
    });

    it('says so also when it crashed on a holder and the baseplate', async () => {
      h.loadDesign.mockResolvedValue(ok(HOLDER));
      h.bridge.exportItem.mockRejectedValue(crash);
      h.buildBaseplateExportPieces.mockRejectedValue(crash);
      const { result } = renderHook(() => useLayoutExport());

      expect(await result.current.exportLayout('stl', 'z', CONFIG)).toBe('failed');

      expect(shown().map(({ message }) => message)).toEqual([
        'Nothing could be exported because the 3D engine crashed.',
      ]);
    });

    it('takes the message away when the next export starts', async () => {
      h.bridge.exportBin.mockRejectedValueOnce(crash).mockRejectedValueOnce(crash);
      const { result } = renderHook(() => useLayoutExport());
      await result.current.exportLayout('stl', 'z', CONFIG);

      expect(await result.current.exportLayout('stl', 'z', CONFIG)).toBe('delivered');

      expect(shown().map(({ message }) => message)).toEqual([
        'Layout exported.',
        'Layout exported.',
      ]);
    });
  });

  it('does not say that the designs did not load when a holder failed to export', async () => {
    h.loadDesign.mockResolvedValue(ok(HOLDER));
    h.bridge.exportItem.mockRejectedValue(new Error('no solid'));
    const { result } = renderHook(() => useLayoutExport());

    expect(await result.current.exportLayout('stl', 'z', CONFIG)).toBe('delivered');

    expect(useToastStore.getState().toasts.map(({ message }) => message)).toEqual([
      '2 holder designs failed to export and were left out of the archive.',
      'Exported the baseplate only.',
    ]);
  });

  describe('the report of files that failed', () => {
    const reports = () => vi.mocked(captureException).mock.calls;
    const messages = () => useToastStore.getState().toasts.map(({ message }) => message);
    const context = { source: 'layout_export', export_format: 'stl' };
    const exportNow = (): Promise<string> => {
      const { result } = renderHook(() => useLayoutExport());
      return act(() => result.current.exportLayout('stl', 'z', CONFIG));
    };

    const failTwoOfThreeHolders = (first: Error, second: Error): void => {
      const ids = ['d1', 'd2', 'd3'];
      const bins = ids.map((id, i) =>
        createTestBin({ x: gridUnits(2 * i), linkedDesignId: designId(id) })
      );
      useLayoutStore.setState({ layout: createTestLayout({ name: 'L', bins }) });
      h.loadDesign.mockImplementation(async (id: string) => ok({ ...HOLDER, id: designId(id) }));
      h.bridge.exportItem
        .mockResolvedValue({ data: new ArrayBuffer(8), fileName: 'x', format: 'stl' })
        .mockRejectedValueOnce(first)
        .mockRejectedValueOnce(second);
    };

    it('gives the first error once, with the number of files', async () => {
      const first = new Error('no solid');
      failTwoOfThreeHolders(first, new Error('no wire'));

      expect(await exportNow()).toBe('delivered');

      expect(reports()).toEqual([[first, { ...context, failed_count: 2 }]]);
      expect(messages()).toEqual([
        '2 holder designs failed to export and were left out of the archive.',
        'Layout exported.',
      ]);
    });

    it.each(['before', 'after'])(
      'leaves out a file that a newer export replaced %s the real failure',
      async (order) => {
        const failure = new Error('no wire');
        const replaced = new Error('Export superseded');
        if (order === 'before') failTwoOfThreeHolders(replaced, failure);
        else failTwoOfThreeHolders(failure, replaced);

        expect(await exportNow()).toBe('delivered');

        expect(reports()).toEqual([[failure, { ...context, failed_count: 1 }]]);
      }
    );

    it('counts a crashed bin and the baseplate when nothing comes out', async () => {
      const crash = new WorkerRequestError('Geometry kernel crashed', 'KERNEL_CRASHED');
      h.bridge.exportBin.mockRejectedValue(crash);
      h.buildBaseplateExportPieces.mockRejectedValue(new Error('degenerate drawer'));

      expect(await exportNow()).toBe('failed');

      expect(reports()).toEqual([[crash, { ...context, failed_count: 3 }]]);
    });

    it('gives the error that stopped the export, with the same message as before', async () => {
      const failure = new WorkerRequestError('no wire', 'BREP_BOOLEAN_FAILED');
      h.bridge.exportBin.mockRejectedValue(failure);

      expect(await exportNow()).toBe('failed');

      expect(reports()).toEqual([[failure, context]]);
      expect(messages()).toEqual(['no wire']);
    });

    it('gives an engine that does not start its own source', async () => {
      const failure = new Error('wasm load failed');
      h.bridgeAcquire.mockRejectedValue(failure);

      expect(await exportNow()).toBe('failed');

      expect(reports()).toEqual([[failure, { ...context, source: 'layout_export_engine_start' }]]);
      expect(messages()).toHaveLength(1);
    });

    it.each<[string, () => void, string]>([
      ['when every file came out', () => undefined, 'delivered'],
      [
        'when a newer export replaced this one',
        () => h.bridge.exportBin.mockRejectedValue(new Error('Export superseded')),
        'failed',
      ],
      [
        'for a baseplate that the person has to split again',
        () => h.buildBaseplateExportPieces.mockRejectedValue(new BaseplateBedOverageError(['A1'])),
        'delivered',
      ],
      [
        'for the warning about a fault in a mesh',
        () => h.bridge.exportBin.mockResolvedValue({ data: boxStl({ open: true }), format: 'stl' }),
        'meshFault',
      ],
    ])('gives none %s', async (_name, prepare, outcome) => {
      prepare();
      expect(await exportNow()).toBe(outcome);
      expect(reports()).toEqual([]);
    });
  });

  describe('when the 3MF project file fails', () => {
    const COLOR_LIMIT =
      'One project holds up to 16 colors. Use fewer colors, or export the layout as STL.';
    const context = { source: 'layout_export', export_format: '3mf', failed_count: 1 };
    const broken = new Error('no plate');
    const crash = new WorkerRequestError('Geometry kernel crashed', 'KERNEL_CRASHED');

    const failWith = async (error: Error): Promise<void> => {
      h.buildLayoutProjectFile.mockRejectedValue(error);
      const { result } = renderHook(() => useLayoutExport());
      const outcome = await act(() =>
        result.current.exportLayout('3mf', 'z', { ...CONFIG, format: '3mf' })
      );
      expect(outcome).toBe('failed');
    };

    beforeEach(() => {
      h.bridge.exportBin.mockResolvedValue({ data: boxStl(), fileName: 'x', format: 'stl' });
    });

    it.each<[string, Error, string, unknown[]]>([
      ['the color limit', new TooManyColorsError('18 colors'), COLOR_LIMIT, []],
      ['another failure', broken, 'no plate', [[broken, context]]],
    ])('downloads nothing and gives one message for %s', async (_name, error, message, reports) => {
      await failWith(error);

      expect(useToastStore.getState().toasts).toEqual([
        expect.objectContaining({ type: 'error', message }),
      ]);
      expect(h.triggerDownload).not.toHaveBeenCalled();
      expect(h.trackEvent).not.toHaveBeenCalledWith('ui.layoutExported', expect.anything());
      expect(h.trackToolConverted).not.toHaveBeenCalled();
      expect(vi.mocked(captureException).mock.calls).toEqual(reports);
    });

    it.each<[string, () => void]>([
      ['the project file', () => h.buildLayoutProjectFile.mockRejectedValue('no reason')],
      ['the export', () => h.loadDesign.mockRejectedValue('no reason')],
    ])('takes the message from the translations when %s fails with no Error', async (_, fail) => {
      fail();
      const { result } = renderHook(() => useLayoutExport());
      await act(() => result.current.exportLayout('3mf', 'z', { ...CONFIG, format: '3mf' }));

      expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual([
        en['layoutExport.failed'],
      ]);
    });

    it('still reports a bin that crashed before the color limit', async () => {
      h.bridge.exportBin.mockRejectedValueOnce(crash).mockRejectedValueOnce(crash);

      await failWith(new TooManyColorsError('18 colors'));

      expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual([COLOR_LIMIT]);
      expect(vi.mocked(captureException).mock.calls).toEqual([[crash, context]]);
    });
  });

  describe('when the floor text of a bin finds no room', () => {
    const shown = () =>
      useToastStore
        .getState()
        .toasts.map(({ type, message, duration }) => [type, message, duration === 0]);
    const labelled = (...labels: string[]) => {
      const bins = labels.map((label, i) =>
        createTestBin({ x: gridUnits(i), linkedDesignId: designId('d1'), label })
      );
      useLayoutStore.setState({ layout: createTestLayout({ name: 'L', bins }) });
      const surfaceText = { floorText: 'Own', floorTextFromBin: true } as const;
      h.loadDesign.mockImplementation(async (id: string) => design(id, 'Box', { surfaceText }));
    };
    const file = { data: new ArrayBuffer(8), fileName: 'x', format: 'stl' };
    const exported = async (): Promise<string> => {
      const { result } = renderHook(() => useLayoutExport());
      return act(() => result.current.exportLayout('stl', 'z', CONFIG));
    };

    it('names the bins until the user closes the message, and the export is a success', async () => {
      labelled('Screws', 'Washers');
      h.bridge.exportBin.mockResolvedValue({ ...file, floorTextOmitted: true });

      expect(await exported()).toBe('delivered');

      expect(shown()).toEqual([
        ['info', 'No room for the floor text in: Screws, Washers. It is left out.', true],
        ['success', 'Layout exported.', false],
      ]);
    });

    it('says it in one message with a bin that crashed', async () => {
      labelled('Screws', 'Washers');
      const crash = new WorkerRequestError('crashed', 'KERNEL_CRASHED');
      h.bridge.exportBin
        .mockResolvedValueOnce({ ...file, floorTextOmitted: true })
        .mockRejectedValue(crash);

      expect(await exported()).toBe('binsLeftOut');

      expect(shown()[0]).toEqual([
        'error',
        'Left out of the ZIP because the 3D engine crashed: Box. ' +
          'No room for the floor text in: Screws. It is left out.',
        true,
      ]);
    });

    it('names five bins at most', async () => {
      labelled('A', 'B', 'C', 'D', 'E', 'F', 'G');
      h.bridge.exportBin.mockResolvedValue({ ...file, floorTextOmitted: true });
      await exported();
      expect(shown()[0][1]).toBe(
        'No room for the floor text in: A, B, C, D, E, +2 more. It is left out.'
      );
    });

    it('says nothing when every text fits', async () => {
      labelled('Screws', 'Washers');
      await exported();
      expect(shown()).toEqual([['success', 'Layout exported.', false]]);
    });
  });

  it('says in one message what is not in the ZIP, beside two others that stay', async () => {
    h.loadDesign.mockImplementation((id: string) =>
      Promise.resolve(id === 'd2' ? ok({ ...HOLDER, id: designId('d2') }) : design(id, 'Box'))
    );
    h.bridge.exportItem.mockRejectedValue(new Error('no solid'));
    h.bridge.exportBin.mockRejectedValue(new WorkerRequestError('crashed', 'KERNEL_CRASHED'));
    const action = { label: 'Reload', onClick: vi.fn() };
    for (const message of ['Update ready', 'Layout not saved']) {
      useToastStore.getState().addToast({ message, type: 'info', duration: 0, action });
    }
    const { result } = renderHook(() => useLayoutExport());

    await result.current.exportLayout('stl', 'z', CONFIG);

    const messages = useToastStore.getState().toasts.map(({ message }) => message);
    expect(messages).toEqual([
      'Update ready',
      'Layout not saved',
      '1 holder design failed to export and was left out of the archive. ' +
        'Left out of the ZIP because the 3D engine crashed: Box.',
      'Exported the baseplate only.',
    ]);
  });

  describe('when a label sheet fails', () => {
    const LABELS_LEFT_OUT = 'The label plates failed to export and were left out of the archive.';
    const label = {
      ...DEFAULT_BIN_PARAMS.label,
      enabled: true,
      mode: 'socket',
      depth: 14,
    } as const;
    const messages = () =>
      useToastStore.getState().toasts.map(({ message, duration }) => [message, duration === 0]);

    beforeEach(() => {
      h.bridge.exportLabelPlates.mockRejectedValueOnce(new Error('no glyph'));
    });

    it('says that the label plates are not in the file, until the user closes it', async () => {
      h.loadDesign.mockImplementation(async (id: string) => design(id, 'Box', { label }));
      const { result } = renderHook(() => useLayoutExport());

      expect(await act(() => result.current.exportLayout('stl', 'z', CONFIG))).toBe('delivered');

      expect(h.triggerDownload).toHaveBeenCalledWith(expect.any(Blob), 'z.zip');
      expect(messages()).toEqual([
        [LABELS_LEFT_OUT, true],
        ['Layout exported.', false],
      ]);
    });

    it('says it in one message with the holders that failed', async () => {
      h.loadDesign.mockImplementation(async (id: string) =>
        id === 'd2' ? ok({ ...HOLDER, id: designId('d2') }) : design(id, 'Box', { label })
      );
      h.bridge.exportItem.mockRejectedValueOnce(new Error('no solid'));
      const { result } = renderHook(() => useLayoutExport());

      await act(() => result.current.exportLayout('stl', 'z', CONFIG));

      expect(messages()[0]).toEqual([
        `1 holder design failed to export and was left out of the archive. ${LABELS_LEFT_OUT}`,
        true,
      ]);
    });
  });

  it('splits an oversized bin under STEP and asks the worker for STEP pieces (#3501)', async () => {
    // 11 units × 42mm overruns the 256mm bed, so this design takes the split
    // route. Before the planner refused to cut under STEP and shipped one
    // un-printable file instead.
    h.loadDesign.mockImplementation((id: string) =>
      Promise.resolve(design(id, 'Wide', { width: 11 }))
    );
    useLayoutStore.setState({
      layout: createTestLayout({
        name: 'L',
        bins: [createTestBin({ linkedDesignId: designId('d1') })],
      }),
    });
    const { result } = renderHook(() => useLayoutExport());

    const outcome = await result.current.exportLayout('step', 'z', {
      ...CONFIG,
      format: 'step',
    });

    expect(outcome).toBe('delivered');
    expect(h.bridge.exportSplitBin).toHaveBeenCalledWith(
      expect.any(Object),
      expect.any(Array),
      expect.any(Array),
      expect.objectContaining({ format: 'step' })
    );
    // The whole-bin route must not also run — that is the un-cut file.
    expect(h.bridge.exportBin).not.toHaveBeenCalled();
  });

  it('exports an oversized bin whole when its design turns splitting off', async () => {
    h.loadDesign.mockImplementation((id: string) =>
      Promise.resolve(design(id, 'Wide', { width: 11, splitToFitBed: false }))
    );
    useLayoutStore.setState({
      layout: createTestLayout({
        name: 'L',
        bins: [createTestBin({ linkedDesignId: designId('d1') })],
      }),
    });
    const { result } = renderHook(() => useLayoutExport());

    const outcome = await result.current.exportLayout('stl', 'z', CONFIG);

    expect(outcome).toBe('delivered');
    expect(h.bridge.exportSplitBin).not.toHaveBeenCalled();
    expect(h.bridge.exportBin).toHaveBeenCalledTimes(1);
    expect(h.bridge.exportBin).toHaveBeenCalledWith(
      expect.objectContaining({ width: 11, splitToFitBed: false }),
      'stl'
    );
  });

  it('keeps the colors of a body-only multi-color bin in the 3MF project (#4696)', async () => {
    h.loadDesign.mockImplementation((id: string) =>
      Promise.resolve(
        design(id, 'Colored', {
          featureColors: {
            ...DEFAULT_BIN_PARAMS.featureColors,
            enabled: true,
            body: '#3b82f6',
            base: '#22c55e',
          },
        })
      )
    );
    h.bridge.exportBin.mockResolvedValue({
      data: boxStl(),
      fileName: 'x',
      format: 'stl',
      faceGroups: [{ tag: 0, start: 0, count: 1 }],
    });
    h.buildLayoutProjectFile.mockResolvedValue(null);
    useLayoutStore.setState({
      layout: createTestLayout({
        name: 'L',
        bins: [createTestBin({ linkedDesignId: designId('d1') })],
      }),
    });
    const { result } = renderHook(() => useLayoutExport());

    const outcome = await result.current.exportLayout('3mf', 'z', { ...CONFIG, format: '3mf' });

    expect(outcome).toBe('delivered');
    expect(h.bridge.exportBin).toHaveBeenCalledTimes(1);
    expect(h.bridge.exportCombined).not.toHaveBeenCalled();
    const parts = h.buildLayoutProjectFile.mock.calls[0][0] as ThreeMFObject[];
    const bin = parts.find((p) => p.name.startsWith('Colored'));
    expect(bin?.colorConfig).toBeDefined();
  });

  it('keeps the colors of every split piece of a multi-color bin in the 3MF project', async () => {
    h.loadDesign.mockImplementation((id: string) =>
      Promise.resolve(
        design(id, 'Wide', {
          width: 11,
          featureColors: {
            ...DEFAULT_BIN_PARAMS.featureColors,
            enabled: true,
            body: '#3b82f6',
            base: '#22c55e',
          },
        })
      )
    );
    const socket = [{ tag: 3, start: 0, count: 3 }];
    h.bridge.exportSplitBin.mockResolvedValue({
      pieces: [
        { data: boxStl(), label: 'A1', col: 1, row: 1, faceGroups: socket },
        { data: boxStl(), label: 'B1', col: 2, row: 1, faceGroups: socket },
      ],
    });
    h.buildLayoutProjectFile.mockResolvedValue(null);
    useLayoutStore.setState({
      layout: createTestLayout({
        name: 'L',
        bins: [createTestBin({ linkedDesignId: designId('d1') })],
      }),
    });
    const { result } = renderHook(() => useLayoutExport());

    const outcome = await result.current.exportLayout('3mf', 'z', { ...CONFIG, format: '3mf' });

    expect(outcome).toBe('delivered');
    const parts = h.buildLayoutProjectFile.mock.calls[0][0] as ThreeMFObject[];
    const pieces = parts.filter((p) => / - (A1|B1)$/.test(p.name ?? ''));
    expect(pieces).toHaveLength(2);
    for (const piece of pieces) expect(piece.colorConfig).toBeDefined();
  });

  it('reports engine-not-ready and does not release when the bridge fails to acquire', async () => {
    h.bridgeAcquire.mockRejectedValue(new Error('wasm load failed'));
    const { result } = renderHook(() => useLayoutExport());

    const outcome = await result.current.exportLayout('stl', 'z', CONFIG);

    expect(outcome).toBe('failed');
    expect(h.bridgeRelease).not.toHaveBeenCalled();
    expect(h.poolRelease).not.toHaveBeenCalled();
    expect(h.triggerDownload).not.toHaveBeenCalled();
  });

  it('holds back the ZIP, names each design with a fault, and downloads it when accepted', async () => {
    h.loadDesign.mockImplementation((id: string) =>
      Promise.resolve(design(id, id, { width: id === 'd2' ? 2 : 1 }))
    );
    h.bridge.exportBin.mockImplementation(async ({ width }: { width: number }) => ({
      data: boxStl({ open: width !== 2 }),
      fileName: 'x',
      format: 'stl',
    }));
    const bins = ['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7'].map((id, i) =>
      createTestBin({ x: gridUnits(i), linkedDesignId: designId(id) })
    );
    useLayoutStore.setState({ layout: createTestLayout({ name: 'L', bins }) });
    const { result } = renderHook(() => useLayoutExport());
    const download = (acceptFaults?: boolean) =>
      act(() => result.current.exportLayout('stl', 'z', CONFIG, acceptFaults));

    expect(await download()).toBe('meshFault');
    expect(result.current.faultyDesigns).toBe('d1, d3, d4, d5, d6, d7');
    expect(h.triggerDownload).not.toHaveBeenCalled();
    expect(useToastStore.getState().toasts).toEqual([]);

    expect(await download(true)).toBe('delivered');
    expect(result.current.faultyDesigns).toBeNull();
    expect(h.triggerDownload).toHaveBeenCalledTimes(1);

    expect(await download()).toBe('meshFault');
    act(() => useLayoutStore.setState({ layout: createTestLayout({ name: 'L', bins }) }));
    expect(result.current.faultyDesigns).toBeNull();
  });

  describe('when only the print bed changes after the warning', () => {
    const faultIn = (...faulty: number[]) =>
      h.bridge.exportBin.mockImplementation(async ({ width }: { width: number }) => ({
        data: boxStl({ open: faulty.includes(width) }),
        format: 'stl',
      }));

    async function warnThenPickPrinter() {
      h.loadDesign.mockImplementation(async (id: string) =>
        design(id, id, { width: id === 'd2' ? 2 : 1 })
      );
      faultIn(1);
      const { result } = renderHook(() => useLayoutExport());
      const download = (accept: boolean) =>
        act(() => result.current.exportLayout('stl', 'z', CONFIG, accept));
      expect(await download(false)).toBe('meshFault');
      act(() => layoutCommands.setPrintBedSize(180, 180));
      expect(useLayoutStore.getState().layout.printBedSize).toBe(180);
      return { result, download };
    }

    it('keeps the warning, and downloads the faults that it named', async () => {
      const { result, download } = await warnThenPickPrinter();
      expect(result.current.faultyDesigns).toBe('d1');
      expect(await download(true)).toBe('delivered');
    });

    it('stops at a fault that the warning did not name', async () => {
      const { result, download } = await warnThenPickPrinter();
      faultIn(1, 2);
      expect(await download(true)).toBe('meshFault');
      expect(result.current.faultyDesigns).toBe('d1, d2');
      expect(await download(true)).toBe('delivered');
    });
  });

  it('names the designs in a message when the layout changed during the export', async () => {
    h.bridge.exportBin.mockImplementation(async () => {
      useLayoutStore.setState(({ layout }) => ({ layout: { ...layout } }));
      return { data: boxStl({ open: true }), fileName: 'x', format: 'stl' };
    });
    const { result } = renderHook(() => useLayoutExport());

    expect(await act(() => result.current.exportLayout('stl', 'z', CONFIG))).toBe('meshFault');
    expect(result.current.faultyDesigns).toBeNull();
    expect(useToastStore.getState().toasts).toEqual([
      expect.objectContaining({ message: expect.stringMatching(/has a fault.*: Box, Tray\. /) }),
    ]);
  });

  describe('a sheet of label plates with a fault', () => {
    beforeEach(() => {
      const label = {
        ...DEFAULT_BIN_PARAMS.label,
        enabled: true,
        mode: 'socket',
        depth: 14,
      } as const;
      h.loadDesign.mockImplementation(async (id: string) => design(id, 'Box', { label }));
      h.bridge.exportBin.mockResolvedValue({ data: boxStl(), format: 'stl' });
      h.bridge.exportLabelPlates.mockResolvedValue({ data: boxStl({ open: true }), format: 'stl' });
    });

    it('holds back the ZIP until accepted', async () => {
      const { result } = renderHook(() => useLayoutExport());
      const download = (accept: boolean) =>
        act(() => result.current.exportLayout('stl', 'z', CONFIG, accept));

      expect(await download(false)).toBe('meshFault');
      expect(result.current).toMatchObject({ faultyPlates: true, faultyDesigns: null });
      expect(h.triggerDownload).not.toHaveBeenCalled();
      expect(useToastStore.getState().toasts).toEqual([]);

      expect(await download(true)).toBe('delivered');
      expect(result.current.faultyPlates).toBe(false);
      expect(h.triggerDownload).toHaveBeenCalledTimes(1);
    });

    it('gives a message when the layout changed during the export', async () => {
      h.bridge.exportLabelPlates.mockImplementation(async () => {
        useLayoutStore.setState(({ layout }) => ({ layout: { ...layout } }));
        return { data: boxStl({ open: true }), format: 'stl' };
      });
      const { result } = renderHook(() => useLayoutExport());
      await act(() => result.current.exportLayout('stl', 'z', CONFIG));
      expect(result.current.faultyPlates).toBe(false);
      expect(useToastStore.getState().toasts).toEqual([
        expect.objectContaining({ message: expect.stringMatching(/^The shape of a label plate/) }),
      ]);
    });
  });

  it('tests a design that changed after the warning', async () => {
    h.bridge.exportBin.mockResolvedValue({ data: boxStl({ open: true }), format: 'stl' });
    const { result } = renderHook(() => useLayoutExport());
    const download = (accept: boolean) =>
      act(() => result.current.exportLayout('stl', 'z', CONFIG, accept));
    expect(await download(false)).toBe('meshFault');

    h.loadDesign.mockImplementation(async (id: string) =>
      ok({ ...design(id, `New ${id}`).value, updatedAt: '2026-01-02T00:00:00Z' })
    );
    expect(await download(true)).toBe('meshFault');
    expect(result.current.faultyDesigns).toBe('New d1, New d2');
    expect(await download(true)).toBe('delivered');
  });
});
