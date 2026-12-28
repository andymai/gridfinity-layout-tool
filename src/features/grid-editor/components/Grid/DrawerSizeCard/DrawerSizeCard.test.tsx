import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useSettingsStore } from '@/core/store/settings';
import { resetAllStores } from '@/test/testUtils';
import { DrawerSizeCard } from '@/features/grid-editor/components/Grid/DrawerSizeCard';

function type(label: RegExp, value: string): void {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe('DrawerSizeCard', () => {
  beforeEach(() => {
    resetAllStores();
  });

  it('starts empty, with Set size disabled until both sizes are in range', () => {
    render(<DrawerSizeCard onSet={vi.fn()} onSkip={vi.fn()} />);
    const set = screen.getByRole('button', { name: 'Set size' });

    expect(screen.getByLabelText(/width/i)).toHaveValue('');
    expect(screen.getByLabelText(/depth/i)).toHaveValue('');
    expect(set).toBeDisabled();

    type(/width/i, '330');
    expect(set).toBeDisabled();

    type(/depth/i, '6000');
    expect(set).toBeDisabled();

    type(/depth/i, '500');
    expect(set).toBeEnabled();
  });

  it('sets the size in mm from the button', () => {
    const onSet = vi.fn();
    render(<DrawerSizeCard onSet={onSet} onSkip={vi.fn()} />);

    type(/width/i, '330');
    type(/depth/i, '500');
    fireEvent.click(screen.getByRole('button', { name: 'Set size' }));

    expect(onSet).toHaveBeenCalledExactlyOnceWith(330, 500);
  });

  it('sets the size on Enter in a field', () => {
    const onSet = vi.fn();
    render(<DrawerSizeCard onSet={onSet} onSkip={vi.fn()} />);

    type(/width/i, '330');
    type(/depth/i, '500');
    fireEvent.submit(screen.getByLabelText(/depth/i));

    expect(onSet).toHaveBeenCalledExactlyOnceWith(330, 500);
  });

  it('does not set an incomplete size on Enter', () => {
    const onSet = vi.fn();
    render(<DrawerSizeCard onSet={onSet} onSkip={vi.fn()} />);

    type(/width/i, '330');
    fireEvent.submit(screen.getByLabelText(/width/i));

    expect(onSet).not.toHaveBeenCalled();
  });

  it('takes inches and gives mm', () => {
    useSettingsStore.getState().updateSettings({ measureUnit: 'in' });
    const onSet = vi.fn();
    render(<DrawerSizeCard onSet={onSet} onSkip={vi.fn()} />);

    expect(screen.getByLabelText(/width \(in\)/i)).toBeInTheDocument();
    type(/width/i, '13');
    type(/depth/i, '19,5');
    fireEvent.click(screen.getByRole('button', { name: 'Set size' }));

    expect(onSet).toHaveBeenCalledOnce();
    const [width, depth] = onSet.mock.calls[0] as [number, number];
    expect(width).toBeCloseTo(330.2);
    expect(depth).toBeCloseTo(495.3);
  });

  it('shows the name and the unit of each field', () => {
    useSettingsStore.getState().updateSettings({ measureUnit: 'in' });
    render(<DrawerSizeCard onSet={vi.fn()} onSkip={vi.fn()} />);

    expect(screen.getByText('Measured width')).toBeVisible();
    expect(screen.getByText('Measured depth')).toBeVisible();
    expect(screen.getAllByText('in')).toHaveLength(2);
  });

  it('marks a size outside the limits as invalid', () => {
    useSettingsStore.getState().updateSettings({ measureUnit: 'in' });
    render(<DrawerSizeCard onSet={vi.fn()} onSkip={vi.fn()} />);

    type(/width/i, '330');
    type(/depth/i, '19');

    expect(screen.getByLabelText(/width/i)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText(/depth/i)).not.toHaveAttribute('aria-invalid');
  });

  it('skips', () => {
    const onSkip = vi.fn();
    render(<DrawerSizeCard onSet={vi.fn()} onSkip={onSkip} />);

    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));

    expect(onSkip).toHaveBeenCalledOnce();
  });

  it('keeps the grid and says so for a drawer under the smallest grid', () => {
    const onSet = vi.fn();
    render(<DrawerSizeCard onSet={onSet} onSkip={vi.fn()} />);

    type(/width/i, '20');
    type(/depth/i, '300');
    fireEvent.click(screen.getByRole('button', { name: 'Set size' }));

    expect(onSet).not.toHaveBeenCalled();
    expect(screen.getByText(/No grid fits your drawer/)).toBeInTheDocument();
  });

  it('does not take the focus and is not a modal', () => {
    render(<DrawerSizeCard onSet={vi.fn()} onSkip={vi.fn()} />);

    expect(document.activeElement).toBe(document.body);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
