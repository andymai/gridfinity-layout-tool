import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { useLayoutStore } from '@/core/store';
import { binId, designId, gridUnits, mm } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { ok, err } from '@/core/result';
import type { StorageError } from '@/core/result';
import { useLabelPlateCounts, clearLabelPlateCountCache } from '@/shared/hooks/useLabelPlateCounts';
import { loadCaptionFit } from '@/shared/utils/placedCaptionFit';
import type { CaptionFit } from '@/shared/utils/placedCaptionFit';
import { useCustomBins } from '@/features/bin-designer/hooks/useCustomBins';
import { loadDesign } from '@/features/bin-designer/storage/DesignerStorage';
import type { CustomBinRef } from '@/features/bin-designer/store/customBinRegistry';
import type { BinParams, SavedDesign } from '@/features/bin-designer/types';

vi.mock('@/features/bin-designer/storage/DesignerStorage', () => ({ loadDesign: vi.fn() }));
vi.mock('@/features/bin-designer/hooks/useCustomBins', () => ({ useCustomBins: vi.fn(() => []) }));

vi.mock('@/shared/utils/placedCaptionFit', () => ({
  loadCaptionFit: vi.fn(() => Promise.resolve(null)),
}));

const mockLoadDesign = vi.mocked(loadDesign);
const mockLoadCaptionFit = vi.mocked(loadCaptionFit);
const mockUseCustomBins = vi.mocked(useCustomBins);

const D1 = designId('design-1');
const BIN = createTestBin().id;

function makeRegistryRef(overrides: Partial<CustomBinRef> = {}): CustomBinRef {
  return {
    id: D1,
    name: 'Socket Design',
    width: 3,
    depth: 2,
    height: 6,
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeSocketDesign(params: Partial<Record<string, unknown>> = {}): SavedDesign {
  return {
    id: D1,
    name: 'Socket Design',
    params: {
      ...DEFAULT_BIN_PARAMS,
      // An interior of 102 × 81mm.
      width: 2.5,
      depth: 2,
      label: { enabled: true, mode: 'socket', depth: 12 },
      compartments: { cols: 1, rows: 1, cells: [0], thickness: 1.2 },
      // A gridded bin, so no shadow-board sockets to plan. Present because
      // the plate plan reads it: `migrateParams` fills it on every real load.
      cutouts: [],
      ...params,
    } as unknown as BinParams,
    thumbnail: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    exportFileNameConfig: null,
  };
}

describe('useLabelPlateCounts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAllStores();
    clearLabelPlateCountCache();
    mockUseCustomBins.mockReturnValue([]);
  });

  it('returns an empty map when no bins are linked', () => {
    const { result } = renderHook(() => useLabelPlateCounts([createTestBin()]));

    expect(result.current.size).toBe(0);
    expect(mockLoadDesign).not.toHaveBeenCalled();
  });

  it('resolves the plate set for a socket-mode design', async () => {
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockResolvedValue(ok(makeSocketDesign()));

    const bins = [createTestBin({ linkedDesignId: D1 })];
    const { result } = renderHook(() => useLabelPlateCounts(bins));

    // Single full-width compartment on a 102mm interior: a 2U socket
    // (80.3mm outer) fits, a 3U (122.3mm) does not.
    await waitFor(() =>
      expect(result.current.get(BIN)?.plateSet).toEqual({ perBin: 1, widthsU: [2] })
    );
  });

  it('loads a design again after a failed load', async () => {
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockRejectedValueOnce(new Error('offline'));
    mockLoadDesign.mockResolvedValue(ok(makeSocketDesign()));
    const bin = createTestBin({ linkedDesignId: D1 });
    const { result } = renderHook(() => useLabelPlateCounts([bin]));
    await waitFor(() => expect(result.current.get(BIN)?.plateSet?.perBin).toBe(1));
  });

  it('counts no plates for a design that is larger than the designer allows', async () => {
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockResolvedValue(ok(makeSocketDesign({ width: 51 })));
    const bins = [createTestBin({ linkedDesignId: D1 })];
    const { result } = renderHook(() => useLabelPlateCounts(bins));
    await waitFor(() => expect(result.current.has(BIN)).toBe(true));
    expect(result.current.get(BIN)?.plateSet).toBeNull();
  });

  it('counts one plate per socketed compartment', async () => {
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockResolvedValue(
      ok(makeSocketDesign({ compartments: { cols: 2, rows: 1, cells: [0, 1], thickness: 1.2 } }))
    );

    const bins = [createTestBin({ linkedDesignId: D1 })];
    const { result } = renderHook(() => useLabelPlateCounts(bins));

    await waitFor(() =>
      expect(result.current.get(BIN)?.plateSet).toEqual({ perBin: 2, widthsU: [1, 1] })
    );
  });

  // The print list quoted one plate per compartment while the worker
  // cut a socket on each of the compartment's two walls.
  it('counts a plate per edge when tabs sit on both edges', async () => {
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockResolvedValue(
      ok(
        makeSocketDesign({
          label: { enabled: true, mode: 'socket', depth: 12, edges: 'both' },
          compartments: { cols: 2, rows: 1, cells: [0, 1], thickness: 1.2 },
        })
      )
    );

    const bins = [createTestBin({ linkedDesignId: D1 })];
    const { result } = renderHook(() => useLabelPlateCounts(bins));

    await waitFor(() =>
      expect(result.current.get(BIN)?.plateSet).toEqual({ perBin: 4, widthsU: [1, 1, 1, 1] })
    );
  });

  it("plans the plates for the sockets that each bin has in the layout's units", async () => {
    mockUseCustomBins.mockReturnValue([makeRegistryRef({ width: 2, depth: 1 })]);
    mockLoadDesign.mockResolvedValue(ok(makeSocketDesign({ width: 2, depth: 1 })));
    const asDesigned = createTestBin({
      id: binId('as-designed'),
      width: gridUnits(2),
      linkedDesignId: D1,
    });
    const turned = createTestBin({
      id: binId('turned'),
      depth: gridUnits(2),
      linkedDesignId: D1,
    });
    const bins = [asDesigned, turned];
    useLayoutStore.setState({
      layout: createTestLayout({ gridUnitMm: mm(42), gridUnitMmY: mm(70), bins }),
    });

    const { result } = renderHook(() => useLabelPlateCounts(bins));

    await waitFor(() => expect(result.current.size).toBe(2));
    expect(result.current.get(asDesigned.id)?.plateSet?.widthsU).toEqual([2]);
    expect(result.current.get(turned.id)?.plateSet?.widthsU).toEqual([3]);
  });

  it('plans the plates for the interior that a bin has where it stands', async () => {
    mockUseCustomBins.mockReturnValue([makeRegistryRef({ width: 1, depth: 1 })]);
    mockLoadDesign.mockResolvedValue(ok(makeSocketDesign({ width: 1, depth: 1 })));
    const overhang = { left: 4, right: 4, front: 0, back: 0, enabled: true };
    const plain = createTestBin({ id: binId('plain'), linkedDesignId: D1 });
    const extended = createTestBin({ id: binId('extended'), linkedDesignId: D1, overhang });
    const bins = [plain, extended];
    useLayoutStore.setState({ layout: createTestLayout({ gridUnitMm: mm(35), bins }) });

    const { result } = renderHook(() => useLabelPlateCounts(bins));

    await waitFor(() => expect(result.current.size).toBe(2));
    expect(result.current.get(plain.id)?.plateSet).toBeNull();
    expect(result.current.get(extended.id)?.plateSet?.widthsU).toEqual([1]);
  });

  it('reports a load that began for units the layout has gone back to', async () => {
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    const loads: ((result: Awaited<ReturnType<typeof loadDesign>>) => void)[] = [];
    mockLoadDesign.mockImplementation(() => new Promise((resolve) => loads.push(resolve)));
    const bins = [createTestBin({ linkedDesignId: D1 })];
    const setPitch = (pitch: number): void =>
      act(() =>
        useLayoutStore.setState({ layout: createTestLayout({ gridUnitMm: mm(pitch), bins }) })
      );
    setPitch(42);
    const { result } = renderHook(() => useLabelPlateCounts(bins));
    setPitch(50);
    setPitch(42);

    await act(async () => loads[0](ok(makeSocketDesign())));

    expect(result.current.get(BIN)?.plateSet?.widthsU).toEqual([2]);
  });

  it('omits text-mode designs', async () => {
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockResolvedValue(
      ok(makeSocketDesign({ label: { enabled: true, mode: 'text', depth: 12 } }))
    );

    const bins = [createTestBin({ linkedDesignId: D1 })];
    const { result } = renderHook(() => useLabelPlateCounts(bins));

    await waitFor(() => expect(mockLoadDesign).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.get(BIN)?.plateSet ?? null).toBeNull());
  });

  it("counts no plates for a bin that the layout's units make too small to build", async () => {
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockResolvedValue(ok(makeSocketDesign()));
    useLayoutStore.setState({ layout: createTestLayout({ heightUnitMm: mm(1) }) });

    const bins = [createTestBin({ linkedDesignId: D1 })];
    const { result } = renderHook(() => useLabelPlateCounts(bins));

    await waitFor(() => expect(result.current.get(BIN)).toBeDefined());
    expect(result.current.get(BIN)).toMatchObject({ plateSet: null, tabsWithoutText: false });
  });

  it('omits designs that fail to load', async () => {
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockResolvedValue(
      err({ type: 'storage', reason: 'not-found', message: 'gone' } as unknown as StorageError)
    );

    const bins = [createTestBin({ linkedDesignId: D1 })];
    const { result } = renderHook(() => useLabelPlateCounts(bins));

    await waitFor(() => expect(mockLoadDesign).toHaveBeenCalledTimes(1));
    expect(result.current.get(BIN)?.plateSet ?? null).toBeNull();
  });

  it('serves repeat renders from the cache', async () => {
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockResolvedValue(ok(makeSocketDesign()));

    const bins = [createTestBin({ linkedDesignId: D1 })];
    const first = renderHook(() => useLabelPlateCounts(bins));
    await waitFor(() => expect(first.result.current.size).toBe(1));
    first.unmount();

    const second = renderHook(() => useLabelPlateCounts(bins));
    expect(second.result.current.size).toBe(1);
    expect(mockLoadDesign).toHaveBeenCalledTimes(1);
  });

  it('reloads when the design updatedAt changes', async () => {
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockResolvedValue(ok(makeSocketDesign()));

    const bins = [createTestBin({ linkedDesignId: D1 })];
    const { result } = renderHook(() => useLabelPlateCounts(bins));
    await waitFor(() => expect(result.current.size).toBe(1));

    mockUseCustomBins.mockReturnValue([makeRegistryRef({ updatedAt: '2026-02-01T00:00:00.000Z' })]);
    const second = renderHook(() => useLabelPlateCounts(bins));
    await waitFor(() => expect(second.result.current.size).toBe(1));
    expect(mockLoadDesign).toHaveBeenCalledTimes(2);
  });

  it('flags a design whose label tabs carry no text at all', async () => {
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockResolvedValue(ok(makeSocketDesign()));

    const { result } = renderHook(() =>
      useLabelPlateCounts([createTestBin({ linkedDesignId: D1 })])
    );

    // Every tab in the row prints blank — worth knowing before the spool goes
    // in. Design-level, not a per-tab count: counting individual blanks needs
    // the worker's tab plan, and a guess would over-report.
    await waitFor(() => expect(result.current.get(BIN)?.tabsWithoutText).toBe(true));
  });

  it('does not flag a design that has text on a tab', async () => {
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockResolvedValue(
      ok(
        makeSocketDesign({
          compartments: { cols: 1, rows: 1, cells: [0], thickness: 1.2, compartmentTexts: ['M3'] },
        })
      )
    );

    const { result } = renderHook(() =>
      useLabelPlateCounts([createTestBin({ linkedDesignId: D1 })])
    );

    await waitFor(() => expect(result.current.get(BIN)?.tabsWithoutText).toBe(false));
  });

  it('flags a span design whose rows are blank despite stale compartment captions', async () => {
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockResolvedValue(
      ok(
        makeSocketDesign({
          label: { enabled: true, mode: 'socket', depth: 12, span: true },
          compartments: { cols: 1, rows: 1, cells: [0], thickness: 1.2, compartmentTexts: ['M3'] },
        })
      )
    );

    const { result } = renderHook(() =>
      useLabelPlateCounts([createTestBin({ linkedDesignId: D1 })])
    );

    // Span mode prints `label.rowTexts`, so the leftover compartment caption
    // never reaches a tab. Reading both arrays would call this design labelled.
    await waitFor(() => expect(result.current.get(BIN)?.tabsWithoutText).toBe(true));
  });

  it('does not flag a span design that has row text', async () => {
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockResolvedValue(
      ok(
        makeSocketDesign({
          label: { enabled: true, mode: 'socket', depth: 12, span: true, rowTexts: ['DRILL BITS'] },
        })
      )
    );

    const { result } = renderHook(() =>
      useLabelPlateCounts([createTestBin({ linkedDesignId: D1 })])
    );

    await waitFor(() => expect(result.current.get(BIN)?.tabsWithoutText).toBe(false));
  });

  describe('with compartments too narrow for a plate', () => {
    // Four columns across the mocked interior are each narrower than a 1U
    // socket, so every row takes one full-width plate captioned from rowTexts.
    const narrow = { cols: 4, rows: 2, cells: [0, 1, 2, 3, 4, 5, 6, 7], thickness: 1.2 };

    it('reads the row captions the plates print', async () => {
      mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
      mockLoadDesign.mockResolvedValue(
        ok(
          makeSocketDesign({
            label: { enabled: true, mode: 'socket', depth: 12, rowTexts: ['DRILL BITS'] },
            compartments: narrow,
          })
        )
      );

      const { result } = renderHook(() =>
        useLabelPlateCounts([createTestBin({ linkedDesignId: D1 })])
      );

      await waitFor(() => expect(result.current.get(BIN)?.tabsWithoutText).toBe(false));
    });

    it('flags blank plates despite a caption on a row that gets no tab', async () => {
      // Column 0 runs through both rows, so row 0's back edge has no wall to
      // hang a shelf from and its caption never prints.
      mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
      mockLoadDesign.mockResolvedValue(
        ok(
          makeSocketDesign({
            label: { enabled: true, mode: 'socket', depth: 12, rowTexts: ['STALE', ''] },
            compartments: { ...narrow, cells: [0, 1, 2, 3, 0, 4, 5, 6] },
          })
        )
      );

      const { result } = renderHook(() =>
        useLabelPlateCounts([createTestBin({ linkedDesignId: D1 })])
      );

      await waitFor(() => expect(result.current.get(BIN)?.plateSet?.perBin).toBe(1));
      expect(result.current.get(BIN)?.tabsWithoutText).toBe(true);
    });

    it('flags blank rows despite compartment captions', async () => {
      mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
      mockLoadDesign.mockResolvedValue(
        ok(
          makeSocketDesign({
            compartments: { ...narrow, compartmentTexts: ['M3', 'M4'] },
          })
        )
      );

      const { result } = renderHook(() =>
        useLabelPlateCounts([createTestBin({ linkedDesignId: D1 })])
      );

      await waitFor(() => expect(result.current.get(BIN)?.tabsWithoutText).toBe(true));
    });
  });

  describe('a blank single caption', () => {
    it('takes each bin label in a single-compartment design', async () => {
      mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
      mockLoadDesign.mockResolvedValue(ok(makeSocketDesign()));

      const { result } = renderHook(() =>
        useLabelPlateCounts([createTestBin({ linkedDesignId: D1, label: 'Screws' })])
      );

      await waitFor(() => expect(result.current.get(BIN)?.blankCaptionTakesBinLabel).toBe(true));
      expect(result.current.get(BIN)?.tabsWithoutText).toBe(true);
    });

    it('does not when the design has its own caption', async () => {
      mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
      mockLoadDesign.mockResolvedValue(
        ok(
          makeSocketDesign({
            compartments: {
              cols: 1,
              rows: 1,
              cells: [0],
              thickness: 1.2,
              compartmentTexts: ['M3'],
            },
          })
        )
      );

      const { result } = renderHook(() =>
        useLabelPlateCounts([createTestBin({ linkedDesignId: D1, label: 'Screws' })])
      );

      await waitFor(() => expect(result.current.get(BIN)?.blankCaptionTakesBinLabel).toBe(false));
    });

    it('does not for a design with several compartments', async () => {
      mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
      mockLoadDesign.mockResolvedValue(
        ok(makeSocketDesign({ compartments: { cols: 2, rows: 1, cells: [0, 1], thickness: 1.2 } }))
      );

      const { result } = renderHook(() =>
        useLabelPlateCounts([createTestBin({ linkedDesignId: D1, label: 'Screws' })])
      );

      await waitFor(() => expect(result.current.get(BIN)?.plateSet?.perBin).toBe(2));
      expect(result.current.get(BIN)?.blankCaptionTakesBinLabel).toBe(false);
    });
  });

  describe('the fit of a bin label', () => {
    const labelled = [createTestBin({ linkedDesignId: D1, label: 'Screws' })];

    beforeEach(() => {
      mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
      mockLoadDesign.mockResolvedValue(ok(makeSocketDesign()));
    });

    it('comes after the plate counts, which do not wait for the font', async () => {
      let finish: (fits: CaptionFit) => void = () => undefined;
      mockLoadCaptionFit.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
      const { result } = renderHook(() => useLabelPlateCounts(labelled));

      await waitFor(() => expect(result.current.get(BIN)?.plateSet?.perBin).toBe(1));
      expect(result.current.get(BIN)?.binLabelFits).toBeUndefined();

      await act(async () => finish(() => false));
      expect(result.current.get(BIN)?.binLabelFits?.('Screws')).toBe(false);
    });

    it('is loaded again after a font failed to load', async () => {
      mockLoadCaptionFit.mockRejectedValueOnce(new Error('offline'));
      const first = renderHook(() => useLabelPlateCounts(labelled));
      await waitFor(() => expect(first.result.current.get(BIN)?.plateSet?.perBin).toBe(1));
      first.unmount();

      mockLoadCaptionFit.mockResolvedValueOnce(() => false);
      const second = renderHook(() => useLabelPlateCounts(labelled));
      await waitFor(() =>
        expect(second.result.current.get(BIN)?.binLabelFits?.('Screws')).toBe(false)
      );
    });

    it('is not loaded for a bin without a label', async () => {
      const { result } = renderHook(() =>
        useLabelPlateCounts([createTestBin({ linkedDesignId: D1, label: '' })])
      );

      await waitFor(() => expect(result.current.get(BIN)?.plateSet?.perBin).toBe(1));
      expect(mockLoadCaptionFit).not.toHaveBeenCalled();
    });
  });

  it('does not flag a design with no label tabs at all', async () => {
    mockUseCustomBins.mockReturnValue([makeRegistryRef()]);
    mockLoadDesign.mockResolvedValue(
      ok(makeSocketDesign({ label: { enabled: false, mode: 'socket', depth: 12 } }))
    );

    const { result } = renderHook(() =>
      useLabelPlateCounts([createTestBin({ linkedDesignId: D1 })])
    );

    await waitFor(() => expect(result.current.get(BIN)?.tabsWithoutText).toBe(false));
  });
});
