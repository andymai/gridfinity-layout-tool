import { createRef, useRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { KofiHelpPopover } from './KofiHelpPopover';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

function open(props: Partial<Parameters<typeof KofiHelpPopover>[0]> = {}): void {
  const anchorRef = createRef<HTMLButtonElement>();
  render(
    <>
      <button ref={anchorRef} type="button">
        anchor
      </button>
      <KofiHelpPopover
        anchorRef={anchorRef}
        isOpen
        onClose={vi.fn()}
        onContinue={vi.fn()}
        {...props}
      />
    </>
  );
}

describe('KofiHelpPopover', () => {
  it('shows the text, and puts the focus on the button that goes on', () => {
    open();
    expect(screen.getByRole('dialog')).toHaveTextContent('kofiHelp.text');
    expect(screen.getByRole('button', { name: 'kofiHelp.continue' })).toHaveFocus();
  });

  it('goes on to Ko-fi', () => {
    const onContinue = vi.fn();
    open({ onContinue });
    fireEvent.click(screen.getByRole('button', { name: 'kofiHelp.continue' }));
    expect(onContinue).toHaveBeenCalledOnce();
  });

  it('closes on Escape', () => {
    const onClose = vi.fn();
    open({ onClose });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it.each([
    ['Escape', () => fireEvent.keyDown(document, { key: 'Escape' })],
    ['a click outside', () => fireEvent.mouseDown(document.body)],
    ['the button', () => fireEvent.click(screen.getByText('kofiHelp.continue'))],
  ])('gives the focus back to its anchor after %s', (_way, leave) => {
    function Host() {
      const anchorRef = useRef<HTMLButtonElement>(null);
      const [isOpen, setIsOpen] = useState(true);
      const close = (): void => setIsOpen(false);
      return (
        <>
          <button ref={anchorRef} type="button">
            anchor
          </button>
          <KofiHelpPopover
            anchorRef={anchorRef}
            isOpen={isOpen}
            onClose={close}
            onContinue={close}
          />
        </>
      );
    }
    render(<Host />);

    leave();

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'anchor' })).toHaveFocus();
  });

  it('shows nothing while closed', () => {
    open({ isOpen: false });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
