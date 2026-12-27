import { describe, it, expect } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { createStore } from 'zustand/vanilla';
import { CursorReadout } from './CursorReadout';
import type { CursorPosition } from './useCutoutWorkspacePointer';

describe('CursorReadout', () => {
  it('shows nothing until the pointer has been over the board', () => {
    const cursor = createStore<CursorPosition | null>(() => null);
    const { container } = render(<CursorReadout cursor={cursor} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('follows the position, to a tenth of a millimetre', () => {
    const cursor = createStore<CursorPosition | null>(() => null);
    render(<CursorReadout cursor={cursor} />);

    act(() => cursor.setState({ x: 12.345, y: -0.96 }));
    expect(screen.getByText(/^X: /).textContent).toBe('X: 12.3 \u00a0 Y: -1.0');

    act(() => cursor.setState({ x: 100, y: 7 }));
    expect(screen.getByText(/^X: /).textContent).toBe('X: 100.0 \u00a0 Y: 7.0');
  });
});
