import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactElement } from 'react';
import { render, act, cleanup, screen } from '@testing-library/react';
import type { RenderResult } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { useLayoutStore } from '@/core/store/layout';
import { useViewStore } from '@/core/store/view';
import { storePickedPrinter } from '@/shared/components/PrinterPresetSelect/usePickedPrinter';
import { createTestLayout, createTestBin, resetAllStores } from '@/test/testUtils';
import { binId, designId, gridUnits, heightUnits, mm } from '@/core/types';
import type { Layout } from '@/core/types';
import { useLibraryStore, useToastStore } from '@/core/store';
import type { BinDesignsOutcome } from './createBinDesigns';
import type { LayoutExportOutcome } from './useLayoutExport';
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

const exportLayout = vi.fn<(...args: unknown[]) => Promise<LayoutExportOutcome>>();
const faultyDesigns = vi.hoisted(() => ({ current: null as string | null }));
const faultyPlates = vi.hoisted(() => ({ current: false }));
const exporting = vi.hoisted(() => ({ current: false }));
vi.mock('./useLayoutExport', () => ({
  useLayoutExport: () => ({
    isExporting: exporting.current,
    exportProgress: null,
    faultyDesigns: faultyDesigns.current,
    faultyPlates: faultyPlates.current,
    exportLayout,
  }),
}));

const createBinDesigns = vi.fn<() => Promise<BinDesignsOutcome>>();
vi.mock('./createBinDesigns', () => ({ createBinDesigns: () => createBinDesigns() }));

function lastProps(): Record<string, unknown> {
  const calls = exportDialogProps.mock.calls;
  return calls[calls.length - 1][0] as Record<string, unknown>;
}

type Offer = { label: string; busy: boolean; onClick: () => Promise<void> };
type Notice = { message: string; actions?: Offer[] };
const notice = (): Notice | null => lastProps().notReady as Notice | null;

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

    expect(notice()?.message).toBe(
      'Your bins have no design to print yet. Create the missing designs, or open a bin and choose one.'
    );
    expect(lastProps().warningBanner).toBeNull();
    expect(lastProps().canExport).toBe(false);
  });

  // An empty layout is not a linking problem, and the previous single string
  // read as though it were — it told a user with nothing drawn to go link bins
  // that do not exist.
  it('tells an empty layout to draw a bin, not to link one', () => {
    useLayoutStore.setState({ layout: createTestLayout({ bins: [] }) });

    render(<LayoutExportDialog open onClose={vi.fn()} />);

    expect(notice()).toEqual({
      message: 'This layout has no bins yet. Draw one on the grid to get started.',
    });
  });

  it('shows no warning and allows export once a bin is linked', () => {
    useLayoutStore.setState({
      layout: createTestLayout({
        bins: [createTestBin({ id: binId('linked'), linkedDesignId: designId('design-1') })],
      }),
    });

    render(<LayoutExportDialog open onClose={vi.fn()} />);

    expect(notice()).toBeNull();
    expect(lastProps().canExport).toBe(true);
  });

  describe('the missing designs', () => {
    type Banner = { message: string; action?: Offer };
    const banner = (): Banner | null => lastProps().warningBanner as Banner | null;
    /** The offer sits in the banner beside bins that export, and in the notice when none do. */
    const offer = (): Offer | undefined => banner()?.action ?? notice()?.actions?.[0];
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
    const create = (): Promise<void> => act(async () => offer()?.onClick());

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
      expect(notice()?.message).toBe(
        "No bins here are linked to a saved design yet, so there's no geometry to export. Open a bin and choose a design to link it."
      );
      expect(offer()).toBeUndefined();
    });

    it('offers them only while a bin can have one, as the layout is now', () => {
      heights(0.5);
      render(<LayoutExportDialog open onClose={vi.fn()} />);
      expect(notice()).not.toBeNull();
      expect(offer()).toBeUndefined();
      act(() => heights(3));
      expect(offer()).toBeDefined();
      act(() => heights(0.5));
      expect(offer()).toBeUndefined();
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
      expect(offer()).toBeUndefined();
      expect(notice()?.message).toBe(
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
      expect(offer()).toBeDefined();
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
  });

  it('warns of a mesh fault, stays open, and accepts it only on Download anyway', async () => {
    faultyDesigns.current = 'Box, Tray';
    exportLayout.mockResolvedValue('meshFault');
    const onClose = vi.fn();
    render(<LayoutExportDialog open onClose={onClose} />);
    render(lastProps().extras as ReactElement);
    faultyDesigns.current = null;
    expect(screen.getByText(/has a fault.*: Box, Tray\. /)).toBeInTheDocument();

    const clickDownload = lastProps().onDownload as (event: unknown) => Promise<void>;
    await act(() => clickDownload({ type: 'click' }));
    expect(exportLayout.mock.lastCall?.[3]).toBe(false);

    await act(async () => screen.getByRole('button', { name: 'Download anyway' }).click());
    expect(exportLayout.mock.lastCall?.[3]).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
    expect(shouldPromptSupport).not.toHaveBeenCalled();
  });

  it('warns of a fault in the label plates, with one button for all files', async () => {
    faultyPlates.current = true;
    exportLayout.mockResolvedValue('delivered');
    render(<LayoutExportDialog open onClose={vi.fn()} />);
    render(lastProps().extras as ReactElement);
    faultyPlates.current = false;
    expect(screen.getByRole('alert')).toHaveTextContent(/^The shape of a label plate has a fault/);

    await act(async () => screen.getByRole('button', { name: 'Download anyway' }).click());
    expect(exportLayout.mock.lastCall?.[3]).toBe(true);
  });

  it('hides the warning of a mesh fault for STEP, which has no mesh', () => {
    faultyDesigns.current = 'Box';
    render(<LayoutExportDialog open onClose={vi.fn()} />);
    const changeConfig = lastProps().onFileNameConfigChange as (config: object) => void;
    act(() => changeConfig({ style: 'descriptive', customName: '', format: 'step' }));
    render(lastProps().extras as ReactElement);
    faultyDesigns.current = null;
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  describe('printer question', () => {
    const question = (): HTMLElement | null =>
      screen.queryByRole('combobox', { name: 'Which printer do you have?' });
    const stacked = {
      ...DEFAULT_BASEPLATE_PARAMS,
      stackPrint: { enabled: true, gapMm: mm(0.2), copies: 1 },
    };

    function renderQuestion(overrides: Partial<Layout> = {}, linked = true): RenderResult {
      const bin = createTestBin({
        id: binId('a'),
        ...(linked ? { linkedDesignId: designId('a') } : {}),
      });
      useLayoutStore.setState({ layout: createTestLayout({ bins: [bin], ...overrides }) });
      render(<LayoutExportDialog open onClose={vi.fn()} />);
      return render(lastProps().extras as ReactElement);
    }

    beforeEach(() => localStorage.clear());
    afterEach(() => {
      localStorage.clear();
      exporting.current = false;
    });

    it('takes no answer while the ZIP builds for the bed that it started with', () => {
      const extras = renderQuestion();
      expect(question()?.closest('[inert]')).toBeNull();
      extras.unmount();

      exporting.current = true;
      renderQuestion();
      expect(screen.getByLabelText('Which printer do you have?').closest('[inert]')).not.toBeNull();
    });

    it('shows for a plate that splits, without holding back the download', () => {
      renderQuestion();
      expect(question()).toBeInTheDocument();
      expect(lastProps().canExport).toBe(true);
    });

    it('sets the bed, stays for a correction, and is gone when the window opens again', async () => {
      const extras = renderQuestion();

      await userEvent.click(screen.getByText('Which printer do you have?'));
      await userEvent.click(screen.getByRole('option', { name: /^Prusa MINI\+/ }));
      expect(useLayoutStore.getState().layout.printBedSize).toBe(180);
      extras.rerender(lastProps().extras as ReactElement);
      expect(question()).toHaveValue('Prusa MINI+');

      cleanup();
      renderQuestion();
      expect(question()).not.toBeInTheDocument();
    });

    it('stays hidden for a plate that fits the bed', () => {
      renderQuestion({
        drawer: { width: gridUnits(4), depth: gridUnits(4), height: heightUnits(12) },
      });
      expect(question()).not.toBeInTheDocument();
    });

    it('stays hidden for a custom split', () => {
      const splitOverride = {
        cols: [gridUnits(5), gridUnits(5)],
        rows: [gridUnits(4), gridUnits(4)],
      };
      renderQuestion({ baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, splitOverride } });
      expect(question()).not.toBeInTheDocument();
    });

    it('stays hidden for stack printing', () => {
      renderQuestion({ baseplateParams: stacked });
      expect(question()).not.toBeInTheDocument();
    });

    it('shows for STEP, which never stacks', () => {
      useViewStore.getState().setLayoutExportOpen(true, 'step');
      renderQuestion({ baseplateParams: stacked });
      expect(question()).toBeInTheDocument();
    });

    it('stays hidden for another bed size', () => {
      renderQuestion({ printBedSize: mm(220) });
      expect(question()).not.toBeInTheDocument();
    });

    it('stays hidden once a printer is picked', () => {
      storePickedPrinter('prusa-mk4s');
      renderQuestion();
      expect(question()).not.toBeInTheDocument();
    });

    it('stays hidden while no bin links to a design', () => {
      renderQuestion({}, false);
      expect(question()).not.toBeInTheDocument();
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
