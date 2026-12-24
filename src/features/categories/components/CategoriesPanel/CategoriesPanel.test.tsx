import type * as DesignSystem from '@/design-system';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { CategoriesPanel } from '@/features/categories/components/CategoriesPanel';
import { useLayoutStore, useSettingsStore } from '@/core/store';
import { CONSTRAINTS, DEFAULT_CATEGORIES } from '@/core/constants';
import { useSelectionStore } from '@/core/store/selection';
import { resetAllStores } from '@/test/testUtils';
import { findClassesWithoutCss } from '@/test/tailwindClasses';
import { categoryId, gridUnits, heightUnits, layerId, mm } from '@/core/types';
import { layoutCommands } from '@/test/layoutCommands';

// Mock ConfirmDialog to simplify testing
vi.mock('@/shared/components/ConfirmDialog', () => ({
  ConfirmDialog: ({
    isOpen,
    onConfirm,
    onCancel,
    title,
  }: {
    isOpen: boolean;
    onConfirm: () => void;
    onCancel: () => void;
    title: string;
  }) =>
    isOpen ? (
      <div data-testid="confirm-dialog">
        <span>{title}</span>
        <button onClick={onConfirm}>Confirm</button>
        <button onClick={onCancel}>Cancel</button>
      </div>
    ) : null,
}));

// Mock Collapsible to show content directly
vi.mock('@/design-system', async () => ({
  ...(await vi.importActual<typeof DesignSystem>('@/design-system')),
  Collapsible: ({
    children,
    title,
    actions,
  }: {
    children: React.ReactNode;
    title: string;
    actions?: React.ReactNode;
  }) => (
    <div>
      <div className="flex">
        <span>{title}</span>
        {actions}
      </div>
      {children}
    </div>
  ),
}));

describe('CategoriesPanel', () => {
  beforeEach(() => {
    resetAllStores();

    // Set up initial layout state
    useLayoutStore.setState({
      layout: {
        version: '1.0',
        name: 'Test',
        drawer: { width: gridUnits(10), depth: gridUnits(8), height: heightUnits(12) },
        printBedSize: mm(256),
        gridUnitMm: mm(42),
        heightUnitMm: mm(7),
        categories: [
          { id: categoryId('coral'), name: 'Coral', color: '#FF6B6B' },
          { id: categoryId('sky'), name: 'Sky', color: '#38bdf8' },
        ],
        layers: [{ id: layerId('layer1'), name: 'Layer 1', height: heightUnits(3) }],
        bins: [],
      },
    });

    useSelectionStore.setState({
      activeCategoryId: categoryId('coral'),
      selectedBinIds: [],
    });
  });

  describe('rendering', () => {
    it('displays section title', () => {
      render(<CategoriesPanel />);

      expect(screen.getByText('Categories')).toBeInTheDocument();
    });

    it('opens the colors of a category as a named group that the swatch controls', () => {
      render(<CategoriesPanel />);
      const swatch = screen.getAllByRole('button', { name: 'Change color' })[0];
      expect(swatch).not.toHaveAttribute('aria-haspopup');
      expect(swatch).toHaveAttribute('aria-expanded', 'false');

      fireEvent.click(swatch);

      expect(swatch).toHaveAttribute('aria-expanded', 'true');
      const colors = screen.getByRole('group', { name: 'Change color' });
      expect(swatch).toHaveAttribute('aria-controls', colors.id);
    });

    it('displays all categories', () => {
      render(<CategoriesPanel />);

      expect(screen.getByText('Coral')).toBeInTheDocument();
      expect(screen.getByText('Sky')).toBeInTheDocument();
    });

    it('shows add category button', () => {
      render(<CategoriesPanel />);

      expect(screen.getByLabelText('Add category')).toBeInTheDocument();
    });

    it('shows active indicator on selected category', () => {
      const { container } = render(<CategoriesPanel />);

      // Active category should have checkmark SVG
      const coralRow = container.querySelector('[class*="bg-[var(--bg-active)]"]');
      expect(coralRow).toBeInTheDocument();
    });
  });

  describe('category selection', () => {
    it('sets active category on click', () => {
      render(<CategoriesPanel />);

      fireEvent.click(screen.getByText('Sky'));

      expect(useSelectionStore.getState().activeCategoryId).toBe('sky');
    });

    it('updates selected bins when bins are selected', () => {
      // Add a bin and select it
      const { addBin } = layoutCommands;
      addBin({
        layerId: layerId('layer1'),
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId('coral'),
        label: '',
        notes: '',
      });
      const binId = useLayoutStore.getState().layout.bins[0].id;
      useSelectionStore.setState({ selectedBinIds: [binId] });

      render(<CategoriesPanel />);
      fireEvent.click(screen.getByText('Sky'));

      // Bin category should be updated
      expect(useLayoutStore.getState().layout.bins[0].category).toBe('sky');
    });
  });

  describe('row buttons on touch screens', () => {
    it('hides Edit and Delete until hover only where the device can hover', async () => {
      render(<CategoriesPanel />);

      for (const button of [
        screen.getByRole('button', { name: 'Edit Coral' }),
        screen.getByRole('button', { name: 'Delete Coral' }),
      ]) {
        expect(button).toHaveClass(
          '[@media(hover:hover)]:opacity-0',
          'group-hover:opacity-100',
          'focus-visible:opacity-100'
        );
        expect(button).not.toHaveClass('opacity-0');
        expect(await findClassesWithoutCss(button.classList)).toEqual([]);
      }
    });
  });

  describe('save as defaults', () => {
    const pin = (): HTMLElement | null =>
      screen.queryByRole('button', { name: 'Save as defaults' });
    const useCategories = (categories: typeof DEFAULT_CATEGORIES): void => {
      const layout = useLayoutStore.getState().layout;
      useLayoutStore.setState({ layout: { ...layout, categories } });
    };

    it('hides the pin while the categories equal the ones that new layouts get', () => {
      useCategories(DEFAULT_CATEGORIES.map((c) => ({ ...c })));
      render(<CategoriesPanel />);

      expect(pin()).not.toBeInTheDocument();
    });

    it('compares with the saved defaults, not the built-in ones', () => {
      const saved = useLayoutStore.getState().layout.categories.map((c) => ({ ...c }));
      useSettingsStore.getState().saveCategoriesAsDefaults(saved);
      render(<CategoriesPanel />);

      expect(pin()).not.toBeInTheDocument();
    });

    it('reads a color in another case as the same color', () => {
      useCategories(DEFAULT_CATEGORIES.map((c) => ({ ...c, color: c.color.toUpperCase() })));
      render(<CategoriesPanel />);

      expect(pin()).not.toBeInTheDocument();
    });

    it('offers the pin once the categories differ, and hides it after the save', () => {
      render(<CategoriesPanel />);
      const button = pin();
      expect(button).toBeInTheDocument();

      if (button) fireEvent.click(button);
      fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

      expect(useSettingsStore.getState().settings.defaultCategories?.map((c) => c.name)).toEqual([
        'Coral',
        'Sky',
      ]);
      expect(pin()).not.toBeInTheDocument();
    });

    it('offers the pin once an edit in the panel makes the categories differ', () => {
      useCategories(DEFAULT_CATEGORIES.map((c) => ({ ...c })));
      render(<CategoriesPanel />);
      expect(pin()).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Add category' }));

      expect(pin()).toBeInTheDocument();
    });

    it('moves focus to Add category after the save takes the pin away', async () => {
      render(<CategoriesPanel />);
      const button = pin();
      if (!button) throw new Error('pin expected');
      button.focus();
      fireEvent.click(button);
      fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Add category' })).toHaveFocus()
      );
    });

    it('moves focus to the group header after the save when the panel holds the most categories', async () => {
      useCategories(
        Array.from({ length: CONSTRAINTS.CATEGORIES_MAX }, (_, i) => ({
          id: categoryId(`full-${i}`),
          name: `Category ${i + 1}`,
          color: '#3b82f6',
        }))
      );
      const { container } = render(<CategoriesPanel />);
      expect(screen.getByRole('button', { name: 'Add category' })).toBeDisabled();
      const button = pin();
      if (!button) throw new Error('pin expected');
      button.focus();
      fireEvent.click(button);
      fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

      await waitFor(() =>
        expect(document.activeElement).toBe(container.querySelector('button:not(:disabled)'))
      );
      expect(document.activeElement).toHaveAttribute('aria-expanded');
    });

    it('offers the pin when only the order differs', () => {
      useCategories(DEFAULT_CATEGORIES.map((c) => ({ ...c })).reverse());
      render(<CategoriesPanel />);

      expect(pin()).toBeInTheDocument();
    });
  });

  describe('add category', () => {
    it('adds a new category when button clicked', () => {
      render(<CategoriesPanel />);

      fireEvent.click(screen.getByLabelText('Add category'));

      const categories = useLayoutStore.getState().layout.categories;
      expect(categories).toHaveLength(3);
      expect(categories[2].name).toBe('New Category');
    });

    it('enters edit mode for new category', () => {
      render(<CategoriesPanel />);

      fireEvent.click(screen.getByLabelText('Add category'));

      // Should show input field for editing
      expect(screen.getByDisplayValue('New Category')).toBeInTheDocument();
    });
  });

  describe('edit category', () => {
    it('enters edit mode on double click', () => {
      render(<CategoriesPanel />);

      // Double-click the category name button (not the edit icon)
      const categoryButton = screen.getByRole('button', {
        name: /Coral \(selected for new bins\)/i,
      });
      fireEvent.doubleClick(categoryButton);

      // Should show input field
      expect(screen.getByDisplayValue('Coral')).toBeInTheDocument();
    });

    it('enters edit mode on edit icon click', () => {
      render(<CategoriesPanel />);

      // Click the edit icon button
      const editButton = screen.getByRole('button', { name: /Edit Coral/i });
      fireEvent.click(editButton);

      // Should show input field
      expect(screen.getByDisplayValue('Coral')).toBeInTheDocument();
    });

    it('updates category name', () => {
      render(<CategoriesPanel />);

      // Enter edit mode via edit icon
      const editButton = screen.getByRole('button', { name: /Edit Coral/i });
      fireEvent.click(editButton);

      // Change name
      const input = screen.getByDisplayValue('Coral');
      fireEvent.change(input, { target: { value: 'New Name' } });

      expect(useLayoutStore.getState().layout.categories[0].name).toBe('New Name');
    });

    it('exits edit mode on Enter key', () => {
      render(<CategoriesPanel />);

      // Enter edit mode via edit icon
      const editButton = screen.getByRole('button', { name: /Edit Coral/i });
      fireEvent.click(editButton);

      // Press Enter
      const input = screen.getByDisplayValue('Coral');
      fireEvent.keyDown(input, { key: 'Enter' });

      // Should exit edit mode (no input visible)
      expect(screen.queryByDisplayValue('Coral')).not.toBeInTheDocument();
    });

    it('exits edit mode on Escape key', async () => {
      vi.useFakeTimers();
      try {
        render(<CategoriesPanel />);

        // Enter edit mode via edit icon
        const editButton = screen.getByRole('button', { name: /Edit Coral/i });
        fireEvent.click(editButton);

        // Wait for the click-outside listener to be attached (50ms delay)
        await vi.advanceTimersByTimeAsync(100);

        // Press Escape on the document (the listener is attached to document)
        fireEvent.keyDown(document, { key: 'Escape' });

        // Should exit edit mode (input should no longer be visible)
        expect(screen.queryByDisplayValue('Coral')).not.toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('delete category', () => {
    it('shows confirmation dialog when deleting category', () => {
      // Add third category so we can delete
      layoutCommands.addCategory({ name: 'Third', color: '#00FF00' });

      render(<CategoriesPanel />);

      // Enter edit mode for the third category via edit icon
      const editButton = screen.getByRole('button', { name: /Edit Third/i });
      fireEvent.click(editButton);

      fireEvent.click(screen.getByText('Delete'));

      // Confirm dialog should appear
      expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument();
    });

    // The confirmation sits outside the edit row, so its clicks and an Escape
    // read as leaving the edit unless the panel stands down. Each case waits
    // out the 50ms the panel takes to re-arm after the confirmation opens.
    async function openConfirmation(): Promise<void> {
      layoutCommands.addCategory({ name: 'Third', color: '#00FF00' });
      render(<CategoriesPanel />);
      fireEvent.click(screen.getByRole('button', { name: /Edit Third/i }));
      await vi.advanceTimersByTimeAsync(100);
      fireEvent.click(screen.getByText('Delete'));
      await vi.advanceTimersByTimeAsync(100);
    }

    it('keeps the edit open when Escape is pressed behind the confirmation', async () => {
      vi.useFakeTimers();
      try {
        await openConfirmation();
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(screen.getByDisplayValue('Third')).toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    });

    it('keeps the edit open when the confirmation is cancelled', async () => {
      vi.useFakeTimers();
      try {
        await openConfirmation();
        const cancel = screen.getByText('Cancel');
        fireEvent.mouseDown(cancel);
        fireEvent.click(cancel);
        expect(screen.queryByTestId('confirm-dialog')).toBeNull();
        expect(screen.getByDisplayValue('Third')).toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    });

    it('deletes category on confirm', () => {
      layoutCommands.addCategory({ name: 'Third', color: '#00FF00' });

      render(<CategoriesPanel />);

      // Enter edit mode and delete via edit icon
      const editButton = screen.getByRole('button', { name: /Edit Third/i });
      fireEvent.click(editButton);
      fireEvent.click(screen.getByText('Delete'));

      // Confirm deletion
      fireEvent.click(screen.getByText('Confirm'));

      expect(useLayoutStore.getState().layout.categories).toHaveLength(2);
    });

    it('prevents deleting category with bins', () => {
      // Add bin using coral category
      layoutCommands.addBin({
        layerId: layerId('layer1'),
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId('coral'),
        label: '',
        notes: '',
      });

      render(<CategoriesPanel />);

      // Enter edit mode for coral via edit icon
      const editButton = screen.getByRole('button', { name: /Edit Coral/i });
      fireEvent.click(editButton);

      // Delete button should not be visible when category has bins
      expect(screen.queryByText('Delete')).not.toBeInTheDocument();
    });

    it('prevents deleting last category', () => {
      // Set to only have one category
      useLayoutStore.setState({
        layout: {
          ...useLayoutStore.getState().layout,
          categories: [{ id: categoryId('coral'), name: 'Coral', color: '#FF6B6B' }],
        },
      });

      render(<CategoriesPanel />);

      // Enter edit mode via edit icon
      const editButton = screen.getByRole('button', { name: /Edit Coral/i });
      fireEvent.click(editButton);

      // Delete button should not be visible when it's the last category
      expect(screen.queryByText('Delete')).not.toBeInTheDocument();
    });
  });

  describe('bin count badges', () => {
    it('shows bin count for categories with bins', () => {
      // Add bins
      layoutCommands.addBin({
        layerId: layerId('layer1'),
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId('coral'),
        label: '',
        notes: '',
      });
      layoutCommands.addBin({
        layerId: layerId('layer1'),
        x: gridUnits(2),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId('coral'),
        label: '',
        notes: '',
      });

      render(<CategoriesPanel />);

      // Should show count of 2 for coral
      expect(screen.getByTitle('2 bins use this category')).toBeInTheDocument();
    });

    it('draws the selected row count in the secondary tone, which stays readable on its fill', () => {
      for (const [x, category] of [
        [0, 'coral'],
        [2, 'sky'],
      ] as const) {
        layoutCommands.addBin({
          layerId: layerId('layer1'),
          x: gridUnits(x),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId(category),
          label: '',
          notes: '',
        });
      }

      render(<CategoriesPanel />);

      const [selected, other] = screen.getAllByTitle('1 bin uses this category');
      expect(selected).toHaveClass('text-content-secondary');
      expect(other).toHaveClass('text-content-tertiary');
    });

    it('does not render badges for categories without bins', () => {
      render(<CategoriesPanel />);

      // Both categories have no bins, no badges should be rendered
      expect(screen.queryByTitle('No bins use this category')).not.toBeInTheDocument();
      // Also verify no bin count badges exist at all (they only render when binCount > 0)
      expect(screen.queryByTitle(/bins? uses? this category/)).not.toBeInTheDocument();
    });
  });
});
