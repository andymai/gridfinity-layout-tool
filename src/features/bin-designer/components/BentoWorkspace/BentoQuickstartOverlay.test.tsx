import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Dialog } from '@/design-system';
import { BentoQuickstartOverlay } from './BentoQuickstartOverlay';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

describe('BentoQuickstartOverlay', () => {
  it('names the three things the empty grid cannot show on its own', () => {
    render(<BentoQuickstartOverlay onDismiss={vi.fn()} />);

    expect(screen.getByText('binDesigner.bento.quickstart.draw')).toBeInTheDocument();
    expect(screen.getByText('binDesigner.bento.quickstart.moveResize')).toBeInTheDocument();
    expect(screen.getByText('binDesigner.bento.quickstart.stash')).toBeInTheDocument();
  });

  it('dismisses on the button', () => {
    const onDismiss = vi.fn();
    render(<BentoQuickstartOverlay onDismiss={onDismiss} />);

    fireEvent.click(screen.getByText('binDesigner.cutoutEditor.quickstart.dismiss'));

    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('dismisses on Escape', () => {
    const onDismiss = vi.fn();
    render(<BentoQuickstartOverlay onDismiss={onDismiss} />);

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('leaves Escape to a dialog that is open over it', async () => {
    const onDismiss = vi.fn();
    const closeDialog = vi.fn();
    render(
      <>
        <BentoQuickstartOverlay onDismiss={onDismiss} />
        <Dialog.Root open onClose={closeDialog}>
          <Dialog.Header title="Settings" closeAriaLabel="Close Settings" />
        </Dialog.Root>
      </>
    );

    await userEvent.keyboard('{Escape}');

    expect(closeDialog).toHaveBeenCalledOnce();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('focuses the dismiss button so keyboard users are not stranded behind it', () => {
    render(<BentoQuickstartOverlay onDismiss={vi.fn()} />);

    expect(screen.getByText('binDesigner.cutoutEditor.quickstart.dismiss').closest('button')).toBe(
      document.activeElement
    );
  });

  it('is exposed as a dialog with an accessible name', () => {
    render(<BentoQuickstartOverlay onDismiss={vi.fn()} />);

    expect(screen.getByRole('dialog')).toHaveAttribute('aria-labelledby', 'bento-quickstart-title');
  });
});
