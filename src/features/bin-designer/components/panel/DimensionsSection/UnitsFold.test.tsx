import { describe, it, expect, beforeEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { UnitsFold } from './UnitsFold';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useLayoutStore } from '@/core/store/layout';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import { resetAllStores } from '@/test/testUtils';

function toggle(): HTMLElement {
  return screen.getByRole('button', { name: /grid and height units/i });
}

describe('UnitsFold', () => {
  beforeEach(() => {
    resetAllStores();
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS },
      ui: { ...DEFAULT_UI_STATE },
    });
  });

  it('is closed by default with the standard units', () => {
    render(<UnitsFold />);
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('42mm grid · 7mm height')).toBeInTheDocument();
  });

  it('holds the grid unit and height unit controls, not the bed or nozzle', () => {
    render(<UnitsFold />);
    fireEvent.click(toggle());
    expect(screen.getByLabelText('Grid unit X')).toBeInTheDocument();
    expect(screen.queryByLabelText('Grid unit Y')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Height unit')).toBeInTheDocument();
    expect(screen.queryByLabelText('Print bed width')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Nozzle size')).not.toBeInTheDocument();
  });

  it('opens by itself when the grid unit is not standard', () => {
    act(() => {
      useLayoutStore.getState().setGridUnitMm(40);
    });
    render(<UnitsFold />);
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText('Grid unit X')).toHaveValue(40);
  });

  it('opens by itself when the height unit is not standard', () => {
    act(() => {
      useLayoutStore.getState().setHeightUnitMm(10);
    });
    render(<UnitsFold />);
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
  });

  it('shows distinct X and Y values when the grid is non-square', () => {
    act(() => {
      useLayoutStore.getState().setGridUnitMmY(40);
    });
    render(<UnitsFold />);
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText('Grid unit X')).toHaveValue(42);
    expect(screen.getByLabelText('Grid unit Y')).toHaveValue(40);
  });

  it('opens when a help jump lands on Dimensions, which wraps it', () => {
    render(
      <div data-help-target="bd-dimensions">
        <UnitsFold />
      </div>
    );
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    act(() => {
      window.dispatchEvent(
        new CustomEvent('help-jump:any', { detail: { controlId: 'bd-dimensions' } })
      );
    });
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
  });
});
