import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ClampedStepperField } from './ClampedStepperField';

describe('ClampedStepperField', () => {
  const field = (value: number, onChange: (value: number) => void) =>
    render(
      <ClampedStepperField
        label="Fins"
        value={value}
        min={2}
        max={10}
        step={3}
        onChange={onChange}
      />
    );

  it('steps by the step and stops at the range', () => {
    const onChange = vi.fn();
    field(5, onChange);
    const [down, up] = screen.getAllByRole('button');
    fireEvent.click(up);
    fireEvent.click(down);
    expect(onChange.mock.calls).toEqual([[8], [2]]);
  });

  it('never steps past the end', () => {
    const onChange = vi.fn();
    field(9, onChange);
    fireEvent.click(screen.getAllByRole('button')[1]);
    expect(onChange).toHaveBeenCalledWith(10);
  });
});
