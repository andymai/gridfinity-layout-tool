import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { SupportsControl } from './DisplayMenu';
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

  it('says what the check for supports found, while it is on', () => {
    const onToggle = vi.fn();
    const menu = (supports: Partial<SupportsControl>) => (
      <DisplayMenu
        display={{
          ...{ look: 'solid', onLook: vi.fn() },
          supports: {
            ...{ on: true, onToggle, color: '#ef4444', result: 'waiting', hasLooseParts: false },
            ...supports,
          },
        }}
      />
    );
    const { rerender } = render(menu({ on: false, result: 'found', hasLooseParts: true }));
    const result = screen.getByRole('status');
    expect(result).toBeEmptyDOMElement();
    fireEvent.click(screen.getByRole('switch', { name: 'Areas that may need supports' }));
    expect(onToggle).toHaveBeenCalledOnce();

    rerender(menu({}));
    expect(result).toHaveTextContent('Waiting for the bin to build…');
    rerender(menu({ result: 'tooDetailed' }));
    expect(result).toHaveTextContent('This bin is too detailed to check here.');
    rerender(menu({ result: 'none' }));
    expect(result).toHaveTextContent('None found on this bin.');
    rerender(menu({ result: 'found', hasLooseParts: true }));
    expect(result).toHaveTextContent('Marked in this color, also through the walls.');
    expect(result).toHaveTextContent('Loose parts, such as a lid, are not checked.');
  });
});
