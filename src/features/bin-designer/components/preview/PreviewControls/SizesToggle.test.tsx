import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import { createUniformGrid } from '@/features/bin-designer/utils/compartments';
import { resetAllStores } from '@/test/testUtils';
import { SizesToggle } from './SizesToggle';

function grid(cols: number, rows: number): void {
  useDesignerStore.setState({
    params: { ...DEFAULT_BIN_PARAMS, compartments: createUniformGrid(cols, rows, 1.2) },
    ui: { ...DEFAULT_UI_STATE },
  });
}

describe('SizesToggle', () => {
  beforeEach(() => resetAllStores());

  it('turns Show all sizes on and off', () => {
    grid(2, 2);
    render(<SizesToggle compact={false} />);
    const toggle = screen.getByRole('button', { name: 'Show all compartment sizes' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(toggle);
    expect(useDesignerStore.getState().ui.showAllCompartmentSizes).toBe(true);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Sizes')).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(useDesignerStore.getState().ui.showAllCompartmentSizes).toBe(false);
  });

  it('keeps to an icon when compact', () => {
    grid(2, 1);
    render(<SizesToggle compact />);
    expect(screen.getByRole('button', { name: 'Show all compartment sizes' })).toBeInTheDocument();
    expect(screen.queryByText('Sizes')).toBeNull();
  });

  it('shows nothing for a bin with one compartment', () => {
    grid(1, 1);
    const { container } = render(<SizesToggle compact={false} />);
    expect(container.firstChild).toBeNull();
  });
});
