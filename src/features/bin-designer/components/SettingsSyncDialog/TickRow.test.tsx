// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { TickRow } from './TickRow';

describe('TickRow', () => {
  it.each([
    [true, 'true'],
    [false, 'false'],
    ['mixed', 'mixed'],
  ] as const)('tells a screen reader that it is %s', (checked, expected) => {
    render(
      <TickRow label="Base" checked={checked} onToggle={() => {}}>
        Base
      </TickRow>
    );
    expect(screen.getByRole('checkbox', { name: 'Base' })).toHaveAttribute(
      'aria-checked',
      expected
    );
  });

  it('toggles from anywhere on the row, and from Space and Enter only', () => {
    const onToggle = vi.fn();
    render(
      <TickRow label="Base" checked={false} onToggle={onToggle}>
        <span>4 of 9</span>
      </TickRow>
    );
    fireEvent.click(screen.getByText('4 of 9'));
    expect(onToggle).toHaveBeenCalledTimes(1);
    const row = screen.getByRole('checkbox');
    fireEvent.keyDown(row, { key: ' ' });
    fireEvent.keyDown(row, { key: 'Enter' });
    expect(onToggle).toHaveBeenCalledTimes(3);
    fireEvent.keyDown(row, { key: 'a' });
    expect(onToggle).toHaveBeenCalledTimes(3);
  });
});
