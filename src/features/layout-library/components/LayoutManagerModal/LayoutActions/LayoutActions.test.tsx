import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { LayoutActions } from '@/features/layout-library/components/LayoutManagerModal/LayoutActions';
import type { LayoutEntry } from '@/core/types';
import { gridUnits, heightUnits, layoutId } from '@/core/types';

function createTestEntry(overrides: Partial<LayoutEntry> = {}): LayoutEntry {
  return {
    id: layoutId('test-layout'),
    name: 'Test Layout',
    createdAt: Date.now() - 1000000,
    modifiedAt: Date.now(),
    preview: {
      drawerWidth: gridUnits(10),
      drawerDepth: gridUnits(8),
      drawerHeight: heightUnits(12),
      binCount: 5,
      layerCount: 1,
    },
    ...overrides,
  };
}

describe('LayoutActions', () => {
  const mockOnCopyLink = vi.fn();
  const mockOnDownload = vi.fn();
  const mockOnRename = vi.fn();
  const mockOnDuplicate = vi.fn();
  const mockOnDelete = vi.fn();

  const defaultProps = {
    entry: createTestEntry(),
    isOnlyLayout: false,
    onCopyLink: mockOnCopyLink,
    onDownload: mockOnDownload,
    onRename: mockOnRename,
    onDuplicate: mockOnDuplicate,
    onDelete: mockOnDelete,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('rendering', () => {
    it('renders download button', () => {
      render(<LayoutActions {...defaultProps} />);

      expect(screen.getByLabelText('Download Test Layout')).toBeInTheDocument();
    });

    it('renders overflow menu button', () => {
      render(<LayoutActions {...defaultProps} />);

      expect(screen.getByLabelText('More actions for Test Layout')).toBeInTheDocument();
    });
  });

  describe('icon button actions', () => {
    it('calls onDownload when download button clicked', () => {
      render(<LayoutActions {...defaultProps} />);

      fireEvent.click(screen.getByLabelText('Download Test Layout'));

      expect(mockOnDownload).toHaveBeenCalledOnce();
    });
  });

  describe('overflow menu', () => {
    it('opens menu when overflow button clicked', () => {
      render(<LayoutActions {...defaultProps} />);

      fireEvent.click(screen.getByLabelText('More actions for Test Layout'));

      expect(screen.getByRole('menu')).toBeInTheDocument();
    });

    // Wiring guard: the menu role advertises arrow traversal, so the shared
    // keyboard hook must stay attached.
    it('focuses the first item on open and traverses with the arrow keys', async () => {
      render(<LayoutActions {...defaultProps} />);
      fireEvent.click(screen.getByLabelText('More actions for Test Layout'));

      const items = screen.getAllByRole('menuitem');
      await waitFor(() => expect(items[0]).toHaveFocus());
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowDown' });
      expect(items[1]).toHaveFocus();
    });

    it('shows copy link option', () => {
      render(<LayoutActions {...defaultProps} />);

      fireEvent.click(screen.getByLabelText('More actions for Test Layout'));

      expect(screen.getByRole('menuitem', { name: /Copy link/ })).toBeInTheDocument();
    });

    it('calls onCopyLink when copy link clicked', () => {
      render(<LayoutActions {...defaultProps} />);

      fireEvent.click(screen.getByLabelText('More actions for Test Layout'));
      fireEvent.click(screen.getByRole('menuitem', { name: /Copy link/ }));

      expect(mockOnCopyLink).toHaveBeenCalledOnce();
    });

    it('shows rename option', () => {
      render(<LayoutActions {...defaultProps} />);

      fireEvent.click(screen.getByLabelText('More actions for Test Layout'));

      expect(screen.getByRole('menuitem', { name: /Rename/ })).toBeInTheDocument();
    });

    it('shows duplicate option', () => {
      render(<LayoutActions {...defaultProps} />);

      fireEvent.click(screen.getByLabelText('More actions for Test Layout'));

      expect(screen.getByRole('menuitem', { name: /Duplicate/ })).toBeInTheDocument();
    });

    it('shows delete option when not only layout', () => {
      render(<LayoutActions {...defaultProps} isOnlyLayout={false} />);

      fireEvent.click(screen.getByLabelText('More actions for Test Layout'));

      expect(screen.getByRole('menuitem', { name: /Delete/ })).toBeInTheDocument();
    });

    it('hides delete option when only layout', () => {
      render(<LayoutActions {...defaultProps} isOnlyLayout={true} />);

      fireEvent.click(screen.getByLabelText('More actions for Test Layout'));

      expect(screen.queryByRole('menuitem', { name: /Delete/ })).not.toBeInTheDocument();
    });

    it('calls onRename when rename clicked', () => {
      render(<LayoutActions {...defaultProps} />);

      fireEvent.click(screen.getByLabelText('More actions for Test Layout'));
      fireEvent.click(screen.getByRole('menuitem', { name: /Rename/ }));

      expect(mockOnRename).toHaveBeenCalledOnce();
    });

    it('calls onDuplicate when duplicate clicked', () => {
      render(<LayoutActions {...defaultProps} />);

      fireEvent.click(screen.getByLabelText('More actions for Test Layout'));
      fireEvent.click(screen.getByRole('menuitem', { name: /Duplicate/ }));

      expect(mockOnDuplicate).toHaveBeenCalledOnce();
    });

    it('closes menu after action', () => {
      render(<LayoutActions {...defaultProps} />);

      fireEvent.click(screen.getByLabelText('More actions for Test Layout'));
      fireEvent.click(screen.getByRole('menuitem', { name: /Rename/ }));

      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    });

    it('closes menu when clicking overflow button again', () => {
      render(<LayoutActions {...defaultProps} />);

      // Open menu
      fireEvent.click(screen.getByLabelText('More actions for Test Layout'));
      expect(screen.getByRole('menu')).toBeInTheDocument();

      // Close menu
      fireEvent.click(screen.getByLabelText('More actions for Test Layout'));
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    });
  });

  describe('delete confirmation', () => {
    it('shows confirmation state on first delete click', () => {
      render(<LayoutActions {...defaultProps} />);

      fireEvent.click(screen.getByLabelText('More actions for Test Layout'));
      fireEvent.click(screen.getByRole('menuitem', { name: /Delete/ }));

      expect(screen.getByText('Delete layout')).toBeInTheDocument();
    });

    it('uses the danger variant on a flat red, with both lines in full white', () => {
      render(<LayoutActions {...defaultProps} />);

      fireEvent.click(screen.getByLabelText('More actions for Test Layout'));
      const item = screen.getByRole('menuitem', { name: /Delete/ });
      expect(item).not.toHaveClass('to-danger');
      fireEvent.click(item);

      expect(item).toHaveClass('to-danger', 'text-white', 'bg-none', 'bg-danger');
      expect(item).toHaveClass('hover:brightness-100');
      expect(item).not.toHaveClass('hover:text-content');
      expect(item).not.toHaveClass('bg-gradient-to-b');
      expect(item).not.toHaveClass('hover:brightness-110');
      expect(screen.getByText('5 bins will be deleted').className).not.toMatch(/opacity-|text-on-/);
    });

    it.each([
      [1, '1 bin will be deleted'],
      [2, '2 bins will be deleted'],
    ])('names %i bin(s) in the confirmation', (binCount, message) => {
      render(
        <LayoutActions
          {...defaultProps}
          entry={createTestEntry({ preview: { ...defaultProps.entry.preview, binCount } })}
        />
      );

      fireEvent.click(screen.getByLabelText('More actions for Test Layout'));
      fireEvent.click(screen.getByRole('menuitem', { name: /Delete/ }));

      expect(screen.getByText(message)).toBeInTheDocument();
    });

    it('calls onDelete on second delete click', () => {
      render(<LayoutActions {...defaultProps} />);

      fireEvent.click(screen.getByLabelText('More actions for Test Layout'));
      // First click - enters confirmation
      fireEvent.click(screen.getByRole('menuitem', { name: /Delete/ }));
      // Second click - confirms
      fireEvent.click(screen.getByText('Delete layout'));

      expect(mockOnDelete).toHaveBeenCalledOnce();
    });

    it('does not show confirmation for layouts with 0 bins', () => {
      render(
        <LayoutActions
          {...defaultProps}
          entry={createTestEntry({ preview: { ...defaultProps.entry.preview, binCount: 0 } })}
        />
      );

      fireEvent.click(screen.getByLabelText('More actions for Test Layout'));
      fireEvent.click(screen.getByRole('menuitem', { name: /Delete/ }));

      expect(screen.queryByText(/will be deleted/)).not.toBeInTheDocument();
    });
  });

  describe('click outside', () => {
    it('closes menu when clicking outside', async () => {
      render(<LayoutActions {...defaultProps} />);

      fireEvent.click(screen.getByLabelText('More actions for Test Layout'));
      expect(screen.getByRole('menu')).toBeInTheDocument();

      // Simulate click outside via mousedown
      await act(async () => {
        fireEvent.mouseDown(document.body);
      });

      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    });

    it('resets confirmation state when clicking outside', async () => {
      render(<LayoutActions {...defaultProps} />);

      fireEvent.click(screen.getByLabelText('More actions for Test Layout'));
      fireEvent.click(screen.getByRole('menuitem', { name: /Delete/ }));
      expect(screen.getByText('Delete layout')).toBeInTheDocument();

      // Click outside
      await act(async () => {
        fireEvent.mouseDown(document.body);
      });

      // Reopen menu - should not be in confirmation state
      fireEvent.click(screen.getByLabelText('More actions for Test Layout'));
      expect(screen.queryByText('Delete layout')).not.toBeInTheDocument();
      expect(screen.getByText('Delete')).toBeInTheDocument();
    });
  });

  describe('accessibility', () => {
    it('overflow button has aria-expanded false when closed', () => {
      render(<LayoutActions {...defaultProps} />);

      const button = screen.getByLabelText('More actions for Test Layout');
      expect(button).toHaveAttribute('aria-expanded', 'false');
    });

    it('overflow button has aria-expanded true when open', () => {
      render(<LayoutActions {...defaultProps} />);

      fireEvent.click(screen.getByLabelText('More actions for Test Layout'));

      const button = screen.getByLabelText('More actions for Test Layout');
      expect(button).toHaveAttribute('aria-expanded', 'true');
    });

    it('overflow button has aria-haspopup', () => {
      render(<LayoutActions {...defaultProps} />);

      const button = screen.getByLabelText('More actions for Test Layout');
      expect(button).toHaveAttribute('aria-haspopup', 'menu');
    });
  });
});
