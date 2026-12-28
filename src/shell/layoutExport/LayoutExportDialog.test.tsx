import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactElement } from 'react';
import { render, act, screen } from '@testing-library/react';
import { useLayoutStore } from '@/core/store/layout';
import { useViewStore } from '@/core/store/view';
import { createTestLayout, createTestBin, resetAllStores } from '@/test/testUtils';
import { binId, designId, heightUnits } from '@/core/types';
import { useLibraryStore, useToastStore } from '@/core/store';
import type { BinDesignsOutcome } from './createBinDesigns';
import type { LayoutExportOutcome, LayoutMeshFault } from '@/shell/layoutExport/useLayoutExport';
import type { ExportFileNameConfig } from '@/shared/types/bin';
import { LayoutExportDialog } from './LayoutExportDialog';

// Capture what the shared dialog is asked to render rather than asserting on
// its internals — the branch under test is which empty-state copy is chosen.
const exportDialogProps = vi.fn();
const shouldPromptSupport = vi.fn<() => boolean>();
const recordExport = vi.fn();
vi.mock('@/shared/components/ExportDialog', () => ({
  ExportDialog: (props: Record<string, unknown>) => {
    exportDialogProps(props);
    return null;
  },
  ExportSupportPrompt: () => null,
  recordExport: () => {
    recordExport();
  },
  recordExportAndShouldPromptSupport: () => shouldPromptSupport(),
}));

const labelInfos = vi.hoisted(() => ({ current: new Map<string, unknown>() }));
vi.mock('@/shared/hooks/useLabelPlateCounts', () => ({
  useLabelPlateCounts: () => labelInfos.current,
}));

const trackExportOpened = vi.hoisted(() => vi.fn());
vi.mock('@/shared/analytics/posthog', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  trackExportOpened,
}));

const exportLayout = vi.fn<() => Promise<LayoutExportOutcome>>();
const downloadAnyway = vi.fn<() => LayoutExportOutcome>();
const dismissMeshFault = vi.fn();
const meshFault = vi.hoisted(() => ({ current: null as LayoutMeshFault | null }));
vi.mock('./useLayoutExport', () => ({
  useLayoutExport: () => ({
    isExporting: false,
    exportProgress: null,
    exportLayout,
    meshFault: meshFault.current,
    downloadAnyway,
    dismissMeshFault,
  }),
}));

const createBinDesigns = vi.fn<() => Promise<BinDesignsOutcome>>();
vi.mock('./createBinDesigns', () => ({ createBinDesigns: () => createBinDesigns() }));

function lastProps(): Record<string, unknown> {
  const calls = exportDialogProps.mock.calls;
  return calls[calls.length - 1][0] as Record<string, unknown>;
}

describe('LayoutExportDialog', () => {
  beforeEach(() => {
    exportDialogProps.mockClear();
    shouldPromptSupport.mockReset();
    recordExport.mockClear();
    exportLayout.mockReset();
    trackExportOpened.mockClear();
    createBinDesigns.mockReset();
    useToastStore.setState({ toasts: [] });
    resetAllStores();
  });

  it('records one export_opened when it mounts open, not on a re-render', () => {
    useLayoutStore.setState({ layout: createTestLayout({ bins: [] }) });

    const { rerender } = render(<LayoutExportDialog open onClose={vi.fn()} />);
    rerender(<LayoutExportDialog open onClose={vi.fn()} />);

    expect(trackExportOpened.mock.calls).toEqual([['layout']]);
  });

  it('records export_opened again when it reopens', () => {
    useLayoutStore.setState({ layout: createTestLayout({ bins: [] }) });

    const { rerender } = render(<LayoutExportDialog open onClose={vi.fn()} />);
    rerender(<LayoutExportDialog open={false} onClose={vi.fn()} />);
    rerender(<LayoutExportDialog open onClose={vi.fn()} />);

    expect(trackExportOpened.mock.calls).toEqual([['layout'], ['layout']]);
  });

  it("opens with the format of Ask AI's card, and with STL otherwise", () => {
    useLayoutStore.setState({ layout: createTestLayout({ bins: [] }) });
    useViewStore.getState().setLayoutExportOpen(true, '3mf');
    const { unmount } = render(<LayoutExportDialog open onClose={vi.fn()} />);
    expect(lastProps().activeFormat).toBe('3mf');
    unmount();
    useViewStore.getState().setLayoutExportOpen(false);
    render(<LayoutExportDialog open onClose={vi.fn()} />);
    expect(lastProps().activeFormat).toBe('stl');
  });

  it('explains the linking gap when bins exist but none are linked', () => {
    useLayoutStore.setState({
      layout: createTestLayout({ bins: [createTestBin({ id: binId('unlinked') })] }),
    });

    render(<LayoutExportDialog open onClose={vi.fn()} />);

    expect(lastProps().noMeshWarning).toBe(
      "No bins here are linked to a saved design yet, so there's no geometry to export. Create the missing designs, or open a bin and choose one."
    );
    expect(lastProps().canExport).toBe(false);
  });

  // An empty layout is not a linking problem, and the previous single string
  // read as though it were — it told a user with nothing drawn to go link bins
  // that do not exist.
  it('tells an empty layout to draw a bin, not to link one', () => {
    useLayoutStore.setState({ layout: createTestLayout({ bins: [] }) });

    render(<LayoutExportDialog open onClose={vi.fn()} />);

    expect(lastProps().noMeshWarning).toBe(
      'This layout has no bins yet. Draw one on the grid to get started.'
    );
  });

  it('shows no warning and allows export once a bin is linked', () => {
    useLayoutStore.setState({
      layout: createTestLayout({
        bins: [createTestBin({ id: binId('linked'), linkedDesignId: designId('design-1') })],
      }),
    });

    render(<LayoutExportDialog open onClose={vi.fn()} />);

    expect(lastProps().noMeshWarning).toBeNull();
    expect(lastProps().canExport).toBe(true);
  });

  describe('the missing designs', () => {
    type Banner = { action?: { label: string; busy: boolean; onClick: () => Promise<void> } };
    const banner = (): Banner | null => lastProps().warningBanner as Banner | null;
    const toasts = (): string[] => useToastStore.getState().toasts.map(({ message }) => message);

    function renderBins(linked: number, unlinked: number): void {
      const bins = Array.from({ length: linked + unlinked }, (_, i) =>
        createTestBin({
          id: binId(`b${i}`),
          ...(i < linked ? { linkedDesignId: designId('d') } : {}),
        })
      );
      useLayoutStore.setState({ layout: createTestLayout({ bins }) });
      render(<LayoutExportDialog open onClose={vi.fn()} />);
    }
    const create = (): Promise<void> => act(async () => banner()?.action?.onClick());

    it('offers to create them, and says what it linked', async () => {
      createBinDesigns.mockResolvedValue({ kind: 'linked', designs: 2, bins: 3, left: 0 });
      renderBins(1, 3);
      expect(banner()?.action?.label).toBe('Create the missing designs');
      await create();
      expect(createBinDesigns).toHaveBeenCalledTimes(1);
      expect(toasts()).toEqual(['Linked the bins to 2 designs.']);
    });

    it('waits for them: no export, no close and no second run', async () => {
      let done: (outcome: BinDesignsOutcome) => void = () => {};
      createBinDesigns.mockReturnValue(new Promise((resolve) => (done = resolve)));
      renderBins(1, 1);
      let running: Promise<void> | undefined;
      act(() => {
        running = banner()?.action?.onClick();
      });
      expect(banner()?.action?.busy).toBe(true);
      expect(lastProps().canExport).toBe(false);
      await act(async () => {
        done({ kind: 'linked', designs: 1, bins: 1, left: 0 });
        await running;
      });
      expect(banner()?.action?.busy).toBe(false);
      expect(lastProps().canExport).toBe(true);
    });

    const heights = (...units: number[]): void =>
      useLayoutStore.setState({
        layout: createTestLayout({
          bins: units.map((height, i) =>
            createTestBin({ id: binId(`h${i}`), height: heightUnits(height) })
          ),
        }),
      });

    it('counts the bins that stay without one, and does not offer them again', async () => {
      createBinDesigns.mockImplementation(() => {
        heights(0.5, 0.5);
        return Promise.resolve({ kind: 'none', left: 2 });
      });
      heights(3, 0.5);
      render(<LayoutExportDialog open onClose={vi.fn()} />);
      await create();
      expect(toasts()).toEqual(['2 bins still have no design. Open each one and choose a design.']);
      expect(banner()).toMatchObject({ message: expect.stringContaining('(2 of 2)') as string });
      expect(banner()?.action).toBeUndefined();
    });

    it('offers them only while a bin can have one, as the layout is now', () => {
      heights(0.5);
      render(<LayoutExportDialog open onClose={vi.fn()} />);
      expect(banner()).not.toBeNull();
      expect(banner()?.action).toBeUndefined();
      act(() => heights(3));
      expect(banner()?.action).toBeDefined();
      act(() => heights(0.5));
      expect(banner()?.action).toBeUndefined();
    });

    it('does not offer them in a shared room, whose other members would not get them', () => {
      useLibraryStore.setState(({ library }) => ({
        library: {
          ...library,
          entries: library.entries.map((entry) =>
            entry.id === library.activeLayoutId
              ? { ...entry, cloudShare: { id: 'room', permission: 'edit' } as never }
              : entry
          ),
        },
      }));
      renderBins(0, 1);
      expect(banner()).not.toBeNull();
      expect(banner()?.action).toBeUndefined();
      expect(lastProps().noMeshWarning).toBe(
        "No bins here are linked to a saved design yet, so there's no geometry to export. Open a bin and choose a design to link it."
      );
    });

    it('says that nothing changed when they cannot be stored', async () => {
      createBinDesigns.mockResolvedValue({ kind: 'failed' });
      renderBins(0, 1);
      await create();
      expect(toasts()).toEqual([
        'Could not save the designs on this device, so nothing changed. Try again.',
      ]);
      expect(banner()?.action).toBeDefined();
      createBinDesigns.mockRejectedValue(new Error('disk'));
      await create();
      expect(toasts()).toHaveLength(2);
    });

    it('shows no banner when each bin has one', () => {
      renderBins(2, 0);
      expect(banner()).toBeNull();
    });
  });

  describe('after a download', () => {
    function renderLinked(onClose = vi.fn()) {
      useLayoutStore.setState({
        layout: createTestLayout({
          bins: [createTestBin({ id: binId('linked'), linkedDesignId: designId('design-1') })],
        }),
      });
      render(<LayoutExportDialog open onClose={onClose} />);
      return onClose;
    }

    async function download() {
      await act(async () => {
        await (lastProps().onDownload as () => Promise<void>)();
      });
    }

    it('shows the support view when the gate allows it', async () => {
      exportLayout.mockResolvedValue('delivered');
      shouldPromptSupport.mockReturnValue(true);
      const onClose = renderLinked();

      await download();

      expect(lastProps().exported).toBe(true);
      expect(lastProps().successContent).toBeTruthy();
      expect(onClose).not.toHaveBeenCalled();
    });

    it('names the file that downloaded, even if the name changes during export', async () => {
      let finish: (outcome: LayoutExportOutcome) => void = () => {};
      exportLayout.mockReturnValue(
        new Promise<LayoutExportOutcome>((resolve) => {
          finish = resolve;
        })
      );
      shouldPromptSupport.mockReturnValue(true);
      renderLinked();
      const startedAs = lastProps().fileName;

      let pending: Promise<void> = Promise.resolve();
      act(() => {
        pending = (lastProps().onDownload as () => Promise<void>)();
      });
      act(() => {
        (lastProps().onFileNameConfigChange as (c: unknown) => void)({
          style: 'custom',
          customName: 'renamed',
          format: 'stl',
        });
      });
      await act(async () => {
        finish('delivered');
        await pending;
      });

      expect(lastProps().fileName).toBe('renamed.zip');
      const prompt = lastProps().successContent as ReactElement<{ fileName: string }>;
      expect(prompt.props.fileName).toBe(startedAs);
    });

    it('closes as before when the gate declines', async () => {
      exportLayout.mockResolvedValue('delivered');
      shouldPromptSupport.mockReturnValue(false);
      const onClose = renderLinked();

      await download();

      expect(lastProps().exported).toBe(false);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('counts an export that left bins out, and closes with no support ask', async () => {
      exportLayout.mockResolvedValue('binsLeftOut');
      shouldPromptSupport.mockReturnValue(true);
      const onClose = renderLinked();

      await download();

      expect(recordExport).toHaveBeenCalledTimes(1);
      expect(shouldPromptSupport).not.toHaveBeenCalled();
      expect(lastProps().exported).toBe(false);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('neither counts nor closes a failed export', async () => {
      exportLayout.mockResolvedValue('failed');
      const onClose = renderLinked();

      await download();

      expect(shouldPromptSupport).not.toHaveBeenCalled();
      expect(recordExport).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
    });

    describe('when the mesh of a bin has a fault', () => {
      afterEach(() => {
        meshFault.current = null;
      });

      it('stays open and neither counts the export', async () => {
        exportLayout.mockResolvedValue('meshFault');
        const onClose = renderLinked();

        await download();

        expect(recordExport).not.toHaveBeenCalled();
        expect(onClose).not.toHaveBeenCalled();
      });

      async function heldAfterDownload(names: string): Promise<void> {
        exportLayout.mockImplementation(async (...args: unknown[]) => {
          meshFault.current = { format: 'stl', names, config: args[2] as ExportFileNameConfig };
          return 'meshFault';
        });
        await download();
      }

      it('names the designs, and Download anyway finishes the export', async () => {
        downloadAnyway.mockReturnValue('delivered');
        shouldPromptSupport.mockReturnValue(false);
        const onClose = renderLinked();
        await heldAfterDownload('Box, Tray');

        const banner = lastProps().warningBanner as {
          message: string;
          action: { label: string; onClick: () => void };
        };
        expect(banner.message).toContain('Box, Tray');
        expect(banner.message).toContain('has a fault');
        expect(banner.action.label).toBe('Download anyway');
        act(() => banner.action.onClick());

        expect(downloadAnyway).toHaveBeenCalledOnce();
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(dismissMeshFault).toHaveBeenCalled();
      });

      it('says nothing about a ZIP of another name', async () => {
        renderLinked();
        await heldAfterDownload('Box');
        expect(lastProps().warningBanner).not.toBeNull();

        act(() => {
          (lastProps().onFileNameConfigChange as (c: ExportFileNameConfig) => void)({
            style: 'custom',
            customName: 'renamed',
            format: 'stl',
          });
        });

        expect(lastProps().warningBanner).toBeNull();
      });
    });
  });

  describe('label sheets option', () => {
    const plated = {
      plateSet: { perBin: 2, widthsU: [1, 1] },
      tabsWithoutText: false,
      blankCaptionTakesBinLabel: false,
    };
    const option = { name: 'One design per label sheet' };

    function renderExtras(platedIds: readonly string[]): void {
      labelInfos.current = new Map(platedIds.map((id) => [id, plated]));
      useLayoutStore.setState({
        layout: createTestLayout({
          bins: ['a', 'b'].map((id) =>
            createTestBin({ id: binId(id), linkedDesignId: designId(id) })
          ),
        }),
      });
      render(<LayoutExportDialog open onClose={vi.fn()} />);
      render(lastProps().extras as ReactElement);
    }

    afterEach(() => {
      labelInfos.current = new Map();
    });

    it('shows when two designs make label plates', () => {
      renderExtras(['a', 'b']);
      expect(screen.getByRole('checkbox', option)).toBeInTheDocument();
    });

    it('stays hidden when one design makes label plates', () => {
      renderExtras(['a']);
      expect(screen.queryByRole('checkbox', option)).not.toBeInTheDocument();
    });
  });
});
