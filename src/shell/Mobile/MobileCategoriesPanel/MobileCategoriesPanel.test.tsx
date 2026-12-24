import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useLayoutStore } from '@/core/store';
import { binId } from '@/core/types';
import { MobileCategoriesPanel } from './MobileCategoriesPanel';
import { createTestBin, resetAllStores } from '@/test/testUtils';

vi.mock('@/shared/components/ConfirmDialog', () => ({
  ConfirmDialog: () => <div data-testid="confirm-dialog" />,
}));

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

describe('MobileCategoriesPanel', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
  });

  it('renders without crashing', () => {
    render(<MobileCategoriesPanel />);
  });

  it('displays add category button', () => {
    render(<MobileCategoriesPanel />);
    expect(screen.getByText('categories.addCategory')).toBeInTheDocument();
  });

  it('counts the bins that keep a category from being deleted', () => {
    const { layout } = useLayoutStore.getState();
    const [category] = layout.categories;
    const bins = [1, 2, 3].map((n) =>
      createTestBin({ id: binId(`b${n}`), category: category.id, layerId: layout.layers[0].id })
    );
    useLayoutStore.setState({ layout: { ...layout, bins } });
    render(<MobileCategoriesPanel />);
    fireEvent.click(screen.getAllByRole('button', { name: 'categories.editCategory' })[0]);
    expect(screen.getByRole('button', { name: /common\.delete/ })).toHaveTextContent(
      'common.delete (layers.binCount_other)'
    );
  });
});
