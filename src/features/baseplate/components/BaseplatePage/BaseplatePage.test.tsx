import { afterEach, describe, it, expect, vi, onTestFinished } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { PHONE_ACTIONS, REDO_GIVES_WAY } from '@/shared/utils/phoneHeader';
import { BaseplatePage } from './BaseplatePage';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';
import type { BaseplatePiece, BaseplateTiling } from '../../types/tiling';
import type { ShapeEditorSlot } from '../../types/shapeEditor';
import { layoutGenerationInput } from '../../utils/layoutGenerationInput';
import { computeBaseplateTiling } from '../../utils/splitPlanner';
import { useViewStore } from '@/core/store/view';
import { gridUnits, mm } from '@/core/types';
import type { DrawerOutline, StoredBaseplateParams } from '@/core/types';
import type { BaseplateExportBlock } from '@/features/baseplate/hooks/useBaseplateExport';

const SPLIT_TILING: BaseplateTiling = {
  isSplit: true,
  pieces: Array.from({ length: 4 }, () => ({}) as BaseplatePiece),
  margins: [],
  cols: 2,
  rows: 2,
  colSizes: [5, 5],
  rowSizes: [4, 4],
  totalWidthUnits: 10,
  totalDepthUnits: 8,
  stackCount: 1,
  stackSeparatorThickness: 0,
  bedLoads: 3,
  paddingReductionHint: null,
  isCustomSplit: false,
  bedOverages: [],
};

// Mock i18n
vi.mock('@/i18n', async () => {
  const echo = await import('@/test/mocks/i18nEcho');
  return {
    ...echo,
    useLocale: () => ({ locale: 'en' }),
    useTranslation: () => (key: string, params?: Record<string, unknown>) => {
      mocks.translated(key, params);
      return echo.getStaticTranslation(key, params);
    },
  };
});

vi.mock('@/shared/contexts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useMutations: () => ({ setPrintBedSize: mocks.setPrintBedSize }),
}));

// Mock responsive hook
interface Screen {
  isDesktop: boolean;
  isLandscape: boolean;
  isMobile: boolean;
  isTablet: boolean;
  viewportWidth?: number;
}
interface PreviewFrame {
  readonly outline?: DrawerOutline;
  readonly width: number;
  readonly depth: number;
  readonly paddingLeft: number;
}
const mocks = vi.hoisted(() => ({
  responsive: {
    isDesktop: true,
    isLandscape: false,
    isMobile: false,
    isTablet: false,
  } as Screen,
  drawerOutline: undefined as DrawerOutline | undefined,
  previewProps: { current: undefined as PreviewFrame | undefined },
  bins: [] as unknown[],
  syncWithLayout: undefined as boolean | undefined,
  detachMargins: false,
  stackPrint: false,
  connectors: {} as Partial<StoredBaseplateParams>,
  supportDue: false,
  bed: { size: 256, depth: undefined } as { size: number; depth?: number },
  setPrintBedSize: vi.fn(),
  translated: vi.fn(),
  isExporting: false,
  blockedBy: null as BaseplateExportBlock | null,
  reloadApp: vi.fn(() => Promise.resolve(true)),
  downloadBaseplate: vi.fn(() => Promise.resolve(true)),
  navigateToPlanner: vi.fn(),
  trackEvent: vi.fn(),
  trackExportOpened: vi.fn(),
}));
vi.mock('@/shared/hooks/useResponsive', () => ({
  useResponsive: () => mocks.responsive,
}));

vi.mock('@/core/store/layout', () => {
  const useLayoutStore = (selector: (state: unknown) => unknown) => {
    const state = {
      layout: {
        drawer: { width: 4, depth: 6, outline: mocks.drawerOutline },
        gridUnitMm: 42,
        printBedSize: mocks.bed.size,
        printBedDepth: mocks.bed.depth,
        bins: mocks.bins,
        baseplateParams: {
          ...DEFAULT_BASEPLATE_PARAMS,
          syncWithLayout: mocks.syncWithLayout,
          detachMargins: mocks.detachMargins,
          stackPrint: { enabled: mocks.stackPrint, gapMm: 0.2, copies: 1 },
          ...mocks.connectors,
        },
      },
    };
    if (typeof selector === 'function') return selector(state);
    return state;
  };
  return { useLayoutStore: Object.assign(useLayoutStore, { subscribe: () => () => {} }) };
});

// Mock generation and export hooks
vi.mock('../../hooks/useBaseplateGeneration', () => ({
  useBaseplateGeneration: vi.fn(),
}));

// Library init/autosave have their own dedicated tests; stub them here so this
// UI test doesn't drive IndexedDB or the layout store's getState.
vi.mock('../../hooks/useBaseplateLibraryInit', () => ({
  useBaseplateLibraryInit: vi.fn(),
}));

vi.mock('../../hooks/useBaseplateAutoSave', () => ({
  useBaseplateAutoSave: vi.fn(),
}));

vi.mock('../../hooks/useEndPreviewOnRestore', () => ({
  useEndPreviewOnRestore: vi.fn(),
}));

vi.mock('../../hooks/useBaseplateExport', () => ({
  useBaseplateExport: () => ({
    isExporting: mocks.isExporting,
    canExport: mocks.blockedBy === null,
    blockedBy: mocks.blockedBy,
    downloadBaseplate: mocks.downloadBaseplate,
  }),
}));

vi.mock('@/shared/pwa/staleRecovery', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  reloadApp: mocks.reloadApp,
}));

vi.mock('@/shared/components/ExportDialog', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  recordExportAndShouldPromptSupport: () => mocks.supportDue,
}));

vi.mock('@/shared/analytics/posthog', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  trackEvent: mocks.trackEvent,
  trackExportOpened: mocks.trackExportOpened,
}));

// Mock child components to avoid Three.js
vi.mock('../BaseplatePanel/BaseplatePanel', () => ({
  BaseplatePanel: ({ shapeEditor: ShapeEditor }: { shapeEditor?: ShapeEditorSlot }) => (
    <div data-testid="panel">{ShapeEditor !== undefined && <ShapeEditor />}</div>
  ),
}));

vi.mock('../BaseplatePreview/BaseplatePreview', () => ({
  BaseplatePreview: (props: PreviewFrame) => {
    mocks.previewProps.current = props;
    return <div data-testid="preview">Preview</div>;
  },
}));

vi.mock('@/shared/hooks/useBaseplateRouting', () => ({
  useBaseplateRouting: () => ({
    isStandalone: false,
    isBaseplateRoute: true,
    layoutIdFromUrl: null,
    navigateToBaseplate: vi.fn(),
    navigateToPlanner: mocks.navigateToPlanner,
  }),
}));

vi.mock('@/shared/components/ToolSwitcher', () => ({
  ToolSwitcher: (props: Record<string, unknown>) => (
    <div
      data-testid="tool-switcher"
      data-compact={props.compact}
      data-icon-only={props.iconOnly}
      data-labels-from-xl={props.labelsFromXl}
    />
  ),
}));

// Mock HeaderSupportLinks to avoid deep dependency tree (LanguageSelector, analytics, etc.)
vi.mock('@/shared/components/HeaderSupportLinks', () => ({
  HeaderSupportLinks: (props: {
    compact?: boolean;
    keepKofi?: boolean;
    showLanguage?: boolean;
    leadingItems?: ReactNode;
    askAi?: ReactNode;
  }) => (
    <>
      {props.askAi}
      <div
        data-testid="header-support-links"
        data-compact={String(props.compact ?? false)}
        data-keep-kofi={String(props.keepKofi ?? false)}
        data-show-language={String(props.showLanguage ?? true)}
      >
        {props.leadingItems && <div data-testid="header-menu-leading">{props.leadingItems}</div>}
      </div>
    </>
  ),
}));

vi.mock('../BaseplateSelector', () => ({
  BaseplateSelector: () => <div data-testid="baseplate-selector" />,
  BaseplateMenuItems: () => <div data-testid="baseplate-menu-items" />,
}));

vi.mock('../BaseplateLibraryModal', () => ({
  BaseplateLibraryModal: () => {
    throw new Error('Failed to fetch dynamically imported module');
  },
}));

describe('BaseplatePage', () => {
  beforeEach(() => {
    mocks.responsive = { isDesktop: true, isLandscape: false, isMobile: false, isTablet: false };
  });

  it('always renders ToolSwitcher in header', () => {
    render(<BaseplatePage />);
    expect(screen.getByTestId('tool-switcher')).toBeInTheDocument();
  });

  it('stays up when the library does not load, and offers a reload', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    onTestFinished(() => {
      logged.mockRestore();
      useViewStore.getState().setShowBaseplateLibrary(false);
    });
    useViewStore.getState().setShowBaseplateLibrary(true);
    render(<BaseplatePage />);

    const message = await screen.findByRole('dialog', { name: 'errorBoundary.heading' });
    expect(within(message).getByRole('button', { name: 'pwaUpdate.reload' })).toBeInTheDocument();
    fireEvent.click(within(message).getByRole('button', { name: 'common.cancel' }));
    expect(useViewStore.getState().showBaseplateLibrary).toBe(false);
    expect(screen.getByTestId('panel')).toBeInTheDocument();
  });

  it('renders export button', () => {
    render(<BaseplatePage />);
    expect(screen.getByLabelText('common.export')).toBeInTheDocument();
  });

  it('undoes and redoes from the header, and disables a button with no step to take', () => {
    const original = useHistoryStore.getState();
    onTestFinished(() => useHistoryStore.setState(original, true));
    const undo = vi.fn();
    const redo = vi.fn();
    useHistoryStore.setState({ canUndo: true, canRedo: false, undo, redo });
    render(<BaseplatePage />);

    fireEvent.click(screen.getByRole('button', { name: 'header.undo' }));
    expect(undo).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'header.redo' })).toBeDisabled();

    act(() => useHistoryStore.setState({ canUndo: false, canRedo: true }));
    expect(screen.getByRole('button', { name: 'header.undo' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'header.redo' }));
    expect(redo).toHaveBeenCalledOnce();
  });

  // The page lays the panel out four ways, and each one has to keep the
  // shape editor the shell hands in.
  it.each([
    ['desktop', { isDesktop: true, isLandscape: false, isMobile: false, isTablet: false }],
    ['landscape', { isDesktop: false, isLandscape: true, isMobile: false, isTablet: true }],
    ['tablet', { isDesktop: false, isLandscape: false, isMobile: false, isTablet: true }],
    ['phone', { isDesktop: false, isLandscape: false, isMobile: true, isTablet: false }],
  ])('passes the shape editor to the panel on %s', (_width, responsive) => {
    mocks.responsive = responsive;
    render(<BaseplatePage shapeEditor={() => <div data-testid="shape-editor" />} />);
    expect(screen.getByTestId('panel')).toContainElement(screen.getByTestId('shape-editor'));
  });

  it('renders panel and preview in desktop mode', () => {
    render(<BaseplatePage />);
    expect(screen.getByTestId('panel')).toBeInTheDocument();
    expect(screen.getByTestId('preview')).toBeInTheDocument();
  });

  it('renders the full header support links on desktop', () => {
    render(<BaseplatePage />);
    expect(screen.getByTestId('header-support-links')).toHaveAttribute('data-compact', 'false');
  });

  it('folds the support links on a narrow desktop, with Ko-fi kept beside the menu', () => {
    mocks.responsive = { ...mocks.responsive, viewportWidth: 1024 };
    render(<BaseplatePage />);
    const links = screen.getByTestId('header-support-links');
    expect(links).toHaveAttribute('data-compact', 'true');
    expect(links).toHaveAttribute('data-keep-kofi', 'true');
  });

  it.each([
    ['phone', { isDesktop: false, isLandscape: false, isMobile: true, isTablet: false }],
    ['tablet', { isDesktop: false, isLandscape: false, isMobile: false, isTablet: true }],
  ])('folds the support links, Settings included, into a menu on a %s', (_width, responsive) => {
    mocks.responsive = responsive;
    render(<BaseplatePage />);
    expect(screen.getByTestId('header-support-links')).toHaveAttribute('data-compact', 'true');
  });

  it.each([
    ['desktop', { isDesktop: true, isLandscape: false, isMobile: false, isTablet: false }],
    ['tablet', { isDesktop: false, isLandscape: false, isMobile: false, isTablet: true }],
  ])('shows the plate name and its buttons in the header on %s', (_width, responsive) => {
    mocks.responsive = responsive;
    render(<BaseplatePage />);
    expect(screen.getByTestId('baseplate-selector')).toBeInTheDocument();
    expect(screen.queryByTestId('baseplate-menu-items')).not.toBeInTheDocument();
  });

  it('folds the list and New baseplate into the header menu on a phone', () => {
    mocks.responsive = { isDesktop: false, isLandscape: false, isMobile: true, isTablet: false };
    render(<BaseplatePage />);
    expect(screen.queryByTestId('baseplate-selector')).not.toBeInTheDocument();
    expect(screen.getByTestId('header-menu-leading')).toContainElement(
      screen.getByTestId('baseplate-menu-items')
    );
  });

  it.each([
    ['portrait', false],
    ['landscape', true],
  ])('has its one export button below the settings on a phone (%s)', (_, isLandscape) => {
    onTestFinished(() => useBaseplatePageStore.getState().setExportDialogOpen(false));
    mocks.responsive = { isDesktop: false, isLandscape, isMobile: true, isTablet: false };
    render(<BaseplatePage />);
    expect(screen.queryByLabelText('common.export')).not.toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'header.export' });
    expect(screen.getByRole('complementary').parentElement).toContainElement(button);

    fireEvent.click(button);
    expect(useBaseplatePageStore.getState().exportDialogOpen).toBe(true);
  });

  it.each([
    ['phone', { isDesktop: false, isLandscape: false, isMobile: true, isTablet: false }, 'false'],
    ['tablet', { isDesktop: false, isLandscape: false, isMobile: false, isTablet: true }, 'true'],
    ['desktop', { isDesktop: true, isLandscape: false, isMobile: false, isTablet: false }, 'true'],
  ])(
    'keeps the language switch out of the bar on a phone only (%s)',
    (_width, responsive, shows) => {
      mocks.responsive = responsive;
      render(<BaseplatePage />);
      expect(screen.getByTestId('header-support-links')).toHaveAttribute(
        'data-show-language',
        shows
      );
    }
  );

  it('shows Undo at each phone width, and lets Redo give way to Ask AI on the narrowest', () => {
    mocks.responsive = { isDesktop: false, isLandscape: false, isMobile: true, isTablet: false };
    render(<BaseplatePage AskAiButton={() => <button type="button">Ask AI</button>} />);
    const undo = screen.getByRole('button', { name: 'header.undo' });
    const redo = screen.getByRole('button', { name: 'header.redo' });
    expect(undo).not.toHaveClass('hidden');
    expect(undo).not.toHaveClass(REDO_GIVES_WAY);
    expect(redo).not.toHaveClass('hidden');
    expect(redo).toHaveClass(REDO_GIVES_WAY);
    let row = redo.parentElement;
    while (row && !row.classList.contains(PHONE_ACTIONS)) row = row.parentElement;
    expect(row).toContainElement(screen.getByRole('button', { name: 'Ask AI' }));
  });

  it('shows tool labels only from xl on desktop, like the other headers', () => {
    render(<BaseplatePage />);
    expect(screen.getByTestId('tool-switcher')).toHaveAttribute('data-labels-from-xl', 'true');
  });

  it('passes responsive props to ToolSwitcher on mobile', () => {
    mocks.responsive = { isDesktop: false, isLandscape: false, isMobile: true, isTablet: false };
    render(<BaseplatePage />);
    const switcher = screen.getByTestId('tool-switcher');
    expect(switcher).toHaveAttribute('data-compact', 'true');
    expect(switcher).toHaveAttribute('data-icon-only', 'true');
  });

  it('passes responsive props to ToolSwitcher on tablet', () => {
    mocks.responsive = { isDesktop: false, isLandscape: false, isMobile: false, isTablet: true };
    render(<BaseplatePage />);
    const switcher = screen.getByTestId('tool-switcher');
    expect(switcher).toHaveAttribute('data-compact', 'false');
    expect(switcher).toHaveAttribute('data-icon-only', 'true');
  });

  it('draws the plate outline on a previewed grid shift, and back on the live one after', () => {
    const U = 42;
    mocks.drawerOutline = {
      vertices: [
        { x: 0, y: 0 },
        { x: 4 * U, y: 0 },
        { x: 4 * U, y: 3 * U },
        { x: 2 * U, y: 3 * U },
        { x: 2 * U, y: 6 * U },
        { x: 0, y: 6 * U },
      ],
    };
    onTestFinished(() => {
      mocks.drawerOutline = undefined;
      useBaseplatePageStore.getState().clearPreview();
    });

    render(<BaseplatePage />);
    const live = mocks.previewProps.current?.outline;
    expect(live).toBeDefined();

    act(() => useBaseplatePageStore.getState().setPreview(null, { x: 3, y: 0 }));
    const shown = mocks.previewProps.current?.outline;
    expect(shown?.vertices).toHaveLength(live?.vertices.length ?? -1);
    const dx = (shown?.vertices ?? []).map((v, i) => v.x - (live?.vertices[i]?.x ?? NaN));
    const dy = (shown?.vertices ?? []).map((v, i) => v.y - (live?.vertices[i]?.y ?? NaN));
    for (const d of dx) expect(Math.abs(d)).toBeCloseTo(3, 9);
    for (const d of dy) expect(d).toBeCloseTo(0, 9);

    act(() => useBaseplatePageStore.getState().clearPreview());
    expect(mocks.previewProps.current?.outline).toEqual(live);
  });

  it('frames a previewed size and padding, which the pieces on screen are built for', () => {
    onTestFinished(() => useBaseplatePageStore.getState().clearPreview());
    render(<BaseplatePage />);
    expect(mocks.previewProps.current).toMatchObject({ width: 4, depth: 6, paddingLeft: 0 });

    act(() =>
      useBaseplatePageStore.getState().setPreviewParams({
        ...DEFAULT_BASEPLATE_PARAMS,
        syncWithLayout: false,
        baseplateWidth: gridUnits(5),
        baseplateDepth: gridUnits(3),
        paddingLeft: mm(8),
      })
    );
    expect(mocks.previewProps.current).toMatchObject({ width: 5, depth: 3, paddingLeft: 8 });
  });

  it('offers the margin strips alone only while the margins detach', async () => {
    const strips = { name: 'baseplate.export.marginsOnly' };
    useBaseplatePageStore.setState({
      tiling: { ...SPLIT_TILING, margins: [{} as BaseplateTiling['margins'][number]] },
      exportDialogOpen: true,
    });
    onTestFinished(() => {
      mocks.detachMargins = false;
      useBaseplatePageStore.setState({ tiling: null, exportDialogOpen: false });
    });

    const attached = render(<BaseplatePage />);
    expect(screen.queryByRole('button', strips)).not.toBeInTheDocument();
    attached.unmount();

    mocks.detachMargins = true;
    render(<BaseplatePage />);
    fireEvent.click(screen.getByRole('button', strips));
    await act(async () => {});

    expect(mocks.downloadBaseplate).toHaveBeenLastCalledWith('stl', {
      splitEnabled: true,
      oneProject: false,
      marginsOnly: true,
    });
    expect(useBaseplatePageStore.getState().exportDialogOpen).toBe(false);
  });

  it('gives the build-plate loads their own sentence in the split banner', () => {
    useBaseplatePageStore.setState({ tiling: SPLIT_TILING, exportDialogOpen: true });

    try {
      render(<BaseplatePage />);
      expect(
        screen.getByText('baseplate.export.splitBanner baseplate.export.bedLoads_other')
      ).toBeInTheDocument();
    } finally {
      useBaseplatePageStore.setState({ tiling: null, exportDialogOpen: false });
    }
  });
});

describe('BaseplatePage after an export', () => {
  const offer = { name: 'baseplate.exportBridge.action' };

  beforeEach(() => {
    mocks.bins = [];
    mocks.syncWithLayout = undefined;
    mocks.supportDue = false;
    mocks.navigateToPlanner.mockClear();
    mocks.trackEvent.mockClear();
    useBaseplatePageStore.setState({ exportDialogOpen: true });
  });

  afterEach(() => {
    useBaseplatePageStore.setState({ exportDialogOpen: false });
  });

  async function exportPlate(): Promise<void> {
    render(<BaseplatePage />);
    fireEvent.click(screen.getByRole('button', { name: 'export.downloadFormat' }));
    await act(async () => {});
  }

  it('offers to place bins in the same drawer when the layout has no bins', async () => {
    await exportPlate();

    expect(screen.getByRole('button', offer)).toBeInTheDocument();
    expect(screen.queryByText('header.supportOnKofi')).not.toBeInTheDocument();
    expect(mocks.trackEvent).toHaveBeenCalledWith('baseplate_planner_bridge', {
      action: 'shown',
      surface: 'success_view',
    });
  });

  it('opens the layout editor from the offer and closes the window', async () => {
    await exportPlate();

    fireEvent.click(screen.getByRole('button', offer));

    expect(mocks.navigateToPlanner).toHaveBeenCalledOnce();
    expect(mocks.trackEvent).toHaveBeenCalledWith('baseplate_planner_bridge', {
      action: 'clicked',
      surface: 'success_view',
    });
    expect(useBaseplatePageStore.getState().exportDialogOpen).toBe(false);
  });

  it('puts the offer above the support ask when both are due', async () => {
    mocks.supportDue = true;
    await exportPlate();

    const kofi = screen.getByText('header.supportOnKofi');
    expect(
      screen.getByRole('button', offer).compareDocumentPosition(kofi) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('shows only the support ask on a layout with bins', async () => {
    mocks.bins = [{}];
    mocks.supportDue = true;
    await exportPlate();

    expect(screen.getByText('header.supportOnKofi')).toBeInTheDocument();
    expect(screen.queryByRole('button', offer)).not.toBeInTheDocument();
  });

  it('closes the window as before on a layout with bins', async () => {
    mocks.bins = [{}];
    await exportPlate();

    expect(useBaseplatePageStore.getState().exportDialogOpen).toBe(false);
    expect(mocks.trackEvent).not.toHaveBeenCalledWith(
      'baseplate_planner_bridge',
      expect.anything()
    );
  });

  it('makes no offer for a plate with its own size, which is not the drawer', async () => {
    mocks.syncWithLayout = false;
    await exportPlate();

    expect(useBaseplatePageStore.getState().exportDialogOpen).toBe(false);
    expect(screen.queryByRole('button', offer)).not.toBeInTheDocument();
  });
});

describe('BaseplatePage printer question', () => {
  const banner = 'baseplate.export.splitBanner baseplate.export.bedLoads_other';
  const question = (): HTMLElement | null =>
    screen.queryByRole('combobox', { name: 'baseplate.export.printerQuestion' });

  function splitInto(count: number): BaseplateTiling {
    return {
      ...SPLIT_TILING,
      isSplit: count > 1,
      pieces: Array.from({ length: count }, () => ({}) as BaseplatePiece),
    };
  }

  function regenerateInto(count: number): void {
    mocks.setPrintBedSize.mockImplementation((size: number, depth?: number) => {
      mocks.bed = { size, depth };
      useBaseplatePageStore.setState({ tiling: splitInto(count) });
    });
  }

  async function choose(printer: RegExp): Promise<void> {
    await userEvent.click(screen.getByText('baseplate.export.printerQuestion'));
    await userEvent.click(screen.getByRole('option', { name: printer }));
  }

  function reset(): void {
    localStorage.clear();
    mocks.bed = { size: 256, depth: undefined };
    mocks.stackPrint = false;
    mocks.setPrintBedSize.mockReset();
    mocks.translated.mockClear();
    mocks.trackEvent.mockClear();
    mocks.downloadBaseplate.mockClear();
    useBaseplatePageStore.setState({ tiling: null, exportDialogOpen: false });
  }

  beforeEach(() => {
    reset();
    useBaseplatePageStore.setState({ tiling: SPLIT_TILING, exportDialogOpen: true });
  });

  afterEach(reset);

  it('asks below the split message, with the list closed', () => {
    render(<BaseplatePage />);

    const label = screen.getByText('baseplate.export.printerQuestion');
    const message = screen.getByText(banner);
    expect(message.parentElement?.nextElementSibling).toContainElement(label);
    expect(question()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('puts the focus in the list on a click on the question', async () => {
    render(<BaseplatePage />);
    await userEvent.click(screen.getByText('baseplate.export.printerQuestion'));
    expect(question()).toHaveFocus();
  });

  it.each([
    ['the plate does not split', () => useBaseplatePageStore.setState({ tiling: splitInto(1) })],
    [
      'the split is custom',
      () => useBaseplatePageStore.setState({ tiling: { ...SPLIT_TILING, isCustomSplit: true } }),
    ],
    [
      'the browser holds a printer',
      () => localStorage.setItem('gridfinity-printer-v1', 'bambu-x2d'),
    ],
    ['stack printing replaces the split message', () => void (mocks.stackPrint = true)],
    ['the bed has another width', () => void (mocks.bed = { size: 250, depth: 256 })],
    ['the bed has another depth', () => void (mocks.bed = { size: 256, depth: 210 })],
  ])('does not ask when %s', (_case, arrange) => {
    arrange();
    render(<BaseplatePage />);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(question()).not.toBeInTheDocument();
  });

  it('asks when the layout stores the depth of a default bed', () => {
    mocks.bed = { size: 256, depth: 256 };
    render(<BaseplatePage />);
    expect(question()).toBeInTheDocument();
  });

  it('changes the bed and the split message, and stays for a correction', async () => {
    regenerateInto(6);
    render(<BaseplatePage />);
    await choose(/^Prusa MK4S/);

    expect(mocks.setPrintBedSize).toHaveBeenCalledExactlyOnceWith(250, 210);
    expect(
      mocks.translated.mock.calls.filter(([key]) => key === 'baseplate.export.splitBanner').at(-1)
    ).toEqual(['baseplate.export.splitBanner', { size: 250, count: 6 }]);
    expect(mocks.trackEvent).toHaveBeenCalledWith('printer_preset_selected', {
      printer: 'prusa-mk4s',
      surface: 'export',
    });
    expect(useBaseplatePageStore.getState().exportDialogOpen).toBe(true);
    expect(question()).toHaveValue('Prusa MK4S');
  });

  it('stays when the plate fits the chosen bed, and is gone when the window opens again', async () => {
    regenerateInto(1);
    render(<BaseplatePage />);
    await choose(/^Bambu Lab H2S/);

    expect(screen.queryByText(banner)).not.toBeInTheDocument();
    expect(question()).toBeInTheDocument();

    act(() => useBaseplatePageStore.setState({ exportDialogOpen: false }));
    mocks.bed = { size: 256, depth: undefined };
    act(() => useBaseplatePageStore.setState({ tiling: SPLIT_TILING, exportDialogOpen: true }));
    expect(screen.getByText(banner)).toBeInTheDocument();
    expect(question()).not.toBeInTheDocument();
  });

  it('downloads without an answer', async () => {
    render(<BaseplatePage />);
    expect(question()).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'export.downloadFormat' }));
    await act(async () => {});
    expect(mocks.downloadBaseplate).toHaveBeenCalledExactlyOnceWith('stl', {
      splitEnabled: true,
      oneProject: false,
    });
  });
});

describe('BaseplatePage one project for a split plate', () => {
  const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }));
  const files = (): HTMLElement | null =>
    screen.queryByRole('radiogroup', { name: 'binDesigner.batchExport.output' });
  const PROJECT = 'baseplate.export.outputOne';
  const PIECES = 'baseplate.export.outputFiles';

  async function download(name = 'export.downloadFormat'): Promise<unknown> {
    fireEvent.click(screen.getByRole('button', { name }));
    await act(async () => {});
    return mocks.downloadBaseplate.mock.lastCall;
  }

  function reset(): void {
    mocks.stackPrint = false;
    mocks.detachMargins = false;
    mocks.connectors = {};
    mocks.bins = [{}];
    mocks.downloadBaseplate.mockClear();
    const { exportFileNameConfig } = useBaseplatePageStore.getInitialState();
    useBaseplatePageStore.setState({
      ...{ exportFileNameConfig, projectExport: true, splitExport: true },
      ...{ tiling: null, exportDialogOpen: false },
    });
  }

  beforeEach(() => {
    reset();
    useBaseplatePageStore.setState({ tiling: SPLIT_TILING, exportDialogOpen: true });
  });

  afterEach(reset);

  it('is the default for 3MF, and only for 3MF', async () => {
    render(<BaseplatePage />);
    expect(screen.getByRole('radio', { name: PROJECT })).toBeDisabled();
    expect(screen.getByRole('radio', { name: PIECES })).toBeChecked();
    expect(screen.getByText('.zip')).toBeInTheDocument();

    pick('3MF');
    expect(screen.getByRole('radio', { name: PROJECT })).toBeChecked();
    expect(screen.getByText('.3mf')).toBeInTheDocument();
    expect(await download()).toEqual(['3mf', { splitEnabled: true, oneProject: true }]);
  });

  it('keeps the choice of files for each piece while the window closes and opens', async () => {
    render(<BaseplatePage />);
    pick('3MF');
    pick(PIECES);
    expect(screen.getByText('.zip')).toBeInTheDocument();
    expect(await download()).toEqual(['3mf', { splitEnabled: true, oneProject: false }]);

    expect(useBaseplatePageStore.getState().exportDialogOpen).toBe(false);
    act(() => useBaseplatePageStore.setState({ exportDialogOpen: true }));
    expect(screen.getByRole('radio', { name: PIECES })).toBeChecked();
  });

  it('offers no choice for a plate that prints in one piece', async () => {
    useBaseplatePageStore.setState({ tiling: { ...SPLIT_TILING, isSplit: false } });
    const whole = render(<BaseplatePage />);
    pick('3MF');
    expect(files()).not.toBeInTheDocument();
    whole.unmount();

    useBaseplatePageStore.setState({ tiling: SPLIT_TILING, splitExport: false });
    render(<BaseplatePage />);
    expect(files()).not.toBeInTheDocument();
    expect(await download()).toEqual(['3mf', { splitEnabled: false, oneProject: false }]);
  });

  it('names a ZIP for a plate in one piece that ships keys or clips for its outer slots', () => {
    useBaseplatePageStore.setState({ tiling: { ...SPLIT_TILING, isSplit: false } });
    mocks.connectors = { connectorNubs: true, connectorStyle: 'snapClip' };
    const bare = render(<BaseplatePage />);
    expect(screen.getByText('.stl')).toBeInTheDocument();
    bare.unmount();

    mocks.connectors = { ...mocks.connectors, connectorSlotsAllEdges: true };
    const clips = render(<BaseplatePage />);
    expect(screen.getByText('.zip')).toBeInTheDocument();
    clips.unmount();

    mocks.stackPrint = true;
    render(<BaseplatePage />);
    expect(screen.getByText('.stl')).toBeInTheDocument();
    pick('STEP');
    expect(screen.getByText('.zip')).toBeInTheDocument();
  });

  it('names a ZIP for a plate in one piece that needs more than one stack', () => {
    useBaseplatePageStore.setState({ tiling: { ...SPLIT_TILING, isSplit: false } });
    mocks.connectors = { stackPrint: { enabled: true, gapMm: mm(0.2), copies: 1 } };
    const single = render(<BaseplatePage />);
    expect(screen.getByText('.stl')).toBeInTheDocument();
    single.unmount();

    mocks.connectors = { stackPrint: { enabled: true, gapMm: mm(0.2), copies: 200 } };
    render(<BaseplatePage />);
    expect(screen.getByText('.zip')).toBeInTheDocument();
    pick('STEP');
    expect(screen.getByText('.step')).toBeInTheDocument();
  });

  it.each([
    ['a plate that fits the bed', 256, false],
    ['one stack', 256, true],
    ['a plate over the bed with the split cleared', 130, false],
  ])('names a ZIP for the detached margin strips of %s', (_case, bed, stackPrint) => {
    onTestFinished(() => {
      mocks.bed = { size: 256, depth: undefined };
    });
    mocks.bed = { size: bed };
    mocks.stackPrint = stackPrint;
    mocks.connectors = { paddingLeft: mm(20), paddingRight: mm(20) };
    const { params } = layoutGenerationInput(
      {
        drawer: { width: gridUnits(4), depth: gridUnits(6) },
        gridUnitMm: mm(42),
        printBedSize: mm(bed),
      },
      { ...DEFAULT_BASEPLATE_PARAMS, ...mocks.connectors, detachMargins: true },
      0.4
    );
    const tiling = computeBaseplateTiling(params, bed, bed);
    useBaseplatePageStore.setState({ tiling, splitExport: false });

    const attached = render(<BaseplatePage />);
    expect(screen.getByText('.stl')).toBeInTheDocument();
    attached.unmount();

    mocks.detachMargins = true;
    render(<BaseplatePage />);
    for (const format of ['STL', '3MF', 'STEP']) {
      pick(format);
      expect(screen.getByText('.zip')).toBeInTheDocument();
    }
  });

  it('puts the stacks of a split plate in the project, and its margin strips alone too', async () => {
    mocks.stackPrint = true;
    mocks.detachMargins = true;
    const { params } = layoutGenerationInput(
      {
        drawer: { width: gridUnits(10), depth: gridUnits(8) },
        gridUnitMm: mm(42),
        printBedSize: mm(256),
      },
      { ...DEFAULT_BASEPLATE_PARAMS, paddingLeft: mm(10), detachMargins: true },
      0.4
    );
    useBaseplatePageStore.setState({ tiling: computeBaseplateTiling(params, 256, 256) });
    render(<BaseplatePage />);
    expect(screen.getByText('.zip')).toBeInTheDocument();
    pick('3MF');
    expect(screen.getByText('.3mf')).toBeInTheDocument();
    expect(mocks.translated).toHaveBeenCalledWith('baseplate.export.stacks', { count: 4 });
    expect(mocks.translated).toHaveBeenCalledWith('baseplate.export.strips', { count: 2 });
    expect(await download('baseplate.export.marginsOnly')).toEqual([
      '3mf',
      { splitEnabled: true, oneProject: true, marginsOnly: true },
    ]);
  });
});

describe('BaseplatePage while export is off', () => {
  const headerButton = (): HTMLElement => screen.getByRole('button', { name: 'common.export' });
  const reload = { name: 'pwaUpdate.reload' };

  function reset(): void {
    mocks.blockedBy = null;
    mocks.isExporting = false;
    mocks.reloadApp.mockClear();
    mocks.translated.mockClear();
    useBaseplatePageStore.setState({ tiling: null, exportDialogOpen: false });
  }
  beforeEach(reset);
  afterEach(reset);

  it.each<[BaseplateExportBlock, string]>([
    ['preview', 'export.previewFirst'],
    ['unsupported', 'baseplate.wasmUnsupported'],
    ['failed', 'baseplate.wasmLoadFailed'],
    ['stopped', 'export.engineStopped'],
    ['buildFailed', 'baseplate.generationFailed'],
    ['loading', 'export.preparing'],
    ['building', 'export.preparing'],
  ])('opens the window from the header, which says why, when the reason is %s', (reason, text) => {
    mocks.blockedBy = reason;
    render(<BaseplatePage />);
    expect(headerButton()).toBeEnabled();
    fireEvent.click(headerButton());
    expect(within(screen.getByRole('dialog')).getAllByText(text)).not.toHaveLength(0);
  });

  it('names the pieces over the bed in the window', () => {
    mocks.blockedBy = 'overBed';
    useBaseplatePageStore.setState({
      tiling: {
        ...SPLIT_TILING,
        bedOverages: [{ label: 'A1', overWidthMm: 79.5, overDepthMm: 0 }],
      },
      exportDialogOpen: true,
    });
    render(<BaseplatePage />);
    expect(
      within(screen.getByRole('dialog')).getByText('baseplate.pieceLabel: baseplate.splitOverBed')
    ).toBeInTheDocument();
    expect(mocks.translated).toHaveBeenCalledWith('baseplate.pieceLabel', { label: 'A1' });
    expect(mocks.translated).toHaveBeenCalledWith('baseplate.splitOverBed', { mm: 80 });
  });

  it.each(['stopped', 'failed'] as const)('reloads from the window on %s', (reason) => {
    mocks.blockedBy = reason;
    useBaseplatePageStore.setState({ exportDialogOpen: true });
    render(<BaseplatePage />);
    fireEvent.click(screen.getByRole('button', reload));
    expect(mocks.reloadApp).toHaveBeenCalledExactlyOnceWith('baseplate_export', {
      dropWasmCache: true,
    });
  });

  it('offers no reload in a browser that cannot run the engine', () => {
    mocks.blockedBy = 'unsupported';
    useBaseplatePageStore.setState({ exportDialogOpen: true });
    render(<BaseplatePage />);
    expect(
      within(screen.getByRole('dialog')).getByText('baseplate.wasmUnsupported')
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', reload)).not.toBeInTheDocument();
  });

  it('shows no reason while an export runs', () => {
    mocks.blockedBy = 'stopped';
    mocks.isExporting = true;
    useBaseplatePageStore.setState({ exportDialogOpen: true });
    render(<BaseplatePage />);
    expect(screen.queryByText('export.engineStopped')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', reload)).not.toBeInTheDocument();
  });
});

describe('BaseplatePage export_opened', () => {
  beforeEach(() => {
    mocks.trackExportOpened.mockClear();
    useBaseplatePageStore.setState({ exportDialogOpen: false });
  });

  afterEach(() => {
    useBaseplatePageStore.setState({ exportDialogOpen: false });
  });

  it('records export_opened when the export dialog opens', () => {
    render(<BaseplatePage />);
    expect(mocks.trackExportOpened).not.toHaveBeenCalled();

    act(() => {
      useBaseplatePageStore.setState({ exportDialogOpen: true });
    });

    expect(mocks.trackExportOpened.mock.calls).toEqual([['baseplate']]);
  });

  it('records export_opened when it mounts with the export dialog already open', () => {
    useBaseplatePageStore.setState({ exportDialogOpen: true });
    const { rerender } = render(<BaseplatePage />);
    rerender(<BaseplatePage />);

    expect(mocks.trackExportOpened.mock.calls).toEqual([['baseplate']]);
  });
});
