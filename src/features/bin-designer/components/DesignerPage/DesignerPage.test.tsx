import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { resetAllStores } from '@/test/testUtils';
import { trackEvent } from '@/shared/analytics/posthog';
import type * as Posthog from '@/shared/analytics/posthog';
import type * as DesignerRouting from '@/shared/hooks/useDesignerRouting';
import type * as BaseplateRouting from '@/shared/hooks/useBaseplateRouting';
import { useDesignerInit } from '@/features/bin-designer/hooks/useDesignerInit';
import { useFirstVisitChooser } from '@/features/bin-designer/hooks/useFirstVisitChooser';
import { syncDesignerFirstRunFlags } from '@/features/bin-designer/hooks/useDesignerFirstRun';
import { useDesignerStore } from '@/features/bin-designer/store';
import {
  DEFAULT_BIN_PARAMS,
  DEFAULT_GENERATION_STATE,
  DEFAULT_UI_STATE,
} from '@/features/bin-designer/constants';
import { DesignerPage } from './DesignerPage';

// Mock child components
vi.mock('../ParameterPanel', () => ({
  ParameterPanel: () => <div data-testid="parameter-panel">Parameter Panel</div>,
}));

vi.mock('../PreviewCanvas', () => ({
  PreviewCanvas: () => <div data-testid="preview-canvas">Preview Canvas</div>,
}));

vi.mock('@/features/bin-designer/components/CutoutWorkspace', () => ({
  CutoutWorkspace: () => <div data-testid="cutout-workspace">Cutout Workspace</div>,
}));

vi.mock('@/features/bin-designer/components/BentoWorkspace', () => ({
  BentoWorkspace: () => <div data-testid="bento-workspace">Bento Workspace</div>,
}));

vi.mock('../ExportDialog', () => ({
  ExportDialog: () => <div data-testid="export-dialog">Export Dialog</div>,
}));

vi.mock('../BatchExportDialog', () => ({
  BatchExportDialog: ({
    designIds,
    format,
    onClose,
  }: {
    designIds: readonly string[];
    format: string;
    onClose: () => void;
  }) => (
    <button type="button" data-testid="batch-export-dialog" onClick={onClose}>
      {`${designIds.join(',')} ${format}`}
    </button>
  ),
}));

vi.mock('../DesignListDialog', () => ({
  DesignListDialog: () => <div data-testid="design-list-dialog">Design List Dialog</div>,
}));

vi.mock('../../hooks/useGeneration', () => ({
  useGeneration: vi.fn(),
}));

vi.mock('../../hooks/useDesignerInit', () => ({
  useDesignerInit: vi.fn(() => ({ restoreFailed: false, retrying: false, retry: vi.fn() })),
}));

vi.mock('../../hooks/useCreateFromBin', () => ({
  useCreateFromBin: vi.fn(),
}));

vi.mock('../../hooks/useAutoSave', () => ({
  useAutoSave: vi.fn(),
}));

vi.mock('../../hooks/useThumbnailCapture', () => ({
  useThumbnailCapture: vi.fn(),
}));

vi.mock('../../hooks/useDesignerUrlSync', () => ({
  useDesignerUrlSync: vi.fn(),
}));

vi.mock('../../hooks/useUnsavedWarning', () => ({
  useUnsavedWarning: vi.fn(),
}));

const screenSize = vi.hoisted(() => ({
  current: { isDesktop: true, isMobile: false, isTablet: false },
}));
vi.mock('@/shared/hooks/useResponsive', () => ({ useResponsive: () => screenSize.current }));

vi.mock('@/features/bin-designer/hooks/useFirstVisitChooser', () => ({
  useFirstVisitChooser: vi.fn(() => ({ arm: 'none', markChooserSeen: vi.fn() })),
}));

const { navigateToPlanner, navigateToBaseplate } = vi.hoisted(() => ({
  navigateToPlanner: vi.fn(),
  navigateToBaseplate: vi.fn(),
}));

vi.mock('@/shared/hooks/useDesignerRouting', async (importOriginal) => {
  const actual = await importOriginal<typeof DesignerRouting>();
  return {
    ...actual,
    useDesignerRouting: () => ({ ...actual.useDesignerRouting(), navigateToPlanner }),
  };
});

vi.mock('@/shared/hooks/useBaseplateRouting', async (importOriginal) => {
  const actual = await importOriginal<typeof BaseplateRouting>();
  return {
    ...actual,
    useBaseplateRouting: () => ({ ...actual.useBaseplateRouting(), navigateToBaseplate }),
  };
});

vi.mock('@/shared/analytics/posthog', async (importOriginal) => ({
  ...(await importOriginal<typeof Posthog>()),
  trackEvent: vi.fn(),
}));

// Mock HeaderSupportLinks to avoid deep dependency tree (LanguageSelector, analytics, etc.)
vi.mock('@/shared/components/HeaderSupportLinks', () => ({
  HeaderSupportLinks: () => <div data-testid="header-support-links" />,
}));

describe('DesignerPage', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
    useDesignerStore.setState({
      params: DEFAULT_BIN_PARAMS,
      designName: 'Test Design',
      currentDesignId: null,
      saveStatus: 'idle',
      generation: {
        ...DEFAULT_GENERATION_STATE,
        status: 'idle',
        mesh: null,
        progress: 0,
        epoch: 0,
      },
      history: {
        past: [],
        future: [],
      },
      ui: {
        ...DEFAULT_UI_STATE,
        designListOpen: false,
        exportDialogOpen: false,
        previewCompartments: null,
        previewSelection: null,
      },
    });
  });

  it('renders without crashing', () => {
    render(<DesignerPage />);
    expect(screen.getByTestId('parameter-panel')).toBeInTheDocument();
    expect(screen.getByTestId('preview-canvas')).toBeInTheDocument();
  });

  it('opens the export window of saved designs that a chat card asks for, until it closes', () => {
    render(<DesignerPage />);
    expect(screen.queryByTestId('batch-export-dialog')).not.toBeInTheDocument();
    act(() => useDesignerStore.getState().openBatchExport(['pegs', 'jars'], '3mf'));
    fireEvent.click(screen.getByTestId('batch-export-dialog'));
    expect(useDesignerStore.getState().ui.batchExport).toBeNull();
    act(() => useDesignerStore.getState().openBatchExport(['pegs'], 'stl'));
    expect(screen.getByTestId('batch-export-dialog')).toHaveTextContent('pegs stl');
  });

  it('caps the page at viewport height so only the inner panel scrolls', () => {
    // Without overflow-hidden on the h-screen root, content bleeds past the
    // viewport and the whole document scrolls instead of the parameter panel.
    const { container } = render(<DesignerPage />);
    const root = container.firstChild as HTMLElement;
    expect(root.className).toContain('h-screen');
    expect(root.className).toContain('overflow-hidden');
  });

  it('renders header support links on desktop', () => {
    render(<DesignerPage />);
    expect(screen.getByTestId('header-support-links')).toBeInTheDocument();
  });

  it('shows design name in header', () => {
    render(<DesignerPage />);
    expect(screen.getByText('Test Design')).toBeInTheDocument();
  });

  it('renders undo and redo buttons', () => {
    render(<DesignerPage />);
    const undoButtons = screen.getAllByLabelText(/Undo/);
    const redoButtons = screen.getAllByLabelText(/Redo/);
    expect(undoButtons.length).toBeGreaterThan(0);
    expect(redoButtons.length).toBeGreaterThan(0);
  });

  it('disables undo button when no history', () => {
    render(<DesignerPage />);
    const undoButtons = screen.getAllByLabelText(/Undo/);
    undoButtons.forEach((button) => {
      expect(button).toBeDisabled();
    });
  });

  it('enables undo button when history exists', () => {
    useDesignerStore.setState({
      history: {
        past: [{ params: DEFAULT_BIN_PARAMS, mesh: null }],
        future: [],
      },
    });
    render(<DesignerPage />);
    const undoButtons = screen.getAllByLabelText(/Undo/);
    expect(undoButtons[0]).not.toBeDisabled();
  });

  it('shows save status when saving', () => {
    useDesignerStore.setState({
      saveStatus: 'saving',
    });
    render(<DesignerPage />);
    expect(screen.getByText(/saving/i)).toBeInTheDocument();
  });

  it('shows save status when saved', () => {
    useDesignerStore.setState({
      saveStatus: 'saved',
    });
    render(<DesignerPage />);
    expect(screen.getByText(/saved/i)).toBeInTheDocument();
  });

  it('shows save status when error', () => {
    useDesignerStore.setState({
      saveStatus: 'error',
    });
    render(<DesignerPage />);
    expect(screen.getByText(/save failed/i)).toBeInTheDocument();
  });

  it('lets go of the selected part and shows hidden ones as you leave the page', () => {
    const { unmount } = render(<DesignerPage />);
    act(() => {
      useDesignerStore.getState().setSelectedPartKey('wall:front');
      useDesignerStore.getState().setHiddenParts(['lid']);
    });
    const chosen = { selectedPartKey: 'wall:front', hiddenParts: ['lid'] };
    expect(useDesignerStore.getState().ui).toMatchObject(chosen);
    unmount();
    const none = { selectedPartKey: null, hiddenParts: [] };
    expect(useDesignerStore.getState().ui).toMatchObject(none);
  });

  it('shows no restore message while the last design opens', () => {
    render(<DesignerPage />);
    expect(screen.queryByText(/could not be opened/)).not.toBeInTheDocument();
  });
});

describe('DesignerPage — the bin export window', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
    useDesignerStore.setState({ itemKind: 'bin' });
  });
  afterEach(() => useDesignerStore.setState({ itemKind: 'bin' }));

  it.each(['importedMesh', 'assembly', 'toolRack'] as const)(
    'closes when a design of kind %s opens under it, and stays closed for the next bin',
    (itemKind) => {
      render(<DesignerPage />);
      act(() => useDesignerStore.getState().setExportDialogOpen(true));
      expect(screen.getByTestId('export-dialog')).toBeInTheDocument();

      act(() => useDesignerStore.setState({ itemKind }));

      expect(screen.queryByTestId('export-dialog')).toBeNull();
      expect(useDesignerStore.getState().ui.exportDialogOpen).toBe(false);

      act(() => useDesignerStore.getState().newDesign('bin'));

      expect(screen.getByTestId('export-dialog')).toBeInTheDocument();
      expect(useDesignerStore.getState().ui.exportDialogOpen).toBe(false);
    }
  );
});

describe('DesignerPage — the export bar of a phone', () => {
  const phone = { isDesktop: false, isMobile: true, isTablet: false };
  const tablet = { isDesktop: false, isMobile: false, isTablet: true };
  const desktop = screenSize.current;

  afterEach(() => {
    screenSize.current = desktop;
    useDesignerStore.setState(useDesignerStore.getInitialState());
  });

  it('opens the export window', () => {
    screenSize.current = phone;
    render(<DesignerPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    expect(useDesignerStore.getState().ui.exportDialogOpen).toBe(true);
  });

  it('is not there on a tablet, which has Export in the header', () => {
    screenSize.current = tablet;
    render(<DesignerPage />);
    expect(screen.queryByRole('button', { name: 'Export' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export bin as STL' })).toBeInTheDocument();
  });

  it('is not there for a design that has no bin export', () => {
    screenSize.current = phone;
    useDesignerStore.setState({ itemKind: 'toolRack' });
    render(<DesignerPage />);
    expect(screen.queryByRole('button', { name: 'Export' })).not.toBeInTheDocument();
  });
});

describe('DesignerPage — the cutout workspace follows the style', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
  });

  it('opens the bin cutout workspace on a solid design', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        style: 'solid',
        base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
      },
      ui: { ...DEFAULT_UI_STATE, cutoutEditorOpen: true, cutoutTarget: 'bin' },
    });
    render(<DesignerPage />);
    expect(screen.getByTestId('cutout-workspace')).toBeInTheDocument();
  });

  it('closes it when the style is walked back under an open workspace', () => {
    // The generator builds a bin's cutouts only on a solid body, so a hollow
    // bin behind the editor means every pocket drawn there is silently
    // discarded. An undo can move the style with the workspace still open.
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, style: 'standard' },
      ui: { ...DEFAULT_UI_STATE, cutoutEditorOpen: true, cutoutTarget: 'bin' },
    });
    render(<DesignerPage />);
    expect(screen.queryByTestId('cutout-workspace')).not.toBeInTheDocument();
    expect(screen.getByTestId('parameter-panel')).toBeInTheDocument();
  });

  it('opens the raised board on a hollow bin and closes it when the floor goes', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, style: 'standard' },
      ui: { ...DEFAULT_UI_STATE, cutoutEditorOpen: true, cutoutTarget: 'raised' },
    });
    const { unmount } = render(<DesignerPage />);
    expect(screen.getByTestId('cutout-workspace')).toBeInTheDocument();
    unmount();

    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        style: 'standard',
        base: { ...DEFAULT_BIN_PARAMS.base, tile: true },
      },
    });
    render(<DesignerPage />);
    expect(screen.queryByTestId('cutout-workspace')).not.toBeInTheDocument();
  });

  it('leaves the lid cutout workspace open — the lid has its own array', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, style: 'standard' },
      ui: { ...DEFAULT_UI_STATE, cutoutEditorOpen: true, cutoutTarget: 'lid' },
    });
    render(<DesignerPage />);
    expect(screen.getByTestId('cutout-workspace')).toBeInTheDocument();
  });
});

describe('DesignerPage — the first-visit chooser arm', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
    localStorage.removeItem('gridfinity-designer-quickstart-seen');
    syncDesignerFirstRunFlags();
  });

  afterEach(() => {
    vi.mocked(useFirstVisitChooser).mockReturnValue({ arm: 'none', markChooserSeen: vi.fn() });
  });

  it.each(['none', 'control'] as const)('shows the quick-start for %s', (arm) => {
    vi.mocked(useFirstVisitChooser).mockReturnValue({ arm, markChooserSeen: vi.fn() });
    render(<DesignerPage />);
    expect(screen.getByRole('region', { name: /design a custom bin/i })).toBeInTheDocument();
  });

  it.each(['pending', 'chooser'] as const)('hides the quick-start for %s', (arm) => {
    vi.mocked(useFirstVisitChooser).mockReturnValue({ arm, markChooserSeen: vi.fn() });
    render(<DesignerPage />);
    expect(screen.queryByRole('region', { name: /design a custom bin/i })).not.toBeInTheDocument();
  });
});

describe('DesignerPage — the first-visit chooser', () => {
  const markChooserSeen = vi.fn();

  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
    localStorage.removeItem('gridfinity-designer-quickstart-seen');
    syncDesignerFirstRunFlags();
    useDesignerStore.setState(useDesignerStore.getInitialState());
    vi.mocked(useFirstVisitChooser).mockImplementation(() => {
      const [seen, setSeen] = useState(false);
      return {
        arm: seen ? 'none' : 'chooser',
        markChooserSeen: () => {
          markChooserSeen();
          setSeen(true);
        },
      };
    });
  });

  afterEach(() => {
    cleanup();
    vi.mocked(useFirstVisitChooser).mockReturnValue({ arm: 'none', markChooserSeen: vi.fn() });
    localStorage.removeItem('gridfinity-designer-quickstart-seen');
    syncDesignerFirstRunFlags();
  });

  const quickstartSeen = (): boolean =>
    localStorage.getItem('gridfinity-designer-quickstart-seen') !== null;

  it('renders the chooser and not the quick-start', () => {
    render(<DesignerPage />);
    expect(
      screen.getByRole('dialog', { name: 'What did you come here to make?' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /design a custom bin/i })).not.toBeInTheDocument();
  });

  it('"A drawer layout" marks the chooser seen, records the choice and opens the planner', () => {
    render(<DesignerPage />);
    fireEvent.click(screen.getByRole('button', { name: 'A drawer layout' }));
    expect(markChooserSeen).toHaveBeenCalledTimes(1);
    expect(trackEvent).toHaveBeenCalledWith('first_visit_choice', { choice: 'layout' });
    expect(navigateToPlanner).toHaveBeenCalledTimes(1);
    expect(navigateToBaseplate).not.toHaveBeenCalled();
  });

  it('"A baseplate" opens the Baseplate page', () => {
    render(<DesignerPage />);
    fireEvent.click(screen.getByRole('button', { name: 'A baseplate' }));
    expect(trackEvent).toHaveBeenCalledWith('first_visit_choice', { choice: 'baseplate' });
    expect(navigateToBaseplate).toHaveBeenCalledTimes(1);
    expect(navigateToPlanner).not.toHaveBeenCalled();
  });

  it('"A custom bin" records the choice and does not navigate', () => {
    render(<DesignerPage />);
    fireEvent.click(screen.getByRole('button', { name: 'A custom bin' }));
    expect(markChooserSeen).toHaveBeenCalledTimes(1);
    expect(trackEvent).toHaveBeenCalledWith('first_visit_choice', { choice: 'bin' });
    expect(navigateToPlanner).not.toHaveBeenCalled();
    expect(navigateToBaseplate).not.toHaveBeenCalled();
    expect(quickstartSeen()).toBe(false);
  });

  it('"Nothing yet, I want to explore" points at the tool switcher', () => {
    render(<DesignerPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Nothing yet, I want to explore' }));
    expect(trackEvent).toHaveBeenCalledWith('first_visit_choice', { choice: 'explore' });
    expect(screen.getByRole('tablist', { name: 'Active tool' })).toHaveClass('tool-switcher-glow');
  });

  it('a first edit while the chooser shows records edited and marks the quick-start seen', () => {
    render(<DesignerPage />);
    act(() => {
      useDesignerStore.setState({
        history: { past: [{ params: DEFAULT_BIN_PARAMS, mesh: null }], future: [] },
      });
    });
    expect(markChooserSeen).toHaveBeenCalledTimes(1);
    expect(trackEvent).toHaveBeenCalledWith('first_visit_choice', { choice: 'edited' });
    expect(trackEvent).toHaveBeenCalledWith('designer_quickstart_dismissed', {
      method: 'chooser',
    });
    expect(trackEvent).not.toHaveBeenCalledWith('designer_quickstart_dismissed', {
      method: 'first_edit',
    });
    expect(quickstartSeen()).toBe(true);
  });
});

describe('DesignerPage — the last design does not open', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.mocked(useDesignerInit).mockReturnValue({
      restoreFailed: false,
      retrying: false,
      retry: vi.fn(),
    });
  });

  it('shows the restore message with a Retry that loads the last design again', () => {
    const retry = vi.fn();
    vi.mocked(useDesignerInit).mockReturnValue({ restoreFailed: true, retrying: false, retry });

    render(<DesignerPage />);

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Your last design could not be opened right now.'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
