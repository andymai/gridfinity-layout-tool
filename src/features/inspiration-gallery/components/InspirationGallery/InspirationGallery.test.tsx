import { describe, it, expect, vi, beforeEach, afterEach, onTestFinished } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { InspirationGallery } from '.';
import { useInteractionStore } from '@/core/store/interaction';
import { useMobileStore } from '@/core/store/mobile';
import { useToastStore } from '@/core/store/toast';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { useLayoutStore } from '@/core/store/layout';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import type { InspirationLayout } from '../../types';
import { expectModalHoldsKeyboard } from '@/test/modalKeyboard';

vi.mock('@/shared/hooks', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useResponsive: () => ({ isMobile: false, viewportWidth: 1280 }),
}));

// Mock analytics. ui.* events are direct trackEvent() calls — they
// don't flow through the CQRS bus.
const mockTrackBinCreated = vi.fn();
const mockTrackGalleryOpened = vi.fn();
const mockTrackGalleryClosed = vi.fn();
const mockTrackTemplateLoadError = vi.fn();
const mockTrackEvent = vi.fn();
vi.mock('@/shared/analytics/posthog', () => ({
  trackEvent: (...args: unknown[]) => mockTrackEvent(...args),
  trackBinCreated: (...args: unknown[]) => mockTrackBinCreated(...args),
  trackGalleryOpened: (...args: unknown[]) => mockTrackGalleryOpened(...args),
  trackGalleryClosed: (...args: unknown[]) => mockTrackGalleryClosed(...args),
  trackTemplateLoadError: (...args: unknown[]) => mockTrackTemplateLoadError(...args),
}));

const mockImportLayoutFromJSON = vi.fn();
const mockSwitchLayout = vi.fn();

vi.mock('@/shared/hooks/useLayoutSwitcher', () => ({
  useLayoutSwitcher: () => ({
    importLayoutFromJSON: mockImportLayoutFromJSON,
    switchLayout: mockSwitchLayout,
  }),
}));

// Mock data - defined inside the mock factory to avoid hoisting issues
vi.mock('../../data', () => {
  const mockLayouts = [
    {
      id: 'workshop-1',
      name: 'Workshop Layout 1',
      theme: 'workshop',
      description: 'A workshop layout',
      shortDescription: 'Workshop desc',
      complexity: 'beginner',
      features: [],
      metrics: {
        binCount: 10,
        layerCount: 1,
        categoryCount: 2,
        labeledBinCount: 5,
        drawerSize: { width: 10, depth: 8, height: 12 },
      },
      preview: {
        drawerWidth: 10,
        drawerDepth: 8,
        drawerHeight: 12,
        binCount: 10,
        layerCount: 1,
        binMap: [],
      },
      layout: {
        name: 'W1',
        drawer: { width: 10, depth: 8, height: 12 },
        layers: [],
        categories: [],
        bins: [],
        gridUnitMm: 42,
        heightUnitMm: 7,
        printBedSize: 256,
      },
      tags: [],
    },
    {
      id: 'workshop-2',
      name: 'Workshop Layout 2',
      theme: 'workshop',
      description: 'Another workshop layout',
      shortDescription: 'Workshop desc 2',
      complexity: 'intermediate',
      features: [],
      metrics: {
        binCount: 15,
        layerCount: 2,
        categoryCount: 3,
        labeledBinCount: 8,
        drawerSize: { width: 12, depth: 10, height: 15 },
      },
      preview: {
        drawerWidth: 12,
        drawerDepth: 10,
        drawerHeight: 15,
        binCount: 15,
        layerCount: 2,
        binMap: [],
      },
      layout: {
        name: 'W2',
        drawer: { width: 12, depth: 10, height: 15 },
        layers: [],
        categories: [],
        bins: [],
        gridUnitMm: 42,
        heightUnitMm: 7,
        printBedSize: 256,
      },
      tags: [],
    },
    {
      id: 'kitchen-1',
      name: 'Kitchen Layout 1',
      theme: 'kitchen',
      description: 'A kitchen layout',
      shortDescription: 'Kitchen desc',
      complexity: 'beginner',
      features: [],
      metrics: {
        binCount: 8,
        layerCount: 1,
        categoryCount: 2,
        labeledBinCount: 4,
        drawerSize: { width: 8, depth: 6, height: 10 },
      },
      preview: {
        drawerWidth: 8,
        drawerDepth: 6,
        drawerHeight: 10,
        binCount: 8,
        layerCount: 1,
        binMap: [],
      },
      layout: {
        name: 'K1',
        drawer: { width: 8, depth: 6, height: 10 },
        layers: [],
        categories: [],
        bins: [],
        gridUnitMm: 42,
        heightUnitMm: 7,
        printBedSize: 256,
      },
      tags: [],
    },
  ];
  return {
    INSPIRATION_LAYOUTS: mockLayouts,
    getLayoutsByTheme: (theme: string) =>
      theme === 'all'
        ? mockLayouts
        : mockLayouts.filter((l: { theme: string }) => l.theme === theme),
  };
});

// Mock child components
vi.mock('../ThemeFilterPills', () => ({
  ThemeFilterPills: ({
    selectedTheme,
    onThemeChange,
    themeCounts,
  }: {
    selectedTheme: string;
    onThemeChange: (theme: string) => void;
    themeCounts: Record<string, number>;
  }) => (
    <div data-testid="theme-filter-pills">
      <button onClick={() => onThemeChange('all')} data-selected={selectedTheme === 'all'}>
        All ({themeCounts.all})
      </button>
      <button
        onClick={() => onThemeChange('workshop')}
        data-selected={selectedTheme === 'workshop'}
      >
        Workshop ({themeCounts.workshop})
      </button>
      <button onClick={() => onThemeChange('kitchen')} data-selected={selectedTheme === 'kitchen'}>
        Kitchen ({themeCounts.kitchen})
      </button>
    </div>
  ),
}));

vi.mock('../LayoutCard', () => ({
  LayoutCard: ({
    layout,
    onClick,
    index,
  }: {
    layout: InspirationLayout;
    onClick: () => void;
    index: number;
  }) => (
    <button
      data-testid={`layout-card-${layout.id}`}
      data-layout-card
      onClick={onClick}
      data-index={index}
    >
      {layout.name}
    </button>
  ),
}));

vi.mock('../LayoutPreviewOverlay', async () => {
  const { Dialog } = await import('@/design-system');
  return {
    LayoutPreviewOverlay: ({
      layout,
      onClose,
      onUseLayout,
      isImporting,
    }: {
      layout: InspirationLayout;
      onClose: () => void;
      onUseLayout: () => void;
      isImporting: boolean;
    }) => (
      <Dialog.Root open onClose={onClose} aria-label="Preview">
        <div data-testid="preview-overlay">
          <div data-testid="preview-layout-name">{layout.name}</div>
          <button onClick={onClose} data-testid="preview-close">
            Back
          </button>
          <button onClick={onUseLayout} disabled={isImporting} data-testid="preview-use">
            {isImporting ? 'Importing...' : 'Use Layout'}
          </button>
        </div>
      </Dialog.Root>
    ),
  };
});

// Spy on store methods
const mockAnnounceToScreenReader = vi.fn();
const mockCloseMobilePanel = vi.fn();
const mockAddToast = vi.fn();

describe('InspirationGallery', () => {
  const defaultProps = {
    isOpen: true,
    onClose: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockImportLayoutFromJSON.mockResolvedValue({ ok: true, value: 'new-layout-id' });
    mockSwitchLayout.mockResolvedValue({ ok: true, value: undefined });
    document.body.style.overflow = '';

    // Spy on store methods
    vi.spyOn(useInteractionStore.getState(), 'announceToScreenReader').mockImplementation(
      mockAnnounceToScreenReader
    );
    vi.spyOn(useMobileStore.getState(), 'closeMobilePanel').mockImplementation(
      mockCloseMobilePanel
    );
    vi.spyOn(useToastStore.getState(), 'addToast').mockImplementation(mockAddToast);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('visibility', () => {
    it('returns null when not open', () => {
      const { container } = render(<InspirationGallery isOpen={false} onClose={vi.fn()} />);

      expect(container.firstChild).toBeNull();
    });

    it('renders content when open', () => {
      render(<InspirationGallery {...defaultProps} />);

      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
  });

  describe('rendering', () => {
    it('renders the title', () => {
      render(<InspirationGallery {...defaultProps} />);

      expect(screen.getByText('Inspiration gallery')).toBeInTheDocument();
    });

    it('renders the subtitle', () => {
      render(<InspirationGallery {...defaultProps} />);

      expect(screen.getByText("See what's possible, then make it yours")).toBeInTheDocument();
    });

    it('renders theme filter pills', () => {
      render(<InspirationGallery {...defaultProps} />);

      expect(screen.getByTestId('theme-filter-pills')).toBeInTheDocument();
    });

    it('renders layout cards', () => {
      render(<InspirationGallery {...defaultProps} />);

      expect(screen.getByTestId('layout-card-workshop-1')).toBeInTheDocument();
      expect(screen.getByTestId('layout-card-workshop-2')).toBeInTheDocument();
      expect(screen.getByTestId('layout-card-kitchen-1')).toBeInTheDocument();
    });

    it('renders layout count in footer', () => {
      render(<InspirationGallery {...defaultProps} />);

      expect(screen.getByText((content) => content.includes('3 layouts'))).toBeInTheDocument();
    });

    it('has close button', () => {
      render(<InspirationGallery {...defaultProps} />);

      expect(screen.getByLabelText('Close')).toBeInTheDocument();
    });

    it('has dialog role with aria attributes', () => {
      render(<InspirationGallery {...defaultProps} />);

      const dialog = screen.getByRole('dialog');
      expect(dialog).toHaveAttribute('aria-modal', 'true');
    });
  });

  describe('theme filtering', () => {
    it('shows all layouts by default', () => {
      render(<InspirationGallery {...defaultProps} />);

      expect(screen.getByTestId('layout-card-workshop-1')).toBeInTheDocument();
      expect(screen.getByTestId('layout-card-workshop-2')).toBeInTheDocument();
      expect(screen.getByTestId('layout-card-kitchen-1')).toBeInTheDocument();
    });

    it('filters layouts when theme changes', async () => {
      render(<InspirationGallery {...defaultProps} />);

      // Click workshop filter
      fireEvent.click(screen.getByText('Workshop (2)'));

      await waitFor(() => {
        expect(screen.getByTestId('layout-card-workshop-1')).toBeInTheDocument();
        expect(screen.getByTestId('layout-card-workshop-2')).toBeInTheDocument();
        expect(screen.queryByTestId('layout-card-kitchen-1')).not.toBeInTheDocument();
      });
    });

    it('updates layout count when filtered', async () => {
      render(<InspirationGallery {...defaultProps} />);

      fireEvent.click(screen.getByText('Workshop (2)'));

      await waitFor(() => {
        expect(
          screen.getByText((content) => content.includes('2 layouts in Workshop'))
        ).toBeInTheDocument();
      });
    });

    it('announces to screen reader when theme changes', async () => {
      render(<InspirationGallery {...defaultProps} />);

      fireEvent.click(screen.getByText('Kitchen (1)'));

      await waitFor(() => {
        expect(mockAnnounceToScreenReader).toHaveBeenCalledWith(expect.stringContaining('Kitchen'));
      });
    });
  });

  describe('modal behavior', () => {
    it('calls onClose when backdrop is clicked', () => {
      const onClose = vi.fn();
      render(<InspirationGallery isOpen={true} onClose={onClose} />);

      fireEvent.click(screen.getByTestId('dialog-overlay'));

      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('does not close when clicking inside modal', () => {
      const onClose = vi.fn();
      render(<InspirationGallery isOpen={true} onClose={onClose} />);

      const dialog = screen.getByRole('dialog');
      fireEvent.click(dialog);

      expect(onClose).not.toHaveBeenCalled();
    });

    it('calls onClose when close button is clicked', () => {
      const onClose = vi.fn();
      render(<InspirationGallery isOpen={true} onClose={onClose} />);

      fireEvent.click(screen.getByLabelText('Close'));

      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('calls onClose when Escape is pressed', () => {
      const onClose = vi.fn();
      render(<InspirationGallery isOpen={true} onClose={onClose} />);

      fireEvent.keyDown(document, { key: 'Escape' });

      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('locks body scroll when open', () => {
      render(<InspirationGallery {...defaultProps} />);

      expect(document.body.style.overflow).toBe('hidden');
    });

    it('restores body scroll when unmounted', () => {
      const { unmount } = render(<InspirationGallery {...defaultProps} />);

      unmount();

      expect(document.body.style.overflow).toBe('');
    });
  });

  describe('preview overlay', () => {
    it('opens preview when card is clicked', async () => {
      render(<InspirationGallery {...defaultProps} />);

      fireEvent.click(screen.getByTestId('layout-card-workshop-1'));

      await waitFor(() => {
        expect(screen.getByTestId('preview-overlay')).toBeInTheDocument();
        expect(screen.getByTestId('preview-layout-name')).toHaveTextContent('Workshop Layout 1');
      });
    });

    it('closes only the preview on the first Escape', async () => {
      const user = userEvent.setup();
      const onClose = vi.fn();
      render(<InspirationGallery isOpen onClose={onClose} />);
      fireEvent.click(screen.getByTestId('layout-card-workshop-1'));
      await screen.findByTestId('preview-overlay');

      await user.keyboard('{Escape}');
      expect(screen.queryByTestId('preview-overlay')).not.toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();

      await user.keyboard('{Escape}');
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('closes preview when close button is clicked', async () => {
      render(<InspirationGallery {...defaultProps} />);

      fireEvent.click(screen.getByTestId('layout-card-workshop-1'));
      await waitFor(() => {
        expect(screen.getByTestId('preview-overlay')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('preview-close'));

      await waitFor(() => {
        expect(screen.queryByTestId('preview-overlay')).not.toBeInTheDocument();
      });
    });
  });

  describe('import flow', () => {
    it('imports layout when use button is clicked', async () => {
      render(<InspirationGallery {...defaultProps} />);

      // Open preview
      fireEvent.click(screen.getByTestId('layout-card-workshop-1'));
      await waitFor(() => {
        expect(screen.getByTestId('preview-overlay')).toBeInTheDocument();
      });

      // Click use layout
      fireEvent.click(screen.getByTestId('preview-use'));

      await waitFor(() => {
        expect(mockImportLayoutFromJSON).toHaveBeenCalledTimes(1);
        expect(mockSwitchLayout).toHaveBeenCalledTimes(1);
      });
    });

    it('adds no copy to the library before it may leave an edited shared layout', async () => {
      onTestFinished(resetAllStores);
      const layout = createTestLayout({ name: 'Bench' });
      useSharedPreviewStore.getState().setSharedLayoutPreview(layout, 'Bench');
      const edited = { ...layout, name: 'Mine' };
      useLayoutStore.setState({ activeLayoutId: SHARED_PREVIEW_ID, layout: edited });
      const onClose = vi.fn();
      render(<InspirationGallery isOpen onClose={onClose} />);
      fireEvent.click(screen.getByTestId('layout-card-workshop-1'));

      for (const leave of [false, true]) {
        fireEvent.click(await screen.findByTestId('preview-use'));
        const { leaveQuestion } = useSharedPreviewStore.getState();
        expect(mockImportLayoutFromJSON).not.toHaveBeenCalled();
        await act(async () => leaveQuestion?.(leave));
        expect(onClose).toHaveBeenCalledTimes(leave ? 1 : 0);
      }
      expect(mockImportLayoutFromJSON).toHaveBeenCalledOnce();
    });

    it('shows success toast on successful import', async () => {
      render(<InspirationGallery {...defaultProps} />);

      fireEvent.click(screen.getByTestId('layout-card-workshop-1'));
      await waitFor(() => {
        expect(screen.getByTestId('preview-overlay')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('preview-use'));

      await waitFor(() => {
        expect(mockAddToast).toHaveBeenCalledWith('Added "Workshop Layout 1"', 'success');
      });
    });

    it('closes gallery after successful import', async () => {
      const onClose = vi.fn();
      render(<InspirationGallery isOpen={true} onClose={onClose} />);

      fireEvent.click(screen.getByTestId('layout-card-workshop-1'));
      await waitFor(() => {
        expect(screen.getByTestId('preview-overlay')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('preview-use'));

      await waitFor(() => {
        expect(onClose).toHaveBeenCalled();
      });
    });

    it('shows error toast on failed import', async () => {
      mockImportLayoutFromJSON.mockResolvedValue({ ok: false, error: { code: 'IMPORT_ERROR' } });

      render(<InspirationGallery {...defaultProps} />);

      fireEvent.click(screen.getByTestId('layout-card-workshop-1'));
      await waitFor(() => {
        expect(screen.getByTestId('preview-overlay')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('preview-use'));

      await waitFor(() => {
        expect(mockAddToast).toHaveBeenCalledWith('Failed to add layout', 'error');
      });
    });

    it('closes mobile panel on import', async () => {
      render(<InspirationGallery {...defaultProps} />);

      fireEvent.click(screen.getByTestId('layout-card-workshop-1'));
      await waitFor(() => {
        expect(screen.getByTestId('preview-overlay')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('preview-use'));

      await waitFor(() => {
        expect(mockCloseMobilePanel).toHaveBeenCalled();
      });
    });
  });

  describe('focus management', () => {
    it('focuses close button on mount', () => {
      render(<InspirationGallery {...defaultProps} />);

      const closeButton = screen.getByLabelText('Close');
      expect(document.activeElement).toBe(closeButton);
    });

    it('announces to screen reader on mount', () => {
      render(<InspirationGallery {...defaultProps} />);

      expect(mockAnnounceToScreenReader).toHaveBeenCalledWith(
        expect.stringContaining('Inspiration Gallery opened')
      );
    });
  });

  describe('grid column slider', () => {
    it('renders grid column slider on desktop', () => {
      render(<InspirationGallery {...defaultProps} />);

      expect(screen.getByLabelText('Grid columns')).toBeInTheDocument();
    });

    it('changes grid columns when slider is moved', () => {
      render(<InspirationGallery {...defaultProps} />);

      const slider = screen.getByLabelText('Grid columns');
      fireEvent.change(slider, { target: { value: '6' } });

      expect(slider).toHaveValue('6');
    });
  });

  describe('layout grid', () => {
    it('has grid role with aria-label', () => {
      render(<InspirationGallery {...defaultProps} />);

      const grid = screen.getByRole('grid', { name: 'Layout gallery' });
      expect(grid).toBeInTheDocument();
    });
  });

  describe('analytics tracking', () => {
    it('tracks gallery_opened on mount', () => {
      render(<InspirationGallery {...defaultProps} />);

      expect(mockTrackGalleryOpened).toHaveBeenCalledWith(3); // Mock has 3 layouts
    });

    it('tracks gallery_filter_changed when theme filter changes', () => {
      render(<InspirationGallery {...defaultProps} />);
      mockTrackEvent.mockClear();

      // Click workshop filter
      fireEvent.click(screen.getByText('Workshop (2)'));

      expect(mockTrackEvent).toHaveBeenCalledWith('ui.featureUsed', {
        feature: 'gallery_filter_workshop',
      });
    });

    it('tracks template_preview when layout card is clicked', () => {
      render(<InspirationGallery {...defaultProps} />);
      mockTrackEvent.mockClear();

      // Click a layout card to preview it
      fireEvent.click(screen.getByTestId('layout-card-workshop-1'));

      expect(mockTrackEvent).toHaveBeenCalledWith('ui.featureUsed', {
        feature: 'template_preview_workshop-1',
      });
    });

    it('tracks template_applied when layout is used', async () => {
      render(<InspirationGallery {...defaultProps} />);

      // Open preview
      fireEvent.click(screen.getByTestId('layout-card-workshop-1'));
      mockTrackEvent.mockClear();

      // Click "Use Layout" button (mocked preview overlay button)
      const useButton = screen.getByTestId('preview-use');
      fireEvent.click(useButton);

      await waitFor(() => {
        expect(mockTrackEvent).toHaveBeenCalledWith('ui.templateApplied', {
          templateId: 'workshop-1',
        });
      });
    });
  });

  it('holds the keyboard', async () => {
    const onClose = vi.fn();
    render(<InspirationGallery isOpen={true} onClose={onClose} />);
    await expectModalHoldsKeyboard(onClose);
  });
});
