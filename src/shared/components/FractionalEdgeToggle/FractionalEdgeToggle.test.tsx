import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { FractionalEdgeToggle } from './FractionalEdgeToggle';

describe('FractionalEdgeToggle', () => {
  const defaultProps = {
    axis: 'x' as const,
    label: 'Width',
    value: 'end' as const,
    onChange: vi.fn(),
    startTitle: 'Place on left',
    startLabel: 'Left',
    endTitle: 'Place on right',
    endLabel: 'Right',
  };

  it('renders label and both buttons', () => {
    render(<FractionalEdgeToggle {...defaultProps} />);
    expect(screen.getByText('Width')).toBeInTheDocument();
    expect(screen.getByText('Left')).toBeInTheDocument();
    expect(screen.getByText('Right')).toBeInTheDocument();
  });

  it('calls onChange with axis and start when start button clicked', () => {
    const onChange = vi.fn();
    render(<FractionalEdgeToggle {...defaultProps} onChange={onChange} />);
    fireEvent.click(screen.getByText('Left'));
    expect(onChange).toHaveBeenCalledWith('x', 'start');
  });

  it('calls onChange with axis and end when end button clicked', () => {
    const onChange = vi.fn();
    render(<FractionalEdgeToggle {...defaultProps} onChange={onChange} />);
    fireEvent.click(screen.getByText('Right'));
    expect(onChange).toHaveBeenCalledWith('x', 'end');
  });

  it('passes axis through to onChange for y axis', () => {
    const onChange = vi.fn();
    render(
      <FractionalEdgeToggle
        {...defaultProps}
        axis="y"
        onChange={onChange}
        startLabel="Bottom"
        endLabel="Top"
      />
    );
    fireEvent.click(screen.getByText('Bottom'));
    expect(onChange).toHaveBeenCalledWith('y', 'start');
  });

  it.each([
    { value: 'start' as const, selected: 'Left', other: 'Right' },
    { value: 'end' as const, selected: 'Right', other: 'Left' },
  ])('rings the selected side ($selected) in the color of its text', (sides) => {
    render(<FractionalEdgeToggle {...defaultProps} value={sides.value} />);
    const selected = screen.getByRole('button', { name: sides.selected });
    const other = screen.getByRole('button', { name: sides.other });
    const outline = '[--focus-ring:var(--text-on-accent)]';

    expect(selected).toHaveClass('focus-visible:ring-2', 'focus-visible:ring-on-accent', outline);
    expect(selected).not.toHaveClass('focus-visible:ring-accent');
    expect(other).toHaveClass('focus-visible:ring-2', 'focus-visible:ring-accent');
    expect(other).not.toHaveClass('focus-visible:ring-on-accent');
    expect(other).not.toHaveClass(outline);
  });

  it('gives its buttons the 44 px touch height only on a phone', () => {
    const { rerender } = render(<FractionalEdgeToggle {...defaultProps} />);
    const buttons = screen.getAllByRole('button');
    for (const button of buttons) expect(button).not.toHaveClass('min-h-11');

    rerender(<FractionalEdgeToggle {...defaultProps} variant="mobile" />);
    for (const button of buttons) expect(button).toHaveClass('min-h-11');
  });
});
