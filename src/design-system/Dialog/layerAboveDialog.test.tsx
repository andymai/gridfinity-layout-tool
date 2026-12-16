import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Dialog } from './Dialog';
import { layerAboveDialog } from './layerAboveDialog';

describe('layerAboveDialog', () => {
  it('is one above the dialog that holds the anchor', () => {
    render(
      <Dialog.Root open onClose={vi.fn()} aria-label="Outer">
        <Dialog.Root open onClose={vi.fn()} aria-label="Inner">
          <button type="button">inner</button>
        </Dialog.Root>
        <button type="button">outer</button>
      </Dialog.Root>
    );
    for (const name of ['inner', 'outer']) {
      const anchor = screen.getByText(name);
      const host = anchor.closest<HTMLElement>('[role="dialog"]');
      expect(layerAboveDialog(anchor)).toBe(Number(host?.style.zIndex) + 1);
    }
  });

  it('leaves the layer alone outside a dialog', () => {
    render(<button type="button">plain</button>);
    expect(layerAboveDialog(screen.getByText('plain'))).toBeUndefined();
    expect(layerAboveDialog(null)).toBeUndefined();
  });
});
