import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SnowToggle } from './SnowToggle';

describe('SnowToggle', () => {
  it.each([
    [true, 'Turn snow off'],
    [false, 'Turn snow on'],
  ])('says what a click does while on is %s', (on, title) => {
    const toggle = vi.fn();
    render(<SnowToggle snow={{ on, toggle }} compact={false} />);
    const button = screen.getByRole('button', { name: 'Snow', pressed: on });
    expect(button).toHaveAttribute('title', title);
    fireEvent.click(button);
    expect(toggle).toHaveBeenCalledOnce();
  });
});
