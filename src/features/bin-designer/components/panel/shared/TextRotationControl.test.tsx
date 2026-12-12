import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { TextRotationControl } from './TextRotationControl';

describe('TextRotationControl', () => {
  it('offers the four quarter turns under a visible caption', () => {
    render(<TextRotationControl value={0} onChange={vi.fn()} />);
    expect(screen.getByRole('radiogroup', { name: 'Rotation' })).toBeInTheDocument();
    expect(screen.getByText('Rotation')).toBeVisible();
    for (const label of ['0°', '90°', '180°', '270°']) {
      expect(screen.getByRole('radio', { name: label })).toBeInTheDocument();
    }
    expect(screen.getByRole('radio', { name: '0°' })).toBeChecked();
  });

  it('reports the picked turn as a number', () => {
    const onChange = vi.fn();
    render(<TextRotationControl value={0} onChange={onChange} />);
    fireEvent.click(screen.getByRole('radio', { name: '270°' }));
    expect(onChange).toHaveBeenCalledWith(270);
  });

  it('skips a pick of the turn that is already set', () => {
    const onChange = vi.fn();
    render(<TextRotationControl value={90} onChange={onChange} />);
    fireEvent.click(screen.getByRole('radio', { name: '90°' }));
    expect(onChange).not.toHaveBeenCalled();
  });
});
