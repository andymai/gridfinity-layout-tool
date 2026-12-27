// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Dialog } from '@/design-system';
import { QuickstartCard } from './QuickstartCard';

const rows = [
  { icon: <svg />, text: 'Row one' },
  { icon: <svg />, text: 'Row two' },
];

describe('QuickstartCard', () => {
  it('renders the title and rows', () => {
    render(
      <QuickstartCard
        titleId="qs-title"
        title="Get started"
        rows={rows}
        dismissLabel="Got it"
        onDismiss={vi.fn()}
      />
    );

    expect(screen.getByRole('region', { name: 'Get started' })).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });

  it('dismisses via the button', () => {
    const onDismiss = vi.fn();
    render(
      <QuickstartCard
        titleId="qs-title"
        title="Get started"
        rows={rows}
        dismissLabel="Got it"
        onDismiss={onDismiss}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(onDismiss).toHaveBeenCalledWith('got_it');
  });

  it('dismisses via Escape', () => {
    const onDismiss = vi.fn();
    render(
      <QuickstartCard
        titleId="qs-title"
        title="Get started"
        rows={rows}
        dismissLabel="Got it"
        onDismiss={onDismiss}
      />
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onDismiss).toHaveBeenCalledWith('escape');
  });

  it('leaves Escape to a dialog that is open over it', async () => {
    const onDismiss = vi.fn();
    const closeDialog = vi.fn();
    render(
      <>
        <QuickstartCard
          titleId="qs-title"
          title="Get started"
          rows={rows}
          dismissLabel="Got it"
          onDismiss={onDismiss}
        />
        <Dialog.Root open onClose={closeDialog}>
          <Dialog.Header title="Designs" closeAriaLabel="Close Designs" />
        </Dialog.Root>
      </>
    );

    await userEvent.keyboard('{Escape}');

    expect(closeDialog).toHaveBeenCalledOnce();
    expect(onDismiss).not.toHaveBeenCalled();
  });
});
