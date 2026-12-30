// @vitest-environment jsdom
import { describe, it, expect, vi, onTestFinished } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { useProposalReviewStore } from '@/shared/changes/proposalReview';
import { GlobalSettingsModal } from './GlobalSettingsModal';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

const chunk = vi.hoisted(() => ({ missing: false }));
vi.mock('./SettingsModal', () => ({
  SettingsModal: ({
    isOpen,
    onClose,
    initialTab,
    initialSection,
  }: {
    isOpen: boolean;
    onClose: () => void;
    initialTab?: string;
    initialSection?: string;
  }) => {
    if (chunk.missing) throw new Error('Failed to fetch dynamically imported module');
    return isOpen ? (
      <div
        data-testid="settings-modal"
        data-tab={initialTab ?? 'none'}
        data-section={initialSection}
      >
        <button data-testid="close-settings" onClick={onClose}>
          Close
        </button>
      </div>
    ) : null;
  },
}));

const open = (detail?: { tab?: string; section?: string }): void => {
  act(() => {
    window.dispatchEvent(
      detail
        ? new CustomEvent('open-settings-modal', { detail })
        : new CustomEvent('open-settings-modal')
    );
  });
};

describe('GlobalSettingsModal', () => {
  it('renders nothing until the event fires', () => {
    render(<GlobalSettingsModal />);
    expect(screen.queryByTestId('settings-modal')).not.toBeInTheDocument();
  });

  it('opens on a detail-less open-settings-modal event (default tab)', async () => {
    render(<GlobalSettingsModal />);
    open();
    expect(await screen.findByTestId('settings-modal')).toHaveAttribute('data-tab', 'none');
  });

  it('deep-links the tab carried in the event detail', async () => {
    render(<GlobalSettingsModal />);
    open({ tab: 'account' });
    expect(await screen.findByTestId('settings-modal')).toHaveAttribute('data-tab', 'account');
  });

  it('deep-links a section of that tab, and forgets it when it closes', async () => {
    render(<GlobalSettingsModal />);
    open({ tab: 'appearance', section: 'theme' });
    expect(await screen.findByTestId('settings-modal')).toHaveAttribute('data-section', 'theme');
    fireEvent.click(screen.getByTestId('close-settings'));
    open();
    expect(await screen.findByTestId('settings-modal')).not.toHaveAttribute('data-section');
  });

  it('closes when the modal requests it', async () => {
    render(<GlobalSettingsModal />);
    open();
    fireEvent.click(await screen.findByTestId('close-settings'));
    expect(screen.queryByTestId('settings-modal')).not.toBeInTheDocument();
  });

  it('offers a reload, each time it is opened, when it cannot load', async () => {
    chunk.missing = true;
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    onTestFinished(() => {
      chunk.missing = false;
      logged.mockRestore();
    });
    render(
      <>
        <p>the grid</p>
        <GlobalSettingsModal />
      </>
    );
    for (let opened = 0; opened < 2; opened++) {
      open();
      expect(await screen.findByRole('button', { name: 'pwaUpdate.reload' })).toBeInTheDocument();
      expect(screen.getByText('the grid')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    }
  });

  it('closes when the maker starts the review of a proposal, which shows on the layout', async () => {
    render(<GlobalSettingsModal />);
    open({ tab: 'account' });
    expect(await screen.findByTestId('settings-modal')).toBeInTheDocument();
    act(() =>
      useProposalReviewStore.getState().startReview({
        kind: 'layout' as const,
        changeSet: { v: 1, layoutId: 'desk', baseRev: '0', summary: 'Add a bin', ops: [] },
        onApplied: () => undefined,
      })
    );
    expect(screen.queryByTestId('settings-modal')).not.toBeInTheDocument();
    act(() => useProposalReviewStore.getState().endReview());
    expect(screen.queryByTestId('settings-modal')).not.toBeInTheDocument();
  });
});
