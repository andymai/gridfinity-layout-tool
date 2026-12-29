import { afterEach, describe, it, expect, beforeEach, onTestFinished, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BinContextMenu } from './BinContextMenu';
import { resetAllStores, createTestBin } from '@/test/testUtils';
import { STAGING_ID } from '@/core/constants';
import { gridUnits, heightUnits, layerId } from '@/core/types';
import { useLayoutStore } from '@/core/store/layout';
import { useMobileStore, useSelectionStore, useViewStore } from '@/core/store';

const PHONE = 390;
const TABLET = 800;
const DESKTOP = 1280;

const designSection = vi.hoisted(() => ({ loads: true }));

// Mock dependencies
vi.mock('@/shared/contexts', () => ({
  useMutations: () => ({
    deleteBin: vi.fn(),
    moveBinToStaging: vi.fn(),
    duplicateBin: vi.fn(),
    updateBin: vi.fn(),
  }),
}));

vi.mock('@/shared/components/ContextMenu', () => ({
  ContextMenuContainer: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="context-menu">{children}</div>
  ),
  ContextMenuItem: ({ label, onClick }: { label: string; onClick: () => void }) => (
    <button data-testid="menu-item" onClick={onClick}>
      {label}
    </button>
  ),
  ContextMenuDivider: () => <div data-testid="divider" />,
}));

vi.mock('@/shared/hooks/useContextMenu', () => ({
  useContextMenu: () => ({ menuRef: { current: null } }),
}));

vi.mock('@/shared/hooks', async () => ({
  ...(await vi.importActual<object>('@/shared/hooks/useResponsive')),
  useExpandToFit: () => ({ expandToFit: vi.fn(), expandBins: vi.fn(), canExpand: true }),
}));

vi.mock('@/i18n', () => ({
  getStaticTranslation: (key: string) => key,
  useTranslation: () => (key: string, params?: Record<string, unknown>) => {
    if (key === 'inspector.bin') return `${params?.width}×${params?.depth} Bin`;
    if (key === 'mobile.contextMenu.minHeight') return `min ${String(params?.height)}u`;
    return key;
  },
}));

vi.mock('@/shared/analytics/useMLTracking', () => ({
  mlTracking: {
    trackDeletion: vi.fn(),
    trackQuickCorrect: vi.fn(),
    trackPlacement: vi.fn(),
    trackBinsDeletion: vi.fn(),
  },
}));

vi.mock('../BinContextMenuDesignSection', () => ({
  BinContextMenuDesignSection: () => {
    if (!designSection.loads) throw new Error('Failed to fetch dynamically imported module');
    return <div data-testid="design-section" />;
  },
}));

describe('BinContextMenu', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
    vi.stubGlobal('innerWidth', PHONE);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows a layer stored at a fraction to two places in the layer picker', () => {
    const { layout } = useLayoutStore.getState();
    useLayoutStore.setState({
      layout: {
        ...layout,
        layers: [
          ...layout.layers,
          { id: layerId('tall'), name: 'Tall', height: heightUnits(80 / 7) },
        ],
      },
    });
    const bin = createTestBin({ layerId: STAGING_ID });
    render(<BinContextMenu bin={bin} position={{ x: 0, y: 0 }} onClose={vi.fn()} />);

    fireEvent.click(screen.getByText('mobile.binMenu.moveToGrid'));
    expect(screen.getByText('min 11.43u')).toBeInTheDocument();
  });

  it('keeps its other items when the design section does not load', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    designSection.loads = false;
    onTestFinished(() => {
      designSection.loads = true;
      logged.mockRestore();
    });
    render(<BinContextMenu bin={createTestBin()} position={{ x: 0, y: 0 }} onClose={vi.fn()} />);

    await waitFor(() => expect(logged).toHaveBeenCalled());
    expect(screen.getAllByTestId('menu-item').length).toBeGreaterThan(0);
    expect(screen.queryByTestId('design-section')).not.toBeInTheDocument();
  });

  it('renders without crashing', () => {
    const bin = createTestBin();
    const onClose = vi.fn();
    render(<BinContextMenu bin={bin} position={{ x: 0, y: 0 }} onClose={onClose} />);
  });

  it('displays bin dimensions in header', () => {
    const bin = createTestBin({ width: gridUnits(2), depth: gridUnits(3) });
    const onClose = vi.fn();
    render(<BinContextMenu bin={bin} position={{ x: 0, y: 0 }} onClose={onClose} />);
    expect(screen.getByText('2×3 Bin')).toBeInTheDocument();
  });

  it('displays bin label when present', () => {
    const bin = createTestBin({ label: 'Test Label' });
    const onClose = vi.fn();
    render(<BinContextMenu bin={bin} position={{ x: 0, y: 0 }} onClose={onClose} />);
    expect(screen.getByText('Test Label')).toBeInTheDocument();
  });

  it('renders context menu container', () => {
    const bin = createTestBin();
    const onClose = vi.fn();
    render(<BinContextMenu bin={bin} position={{ x: 0, y: 0 }} onClose={onClose} />);
    expect(screen.getByTestId('context-menu')).toBeInTheDocument();
  });

  it('offers no Find STL item', () => {
    const bin = createTestBin();
    render(<BinContextMenu bin={bin} position={{ x: 0, y: 0 }} onClose={vi.fn()} />);
    expect(screen.queryByText('stlSearch.findSTL')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'stlSearch.searchFor' })).not.toBeInTheDocument();
  });

  it('renders divider', () => {
    const bin = createTestBin();
    const onClose = vi.fn();
    render(<BinContextMenu bin={bin} position={{ x: 0, y: 0 }} onClose={onClose} />);
    expect(screen.getByTestId('divider')).toBeInTheDocument();
  });

  it('offers expand to fit for a bin on the grid', () => {
    const bin = createTestBin();
    render(<BinContextMenu bin={bin} position={{ x: 0, y: 0 }} onClose={vi.fn()} />);
    expect(screen.getByText('mobile.binMenu.expandToFit')).toBeInTheDocument();
  });

  it('hides expand to fit for a stashed bin', () => {
    const bin = createTestBin({ layerId: STAGING_ID });
    render(<BinContextMenu bin={bin} position={{ x: 0, y: 0 }} onClose={vi.fn()} />);
    expect(screen.queryByText('mobile.binMenu.expandToFit')).not.toBeInTheDocument();
  });

  describe('size lock', () => {
    it('offers to lock an unlocked bin', () => {
      render(<BinContextMenu bin={createTestBin()} position={{ x: 0, y: 0 }} onClose={vi.fn()} />);
      expect(screen.getByText('mobile.binMenu.lockSize')).toBeInTheDocument();
      expect(screen.queryByText('mobile.binMenu.unlockSize')).not.toBeInTheDocument();
    });

    it('offers to unlock a locked bin', () => {
      const bin = createTestBin({ locked: true });
      render(<BinContextMenu bin={bin} position={{ x: 0, y: 0 }} onClose={vi.fn()} />);
      expect(screen.getByText('mobile.binMenu.unlockSize')).toBeInTheDocument();
    });

    it('withdraws rotate and expand to fit from a locked bin', () => {
      const bin = createTestBin({ locked: true });
      render(<BinContextMenu bin={bin} position={{ x: 0, y: 0 }} onClose={vi.fn()} />);
      expect(screen.queryByText('mobile.binMenu.rotate')).not.toBeInTheDocument();
      expect(screen.queryByText('mobile.binMenu.expandToFit')).not.toBeInTheDocument();
    });
  });

  describe('edit properties', () => {
    function editAt(width: number): void {
      vi.stubGlobal('innerWidth', width);
      const bin = createTestBin();
      const onClose = vi.fn();
      render(<BinContextMenu bin={bin} position={{ x: 0, y: 0 }} onClose={onClose} />);
      fireEvent.click(screen.getByText('mobile.binMenu.editProperties'));
      expect(useSelectionStore.getState().selectedBinIds).toEqual([bin.id]);
      expect(onClose).toHaveBeenCalledOnce();
    }

    it('opens the inspector sheet on a phone', () => {
      useViewStore.setState({ rightPanelCollapsed: true });
      editAt(PHONE);
      expect(useMobileStore.getState().activeMobilePanel).toBe('inspector');
      expect(useViewStore.getState().rightPanelCollapsed).toBe(true);
    });

    it('keeps an open inspector sheet open on a phone', () => {
      useMobileStore.setState({ activeMobilePanel: 'inspector' });
      editAt(PHONE);
      expect(useMobileStore.getState().activeMobilePanel).toBe('inspector');
    });

    it.each([TABLET, DESKTOP])('shows the hidden right panel at %i px', (width) => {
      useViewStore.setState({ rightPanelCollapsed: true });
      editAt(width);
      expect(useViewStore.getState().rightPanelCollapsed).toBe(false);
      expect(useMobileStore.getState().activeMobilePanel).toBeNull();
    });

    it.each([
      { width: TABLET, hidden: true },
      { width: TABLET, hidden: false },
      { width: DESKTOP, hidden: true },
      { width: DESKTOP, hidden: false },
    ])('leaves the history tab at $width px (panel hidden: $hidden)', ({ width, hidden }) => {
      useViewStore.setState({ rightPanelCollapsed: hidden, rightPanelTab: 'history' });
      editAt(width);
      expect(useViewStore.getState()).toMatchObject({
        rightPanelCollapsed: false,
        rightPanelTab: 'inspector',
      });
    });

    it('is not offered on a desktop when the inspector already shows', () => {
      vi.stubGlobal('innerWidth', DESKTOP);
      render(<BinContextMenu bin={createTestBin()} position={{ x: 0, y: 0 }} onClose={vi.fn()} />);
      expect(screen.queryByText('mobile.binMenu.editProperties')).not.toBeInTheDocument();
    });

    it('keeps an open right panel open on a tablet', () => {
      editAt(TABLET);
      expect(useViewStore.getState().rightPanelCollapsed).toBe(false);
      expect(useMobileStore.getState().activeMobilePanel).toBeNull();
    });

    it('shows the right panel beside a dock on a desktop', () => {
      useViewStore.setState({ rightPanelCollapsed: true, rightPanelYielded: true });
      editAt(DESKTOP);
      expect(useViewStore.getState()).toMatchObject({
        rightPanelCollapsed: true,
        rightPanelPeek: true,
      });
    });
  });
});
