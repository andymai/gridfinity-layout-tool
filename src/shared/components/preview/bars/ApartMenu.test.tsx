import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { LoosePart } from './apartControl';
import { canTakeApart } from './apartControl';
import { ApartMenu } from './ApartMenu';

const lid = (unit: string, onChange = vi.fn()): LoosePart => ({
  id: 'lid',
  name: 'Lid',
  slide: {
    value: 30,
    max: 90,
    unit,
    together: 'Closed',
    apart: 'Open',
    action: 'Lift the lid',
    onChange,
  },
});

describe('ApartMenu', () => {
  it('slides a part away', () => {
    const onChange = vi.fn();
    render(<ApartMenu apart={{ parts: [lid('mm', onChange)] }} />);
    const slider = screen.getByRole('slider', { name: 'Lift the lid' });
    expect(slider).toHaveAttribute('aria-valuetext', '30 mm');
    fireEvent.change(slider, { target: { value: '45' } });
    expect(onChange).toHaveBeenCalledWith(45);
    expect(screen.getByText(/not your print files/)).toBeInTheDocument();
  });

  it('gives an angle without a space', () => {
    render(<ApartMenu apart={{ parts: [lid('°')] }} />);
    expect(screen.getByText('30°')).toBeInTheDocument();
  });

  it('leaves a part out of the view, and offers it again', () => {
    const onHide = vi.fn();
    const row = (hidden: boolean) => (
      <ApartMenu apart={{ parts: [{ ...lid('mm'), hide: { hidden, onChange: onHide } }] }} />
    );
    const { rerender } = render(row(false));
    fireEvent.click(screen.getByRole('button', { name: 'Lid: Hide' }));
    expect(onHide).toHaveBeenLastCalledWith(true);
    rerender(row(true));
    expect(screen.queryByRole('slider')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Lid: Show' }));
    expect(onHide).toHaveBeenLastCalledWith(false);
  });

  it('has no slider for a part that moves along with another', () => {
    const onHide = vi.fn();
    const tray = { id: 'tray', name: 'Tray', hide: { hidden: false, onChange: onHide } };
    render(<ApartMenu apart={{ parts: [lid('mm'), tray] }} />);
    expect(screen.getAllByRole('slider')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Tray: Hide' }));
    expect(onHide).toHaveBeenCalledWith(true);
  });

  it('spreads the pieces of a split model', () => {
    const onChange = vi.fn();
    render(<ApartMenu apart={{ pieces: { apart: false, onChange }, parts: [] }} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Apart' }));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('is of use only with something to take apart', () => {
    expect(canTakeApart({ parts: [] })).toBe(false);
    expect(canTakeApart({ parts: [lid('mm')] })).toBe(true);
    expect(canTakeApart({ parts: [], pieces: { apart: false, onChange: vi.fn() } })).toBe(true);
  });
});
