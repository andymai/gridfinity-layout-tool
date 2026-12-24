import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { LayoutPreviewOverlay } from '.';
import { resetAllStores } from '@/test/testUtils';
import { useLayoutStore } from '@/core/store/layout';
import { gridUnits, heightUnits, mm, binId, layerId, categoryId } from '@/core/types';
import type { InspirationLayout } from '../../types';
import { expectModalHoldsKeyboard } from '@/test/modalKeyboard';

// Mock useResponsive hook
vi.mock('@/shared/hooks', () => ({
  useResponsive: () => ({ isMobile: false }),
}));

vi.mock('@/shared/components/LayoutThumbnail', () => ({
  LayoutThumbnail: () => <div data-testid="layout-thumbnail" />,
}));

// Mock INSPIRATION_LAYOUTS for related layouts
vi.mock('../../data', () => ({
  INSPIRATION_LAYOUTS: [
    {
      id: 'related-1',
      name: 'Related Layout 1',
      theme: 'workshop',
      metrics: {
        binCount: 10,
        layerCount: 1,
        categoryCount: 2,
        labeledBinCount: 5,
        drawerSize: { width: 8, depth: 6, height: 10 },
      },
      layout: {
        name: 'R1',
        drawer: { width: 8, depth: 6, height: 10 },
        layers: [],
        categories: [],
        bins: [],
        gridUnitMm: 42,
        heightUnitMm: 7,
        printBedSize: 256,
      },
    },
    {
      id: 'related-2',
      name: 'Related Layout 2',
      theme: 'workshop',
      metrics: {
        binCount: 15,
        layerCount: 2,
        categoryCount: 3,
        labeledBinCount: 8,
        drawerSize: { width: 10, depth: 8, height: 12 },
      },
      layout: {
        name: 'R2',
        drawer: { width: 10, depth: 8, height: 12 },
        layers: [],
        categories: [],
        bins: [],
        gridUnitMm: 42,
        heightUnitMm: 7,
        printBedSize: 256,
      },
    },
    {
      id: 'kitchen-1',
      name: 'Kitchen Layout',
      theme: 'kitchen',
      metrics: {
        binCount: 8,
        layerCount: 1,
        categoryCount: 2,
        labeledBinCount: 4,
        drawerSize: { width: 10, depth: 8, height: 10 },
      },
      layout: {
        name: 'K1',
        drawer: { width: 10, depth: 8, height: 10 },
        layers: [],
        categories: [],
        bins: [],
        gridUnitMm: 42,
        heightUnitMm: 7,
        printBedSize: 256,
      },
    },
  ],
}));

const createMockLayout = (overrides: Partial<InspirationLayout> = {}): InspirationLayout => ({
  id: 'test-layout',
  name: 'Test Layout',
  theme: 'workshop',
  description: 'A detailed description of the test layout for organizing workshop items.',
  shortDescription: 'A short description',
  metrics: {
    binCount: 12,
    layerCount: 2,
    categoryCount: 3,
    labeledBinCount: 8,
    drawerSize: { width: gridUnits(10), depth: gridUnits(8), height: heightUnits(12) },
  },
  preview: {
    drawerWidth: gridUnits(10),
    drawerDepth: gridUnits(8),
    drawerHeight: heightUnits(12),
    binCount: 12,
    layerCount: 2,
    binMap: [],
  },
  layout: {
    version: '1.0',
    name: 'Test',
    drawer: { width: gridUnits(10), depth: gridUnits(8), height: heightUnits(12) },
    layers: [{ id: layerId('l1'), name: 'Layer 1', height: heightUnits(3) }],
    categories: [{ id: categoryId('c1'), name: 'Cat', color: '#ff0000' }],
    bins: [
      {
        id: binId('b1'),
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        layerId: layerId('l1'),
        category: categoryId('c1'),
        label: 'Screws',
        notes: '',
      },
      {
        id: binId('b2'),
        x: gridUnits(2),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        layerId: layerId('l1'),
        category: categoryId('c1'),
        label: 'Nuts',
        notes: '',
      },
      {
        id: binId('b3'),
        x: gridUnits(4),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        layerId: layerId('l1'),
        category: categoryId('c1'),
        label: 'Bolts',
        notes: '',
      },
    ],
    gridUnitMm: mm(42),
    heightUnitMm: mm(7),
    printBedSize: mm(256),
  },
  tags: ['test'],
  ...overrides,
});

describe('LayoutPreviewOverlay', () => {
  const defaultProps = {
    layout: createMockLayout(),
    onClose: vi.fn(),
    onUseLayout: vi.fn(),
    onSelectRelated: vi.fn(),
    isImporting: false,
  };

  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
    // Set a default drawer size
    const layout = useLayoutStore.getState().layout;
    layout.drawer = { width: gridUnits(10), depth: gridUnits(8), height: heightUnits(12) };
    useLayoutStore.setState({ layout });
  });

  describe('rendering', () => {
    it('renders the layout name as title', () => {
      render(<LayoutPreviewOverlay {...defaultProps} />);

      expect(screen.getByText('Test Layout')).toBeInTheDocument();
    });

    it('renders the description', () => {
      render(<LayoutPreviewOverlay {...defaultProps} />);

      expect(
        screen.getByText('A detailed description of the test layout for organizing workshop items.')
      ).toBeInTheDocument();
    });

    it('renders the theme badge', () => {
      render(<LayoutPreviewOverlay {...defaultProps} />);

      expect(screen.getByText('Workshop')).toBeInTheDocument();
    });

    it('renders layout thumbnail', () => {
      render(<LayoutPreviewOverlay {...defaultProps} />);

      expect(screen.getAllByTestId('layout-thumbnail').length).toBeGreaterThan(0);
    });

    it('has dialog role with aria attributes', () => {
      render(<LayoutPreviewOverlay {...defaultProps} />);

      const dialog = screen.getByRole('dialog', { name: defaultProps.layout.name });
      expect(dialog).toHaveAttribute('aria-modal', 'true');
    });
  });

  describe('metrics display', () => {
    it('displays bin count', () => {
      render(<LayoutPreviewOverlay {...defaultProps} />);

      expect(screen.getByText('12')).toBeInTheDocument();
      expect(screen.getByText('Bins')).toBeInTheDocument();
    });

    it('displays layer count', () => {
      render(<LayoutPreviewOverlay {...defaultProps} />);

      expect(screen.getByText('2')).toBeInTheDocument();
      expect(screen.getByText('Layers')).toBeInTheDocument();
    });

    it('displays category count', () => {
      render(<LayoutPreviewOverlay {...defaultProps} />);

      expect(screen.getByText('3')).toBeInTheDocument();
      expect(screen.getByText('Categories')).toBeInTheDocument();
    });
  });

  describe('drawer comparison', () => {
    it('shows matching drawer message when sizes match', () => {
      // Store drawer matches layout drawer (10x8)
      render(<LayoutPreviewOverlay {...defaultProps} />);

      expect(screen.getByText('Matches your drawer')).toBeInTheDocument();
    });

    it('shows size info when drawer sizes differ', () => {
      // Change store drawer to different size
      const layout = useLayoutStore.getState().layout;
      layout.drawer = { width: gridUnits(12), depth: gridUnits(10), height: heightUnits(15) };
      useLayoutStore.setState({ layout });

      render(<LayoutPreviewOverlay {...defaultProps} />);

      expect(
        screen.getByText((content) => content.includes('10×8') && content.includes('drawer'))
      ).toBeInTheDocument();
      expect(screen.getByText(/420×336mm/)).toBeInTheDocument();
    });

    it('shows comparison when sizes differ', () => {
      const layout = useLayoutStore.getState().layout;
      layout.drawer = { width: gridUnits(15), depth: gridUnits(12), height: heightUnits(18) };
      useLayoutStore.setState({ layout });

      render(<LayoutPreviewOverlay {...defaultProps} />);

      expect(screen.getByText((content) => content.includes('yours: 15×12'))).toBeInTheDocument();
    });
  });

  describe('labeled bins', () => {
    it('displays example items section', () => {
      render(<LayoutPreviewOverlay {...defaultProps} />);

      expect(screen.getByText('Example items')).toBeInTheDocument();
    });

    it('shows labeled bin names', () => {
      render(<LayoutPreviewOverlay {...defaultProps} />);

      expect(screen.getByText('Screws')).toBeInTheDocument();
      expect(screen.getByText('Nuts')).toBeInTheDocument();
      expect(screen.getByText('Bolts')).toBeInTheDocument();
    });

    it('limits display to 8 items', () => {
      const manyBins = Array.from({ length: 12 }, (_, i) => ({
        id: binId(`b${i}`),
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(1),
        depth: gridUnits(1),
        height: heightUnits(3),
        layerId: layerId('l1'),
        category: categoryId('c1'),
        label: `Item ${i + 1}`,
        notes: '',
      }));

      const layoutWithManyBins = createMockLayout({
        layout: {
          ...createMockLayout().layout,
          bins: manyBins,
        },
      });

      render(<LayoutPreviewOverlay {...defaultProps} layout={layoutWithManyBins} />);

      expect(screen.getByText('+4 more')).toBeInTheDocument();
    });

    it('hides example items when no labeled bins', () => {
      const layoutNoLabels = createMockLayout({
        layout: {
          ...createMockLayout().layout,
          bins: [
            {
              id: binId('b1'),
              x: gridUnits(0),
              y: gridUnits(0),
              width: gridUnits(2),
              depth: gridUnits(2),
              height: heightUnits(3),
              layerId: layerId('l1'),
              category: categoryId('c1'),
              label: '',
              notes: '',
            },
          ],
        },
      });

      render(<LayoutPreviewOverlay {...defaultProps} layout={layoutNoLabels} />);

      expect(screen.queryByText('Example items')).not.toBeInTheDocument();
    });
  });

  describe('related layouts', () => {
    it('shows related layouts section', () => {
      render(<LayoutPreviewOverlay {...defaultProps} />);

      expect(
        screen.getByText((content) => content.includes('More') && content.includes('Workshop'))
      ).toBeInTheDocument();
    });

    it('displays related layout names', () => {
      render(<LayoutPreviewOverlay {...defaultProps} />);

      expect(screen.getByText('Related Layout 1')).toBeInTheDocument();
      expect(screen.getByText('Related Layout 2')).toBeInTheDocument();
    });

    it('calls onSelectRelated when clicking related layout', () => {
      const onSelectRelated = vi.fn();
      render(<LayoutPreviewOverlay {...defaultProps} onSelectRelated={onSelectRelated} />);

      fireEvent.click(screen.getByText('Related Layout 1'));

      expect(onSelectRelated).toHaveBeenCalledTimes(1);
    });

    it('hides related section when onSelectRelated not provided', () => {
      render(<LayoutPreviewOverlay {...defaultProps} onSelectRelated={undefined} />);

      expect(screen.queryByText('More Workshop')).not.toBeInTheDocument();
    });

    it('only shows layouts of same theme', () => {
      render(<LayoutPreviewOverlay {...defaultProps} />);

      // Kitchen layout should not appear for workshop theme
      expect(screen.queryByText('Kitchen Layout')).not.toBeInTheDocument();
    });
  });

  describe('interactions', () => {
    it('calls onClose when backdrop is clicked', () => {
      const onClose = vi.fn();
      render(<LayoutPreviewOverlay {...defaultProps} onClose={onClose} />);

      fireEvent.click(screen.getByTestId('dialog-overlay'));

      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('does not close when clicking inside dialog', () => {
      const onClose = vi.fn();
      render(<LayoutPreviewOverlay {...defaultProps} onClose={onClose} />);

      const dialog = screen.getByRole('dialog');
      fireEvent.click(dialog);

      expect(onClose).not.toHaveBeenCalled();
    });

    it('calls onClose when Escape key is pressed', () => {
      const onClose = vi.fn();
      render(<LayoutPreviewOverlay {...defaultProps} onClose={onClose} />);

      fireEvent.keyDown(document, { key: 'Escape' });

      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('calls onClose when back button is clicked', () => {
      const onClose = vi.fn();
      render(<LayoutPreviewOverlay {...defaultProps} onClose={onClose} />);

      fireEvent.click(screen.getByLabelText('Back to gallery'));

      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('calls onUseLayout when CTA button is clicked', () => {
      const onUseLayout = vi.fn();
      render(<LayoutPreviewOverlay {...defaultProps} onUseLayout={onUseLayout} />);

      fireEvent.click(screen.getByText((content) => content.includes('Use as starting point')));

      expect(onUseLayout).toHaveBeenCalledTimes(1);
    });
  });

  describe('import state', () => {
    it('shows normal button when not importing', () => {
      render(<LayoutPreviewOverlay {...defaultProps} isImporting={false} />);

      expect(
        screen.getByText((content) => content.includes('Use as starting point'))
      ).toBeInTheDocument();
      expect(screen.queryByText('Adding...')).not.toBeInTheDocument();
    });

    it('shows loading state when importing', () => {
      render(<LayoutPreviewOverlay {...defaultProps} isImporting={true} />);

      expect(screen.getByText('Adding...')).toBeInTheDocument();
      expect(screen.queryByText('Use as starting point')).not.toBeInTheDocument();
    });

    it('disables button when importing', () => {
      render(<LayoutPreviewOverlay {...defaultProps} isImporting={true} />);

      const button = screen.getByRole('button', { name: /adding/i });
      expect(button).toBeDisabled();
    });
  });

  describe('focus management', () => {
    it('focuses close button on mount', () => {
      render(<LayoutPreviewOverlay {...defaultProps} />);

      const closeButton = screen.getByLabelText('Back to gallery');
      expect(document.activeElement).toBe(closeButton);
    });
  });

  describe('footer', () => {
    it('displays helpful text', () => {
      render(<LayoutPreviewOverlay {...defaultProps} />);

      expect(
        screen.getByText(
          (content) =>
            content.includes('Use as a starting point') &&
            content.includes('customize to fit your items')
        )
      ).toBeInTheDocument();
    });
  });

  it('holds the keyboard', async () => {
    const onClose = vi.fn();
    render(<LayoutPreviewOverlay {...defaultProps} onClose={onClose} />);
    await expectModalHoldsKeyboard(onClose);
  });
});
