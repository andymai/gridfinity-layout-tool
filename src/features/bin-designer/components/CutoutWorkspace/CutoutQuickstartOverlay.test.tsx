import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Dialog } from '@/design-system';
import { describe, it, expect, vi } from 'vitest';
import { CutoutContextMenu } from '../panel/CutoutsSection/CutoutContextMenu';
import { CutoutQuickstartOverlay } from './CutoutQuickstartOverlay';

describe('CutoutQuickstartOverlay', () => {
  it('renders all 8 feature rows', () => {
    render(<CutoutQuickstartOverlay onDismiss={vi.fn()} />);
    expect(screen.getByText(/shapes/i)).toBeInTheDocument();
    expect(screen.getByText(/drag a marquee/i)).toBeInTheDocument();
    expect(screen.getByText(/vertex/i)).toBeInTheDocument();
    expect(screen.getByText(/right-click/i)).toBeInTheDocument();
    expect(screen.getByText(/smart guides/i)).toBeInTheDocument();
    expect(screen.getByText(/one repeat/i)).toBeInTheDocument();
    // Pan and fit exist but are invisible on the canvas, so the overlay is the
    // only place a user learns them.
    expect(screen.getByText(/space-drag or middle-drag to pan/i)).toBeInTheDocument();
    expect(screen.getByText(/trace a real tool from a photo/i)).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(8);
  });

  it('leaves out the scan row where the scan button is hidden', () => {
    render(<CutoutQuickstartOverlay onDismiss={vi.fn()} showScan={false} />);
    expect(screen.queryByText(/trace a real tool from a photo/i)).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(7);
  });

  it('calls onDismiss when Got it button is clicked', () => {
    const onDismiss = vi.fn();
    render(<CutoutQuickstartOverlay onDismiss={onDismiss} />);
    fireEvent.click(screen.getByText(/got it/i));
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it('calls onDismiss on Escape key', () => {
    const onDismiss = vi.fn();
    render(<CutoutQuickstartOverlay onDismiss={onDismiss} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it('leaves Escape to a dialog that is open over it', async () => {
    const onDismiss = vi.fn();
    const closeDialog = vi.fn();
    render(
      <>
        <CutoutQuickstartOverlay onDismiss={onDismiss} />
        <Dialog.Root open onClose={closeDialog}>
          <Dialog.Header title="Settings" closeAriaLabel="Close Settings" />
        </Dialog.Root>
      </>
    );

    await userEvent.keyboard('{Escape}');

    expect(closeDialog).toHaveBeenCalledOnce();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('leaves Escape to a context menu that is open beside it', async () => {
    const onDismiss = vi.fn();
    const closeMenu = vi.fn();
    render(
      <>
        <CutoutQuickstartOverlay onDismiss={onDismiss} />
        <CutoutContextMenu x={0} y={0} actions={[]} onClose={closeMenu} />
      </>
    );

    await userEvent.keyboard('{Escape}');

    expect(closeMenu).toHaveBeenCalledOnce();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('has dialog role with aria-labelledby', () => {
    render(<CutoutQuickstartOverlay onDismiss={vi.fn()} />);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveAttribute('aria-labelledby', 'cutout-quickstart-title');
  });
});
