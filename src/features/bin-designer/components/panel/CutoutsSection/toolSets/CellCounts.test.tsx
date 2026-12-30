import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { TOOL_SET_LIMITS } from '@/features/bin-designer/types';
import { CellCounts } from './CellCounts';

const { maxSizes } = TOOL_SET_LIMITS;

describe('CellCounts', () => {
  it('shows the number of each size and writes one entry for each cell', () => {
    const onChange = vi.fn();
    render(<CellCounts sizes={['AA', 'AAA', 'AA']} onChange={onChange} />);
    expect(screen.getByRole('spinbutton', { name: 'AA battery' })).toHaveValue(2);
    expect(screen.getByRole('spinbutton', { name: 'D battery' })).toHaveValue(0);
    fireEvent.click(screen.getByRole('button', { name: 'Increase D battery' }));
    expect(onChange).toHaveBeenCalledWith(['AAA', 'AA', 'AA', 'D']);
  });

  it('stops at the most cells a set can hold, over all sizes', () => {
    const onChange = vi.fn();
    const sizes = Array.from({ length: maxSizes - 1 }, () => 'AA');
    const { rerender } = render(<CellCounts sizes={sizes} onChange={onChange} />);
    const field = screen.getByRole('spinbutton', { name: 'C battery' });
    fireEvent.change(field, { target: { value: '9' } });
    fireEvent.blur(field);
    expect(onChange).toHaveBeenCalledWith([...sizes, 'C']);
    rerender(<CellCounts sizes={[...sizes, 'C']} onChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Increase D battery' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Decrease C battery' })).toBeEnabled();
  });

  it('says why a typed count came out lower, until there is room again', () => {
    function Counts() {
      const [sizes, setSizes] = useState(Array.from({ length: 8 }, () => 'AA'));
      return <CellCounts sizes={sizes} onChange={setSizes} />;
    }
    render(<Counts />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    const field = screen.getByRole('spinbutton', { name: 'AAA battery' });
    fireEvent.change(field, { target: { value: '100' } });
    fireEvent.blur(field);
    expect(field).toHaveValue(maxSizes - 8);
    expect(screen.getByRole('status')).toHaveTextContent('A set holds up to 100 batteries.');
    fireEvent.click(screen.getByRole('button', { name: 'Decrease AA battery' }));
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });
});
