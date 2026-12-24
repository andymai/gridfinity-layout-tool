import { useRef, useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SizeSelectorPopover } from './SizeSelectorPopover';

function Harness({ paintSize }: { paintSize: { width: number; depth: number } | null }) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button ref={anchor} type="button" onClick={() => setOpen((was) => !was)}>
        Size brush
      </button>
      <SizeSelectorPopover
        anchorRef={anchor}
        isOpen={open}
        onClose={() => setOpen(false)}
        paintSize={paintSize}
        onSelectSize={vi.fn()}
        onShiftClickSize={vi.fn()}
      />
    </>
  );
}

const anchor = (): HTMLElement => screen.getByRole('button', { name: 'Size brush' });

const pressEscape = (): void => {
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
};

describe('SizeSelectorPopover keyboard', () => {
  it('closes on Escape and gives focus back to Size brush', async () => {
    render(<Harness paintSize={null} />);

    fireEvent.click(anchor());
    const first = screen.getByRole('button', { name: 'Select paint size: 1×1' });
    await waitFor(() => expect(first).toHaveFocus());

    pressEscape();

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(anchor()).toHaveFocus();
  });

  it('opens on the loaded rectangle after a switch to tall', async () => {
    render(<Harness paintSize={{ width: 2, depth: 3 }} />);

    fireEvent.click(anchor());
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Deselect paint size: 2×3' })).toHaveFocus()
    );
    fireEvent.click(screen.getByRole('button', { name: 'Switch to tall' }));
    expect(screen.queryByRole('button', { name: /2×3$/ })).toBeNull();
    pressEscape();

    fireEvent.click(anchor());

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Deselect paint size: 2×3' })).toHaveFocus()
    );
  });

  it('opens on the turned list for a loaded tall rectangle', async () => {
    render(<Harness paintSize={{ width: 3, depth: 2 }} />);

    fireEvent.click(anchor());

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Deselect paint size: 3×2' })).toHaveFocus()
    );
  });
});
