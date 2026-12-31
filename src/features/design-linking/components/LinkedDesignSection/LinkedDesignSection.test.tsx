import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { LinkedDesignSection } from './LinkedDesignSection';
import { resetAllStores, createTestBin } from '@/test/testUtils';
import type { Bin } from '@/core/types';
import { STAGING_ID } from '@/core/constants';
import { binId, designId } from '@/core/types';
import { useLinkedDesign, useBinLinking, useQuickExport, useDesignSizeMatch } from '../../hooks';
import { useDesignThumbnail } from '@/features/bin-designer/hooks/useDesignThumbnail';

vi.mock('../../hooks');
vi.mock('@/features/bin-designer/hooks/useDesignThumbnail', () => ({
  useDesignThumbnail: vi.fn(() => ({ thumbnail: null, isLoading: false })),
}));
vi.mock('../Dialogs/SteppedStackDialog', () => ({
  SteppedStackDialog: ({ bin }: { bin: Bin }) => <p>stack dialog for {bin.id}</p>,
}));
vi.mock('../../store', () => ({
  useLinkingStore: vi.fn((selector) => {
    const state = { showLinkDesignDialog: vi.fn() };
    return selector ? selector(state) : state;
  }),
}));

vi.mock('@/shared/components', () => ({
  ConfirmDialog: ({
    isOpen,
    title,
    onConfirm,
    onCancel,
  }: {
    isOpen: boolean;
    title: string;
    onConfirm: () => void;
    onCancel: () => void;
  }) =>
    isOpen ? (
      <div role="dialog" aria-label={title}>
        <button onClick={onConfirm}>Confirm</button>
        <button onClick={onCancel}>Cancel</button>
      </div>
    ) : null,
}));

vi.mock('@/i18n', () => ({
  useTranslation: () => (key: string, params?: Record<string, unknown>) => {
    if (params) {
      return `${key}:${JSON.stringify(params)}`;
    }
    return key;
  },
}));

function makeBinLinkingMock(): ReturnType<typeof useBinLinking> {
  return {
    linkBin: vi.fn(),
    unlinkBin: vi.fn(),
    unlinkBins: vi.fn(),
    deleteLinkedDesign: vi.fn(),
    editLinkedDesign: vi.fn(),
    createDesignFromBin: vi.fn(),
    promptSyncIfNeeded: vi.fn(),
    executeSyncFromDesign: vi.fn(),
    matchDesignEdgesToDrawer: vi.fn(),
  };
}

describe('LinkedDesignSection', () => {
  const testBin: Bin = createTestBin({ id: binId('bin-1'), linkedDesignId: undefined });

  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();

    // Default mocks
    vi.mocked(useLinkedDesign).mockReturnValue({
      linkedDesign: null,
      isStale: false,
      hasLink: false,
    });

    vi.mocked(useBinLinking).mockReturnValue(makeBinLinkingMock());

    vi.mocked(useQuickExport).mockReturnValue({
      isExporting: false,
      exportToSTL: vi.fn(),
    });
  });

  it('offers Design this bin as the one primary action, beside Link', () => {
    render(<LinkedDesignSection bin={testBin} variant="desktop" />);

    const design = screen.getByRole('button', { name: 'designLinking.inspector.designThisBin' });
    const link = screen.getByRole('button', { name: 'designLinking.inspector.linkExisting' });
    expect(design).toHaveClass('text-on-accent');
    expect(link).not.toHaveClass('text-on-accent');
  });

  it('does not show an experimental badge', () => {
    render(<LinkedDesignSection bin={testBin} variant="desktop" />);
    expect(screen.queryByText('settings.experimental')).not.toBeInTheDocument();
  });

  it('creates a design from the bin with no dialog', () => {
    const createDesignFromBin = vi.fn();
    vi.mocked(useBinLinking).mockReturnValue({ ...makeBinLinkingMock(), createDesignFromBin });

    render(<LinkedDesignSection bin={testBin} variant="desktop" />);
    fireEvent.click(screen.getByText('designLinking.inspector.designThisBin'));

    expect(createDesignFromBin).toHaveBeenCalledWith('bin-1');
  });

  it('shows stale link warning when design is deleted', () => {
    vi.mocked(useLinkedDesign).mockReturnValue({
      linkedDesign: null,
      isStale: true,
      hasLink: true,
    });

    render(<LinkedDesignSection bin={testBin} variant="desktop" />);
    expect(screen.getByText('designLinking.inspector.designDeleted')).toBeInTheDocument();
    expect(screen.getByText('designLinking.inspector.unlink')).toBeInTheDocument();
  });

  describe('stepped stack', () => {
    const linked = (lowFront?: 'front'): void => {
      vi.mocked(useLinkedDesign).mockReturnValue({
        linkedDesign: {
          id: designId('design-1'),
          name: 'Screws',
          width: 2,
          depth: 3,
          height: 5,
          updatedAt: '2026-01-01T00:00:00.000Z',
          ...(lowFront ? { lowFront } : {}),
        },
        isStale: false,
        hasLink: true,
      });
    };
    const open = 'designLinking.steppedStack.open';

    it.each(['desktop', 'mobile'] as const)(
      'opens the dialog for a bin with a low front, on %s',
      async (variant) => {
        linked('front');
        render(<LinkedDesignSection bin={testBin} variant={variant} />);
        expect(screen.queryByText('stack dialog for bin-1')).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: open }));
        expect(await screen.findByText('stack dialog for bin-1')).toBeInTheDocument();
      }
    );

    it('offers no stack while the bin has another size than its design', () => {
      linked('front');
      vi.mocked(useDesignSizeMatch).mockReturnValueOnce({
        binSize: '2×2×5u',
        designSize: '2×3×5u',
        canResize: true,
        resize: vi.fn(),
      });
      render(<LinkedDesignSection bin={testBin} variant="desktop" />);
      expect(screen.queryByRole('button', { name: open })).not.toBeInTheDocument();
    });

    it('offers no stack for a bin with four full walls', () => {
      linked();
      render(<LinkedDesignSection bin={testBin} variant="desktop" />);
      expect(screen.queryByRole('button', { name: open })).not.toBeInTheDocument();
    });

    it('offers no stack for a bin in the stash', () => {
      linked('front');
      const stashed = { ...testBin, layerId: STAGING_ID };
      render(<LinkedDesignSection bin={stashed} variant="desktop" />);
      expect(screen.queryByRole('button', { name: open })).not.toBeInTheDocument();
    });
  });

  it('renders linked design with thumbnail and actions', () => {
    vi.mocked(useDesignThumbnail).mockReturnValue({
      thumbnail: 'data:image/png;base64,abc123',
      isLoading: false,
    });
    vi.mocked(useLinkedDesign).mockReturnValue({
      linkedDesign: {
        id: designId('design-1'),
        name: 'My Design',
        width: 2,
        depth: 3,
        height: 5,
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      isStale: false,
      hasLink: true,
    });

    render(<LinkedDesignSection bin={testBin} variant="desktop" />);

    expect(screen.getByText('My Design')).toBeInTheDocument();
    expect(screen.getByText(/2×3×5u/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'designLinking.inspector.editDesign' })).toHaveClass(
      'text-on-accent'
    );
    expect(screen.getByRole('button', { name: 'common.export' })).not.toHaveClass('text-on-accent');

    const img = screen.getByRole('img', { name: 'My Design' });
    expect(img).toHaveAttribute('src', 'data:image/png;base64,abc123');
  });

  it('exports the design as this bin prints it', () => {
    const exportToSTL = vi.fn();
    vi.mocked(useQuickExport).mockReturnValue({ isExporting: false, exportToSTL });
    vi.mocked(useLinkedDesign).mockReturnValue({
      linkedDesign: {
        id: designId('design-1'),
        name: 'My Design',
        width: 2,
        depth: 3,
        height: 5,
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      isStale: false,
      hasLink: true,
    });

    const bin = { ...testBin, label: 'Screws' };
    render(<LinkedDesignSection bin={bin} variant="desktop" />);
    fireEvent.click(screen.getByText('common.export'));

    expect(exportToSTL).toHaveBeenCalledWith(designId('design-1'), 'My Design', bin);
  });

  it('shows placeholder thumbnail when no thumbnail available', () => {
    vi.mocked(useLinkedDesign).mockReturnValue({
      linkedDesign: {
        id: designId('design-1'),
        name: 'My Design',
        width: 2,
        depth: 3,
        height: 5,
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      isStale: false,
      hasLink: true,
    });

    render(<LinkedDesignSection bin={testBin} variant="desktop" />);
    expect(screen.getByText('My Design')).toBeInTheDocument();
  });

  it('uses mobile-specific styling when variant is mobile', () => {
    vi.mocked(useLinkedDesign).mockReturnValue({
      linkedDesign: {
        id: designId('design-1'),
        name: 'Mobile Design',
        width: 2,
        depth: 3,
        height: 5,
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      isStale: false,
      hasLink: true,
    });

    render(<LinkedDesignSection bin={testBin} variant="mobile" />);
    expect(screen.getByText('Mobile Design')).toBeInTheDocument();
  });

  it('opens overflow menu and shows unlink and delete options', () => {
    vi.mocked(useLinkedDesign).mockReturnValue({
      linkedDesign: {
        id: designId('design-1'),
        name: 'My Design',
        width: 2,
        depth: 3,
        height: 5,
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      isStale: false,
      hasLink: true,
    });

    render(<LinkedDesignSection bin={testBin} variant="desktop" />);

    const moreButton = screen.getByTitle('common.moreOptions');
    fireEvent.click(moreButton);

    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  // Wiring guard: the menu role advertises arrow traversal, so the shared
  // keyboard hook must stay attached.
  it('focuses the first item on open and traverses with the arrow keys', async () => {
    vi.mocked(useLinkedDesign).mockReturnValue({
      linkedDesign: {
        id: designId('design-1'),
        name: 'My Design',
        width: 2,
        depth: 3,
        height: 5,
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      isStale: false,
      hasLink: true,
    });

    render(<LinkedDesignSection bin={testBin} variant="desktop" />);
    fireEvent.click(screen.getByTitle('common.moreOptions'));

    const items = screen.getAllByRole('menuitem');
    await waitFor(() => expect(items[0]).toHaveFocus());
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowDown' });
    expect(items[1]).toHaveFocus();
  });

  describe('size that differs from the design', () => {
    beforeEach(() => {
      vi.mocked(useLinkedDesign).mockReturnValue({
        linkedDesign: {
          id: designId('design-1'),
          name: 'My Design',
          width: 3,
          depth: 2,
          height: 3,
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
        isStale: false,
        hasLink: true,
      });
    });

    it('says the bin prints at its design size and resizes it on request', () => {
      const resize = vi.fn();
      vi.mocked(useDesignSizeMatch).mockReturnValue({
        binSize: '2×2×3u',
        designSize: '3×2×3u',
        canResize: true,
        resize,
      });

      render(<LinkedDesignSection bin={testBin} variant="desktop" />);

      expect(
        screen.getByText('designLinking.inspector.sizeMismatch:{"bin":"2×2×3u","design":"3×2×3u"}')
      ).toBeInTheDocument();
      fireEvent.click(
        screen.getByRole('button', {
          name: 'designLinking.inspector.matchDesignSize:{"design":"3×2×3u"}',
        })
      );
      expect(resize).toHaveBeenCalledOnce();
    });

    it('says there is no room instead of offering a resize that cannot fit', () => {
      vi.mocked(useDesignSizeMatch).mockReturnValue({
        binSize: '2×2×3u',
        designSize: '3×2×3u',
        canResize: false,
        resize: vi.fn(),
      });

      render(<LinkedDesignSection bin={testBin} variant="desktop" />);

      expect(screen.getByText('designLinking.inspector.sizeMismatchNoRoom')).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /designLinking.inspector.matchDesignSize/ })
      ).not.toBeInTheDocument();
    });

    it('shows nothing when the bin matches its design', () => {
      vi.mocked(useDesignSizeMatch).mockReturnValue(null);

      render(<LinkedDesignSection bin={testBin} variant="desktop" />);

      expect(screen.queryByText(/designLinking.inspector.sizeMismatch/)).not.toBeInTheDocument();
    });
  });
});
