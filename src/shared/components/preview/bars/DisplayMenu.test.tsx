import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DisplayMenu } from './DisplayMenu';

describe('DisplayMenu', () => {
  it('draws the model in one way at a time', () => {
    const onLook = vi.fn();
    render(<DisplayMenu display={{ look: 'xray', onLook }} />);
    expect(screen.getByRole('radio', { checked: true })).toHaveTextContent('X-ray');
    fireEvent.click(screen.getByRole('radio', { name: 'Lines' }));
    expect(onLook).toHaveBeenCalledWith('lines');
  });

  it('has sizes and colors only where they apply', () => {
    const onToggle = vi.fn();
    const look = { look: 'solid', onLook: vi.fn() } as const;
    const { rerender } = render(<DisplayMenu display={look} />);
    expect(screen.queryByRole('switch')).toBeNull();
    rerender(
      <DisplayMenu
        display={{ ...look, compartmentSizes: { on: false, onToggle }, colors: <p>Swatches</p> }}
      />
    );
    fireEvent.click(screen.getByRole('switch', { name: 'Compartment sizes' }));
    expect(onToggle).toHaveBeenCalledOnce();
    expect(screen.getByText('Swatches')).toBeInTheDocument();
  });
});
