import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ShapePicker } from './ShapePicker';

const OPTIONS = [
  { value: 'a', label: 'Alpha' },
  { value: 'b', label: 'Beta' },
] as const;

describe('ShapePicker', () => {
  it('marks the selected option as checked', () => {
    render(<ShapePicker options={OPTIONS} value="b" onChange={() => {}} ariaLabel="Shape" />);
    expect(screen.getByRole('radiogroup', { name: 'Shape' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Beta' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Alpha' })).toHaveAttribute('aria-checked', 'false');
  });

  it('calls onChange with the clicked value', () => {
    const onChange = vi.fn();
    render(<ShapePicker options={OPTIONS} value="a" onChange={onChange} ariaLabel="Shape" />);
    fireEvent.click(screen.getByRole('radio', { name: 'Beta' }));
    expect(onChange).toHaveBeenCalledWith('b');
  });

  it('moves the choice with the arrow keys and Home/End', () => {
    const onChange = vi.fn();
    render(<ShapePicker options={OPTIONS} value="a" onChange={onChange} ariaLabel="Shape" />);
    fireEvent.keyDown(screen.getByRole('radio', { name: 'Alpha' }), { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith('b');
    fireEvent.keyDown(screen.getByRole('radio', { name: 'Alpha' }), { key: 'End' });
    expect(onChange).toHaveBeenLastCalledWith('b');
  });
});
