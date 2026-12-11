import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AppVersionButton, AppVersionRailButton } from './AppVersionButton';
import { usePWAUpdateStore } from '@/core/store/pwaUpdate';
import { useViewStore } from '@/core/store/view';
import { markAllSeen, reloadSeenState } from '@/features/whats-new';
import { LATEST_ENTRIES } from '@/features/whats-new/latest';
import { resetAllStores } from '@/test/testUtils';

vi.mock('@/i18n', () => ({
  useTranslation: () => (key: string, vars?: Record<string, string>) =>
    key === 'sidebar.version' ? `v${vars?.version ?? ''}` : key,
}));

function button(): HTMLElement {
  return screen.getByRole('button');
}

/** A browser that has been here, but is behind the newest entry. */
function behind(): void {
  localStorage.setItem(
    'gridfinity-whats-new-v1',
    JSON.stringify({ lastSeenId: 'an-older-entry', lastAutoOpenAt: 0 })
  );
  reloadSeenState();
}

describe('AppVersionButton', () => {
  beforeEach(() => {
    resetAllStores();
    localStorage.clear();
    reloadSeenState();
    usePWAUpdateStore.getState().clearUpdate();
  });

  it('shows the version alone when nothing is pending', () => {
    markAllSeen();
    render(<AppVersionButton />);
    expect(button()).toHaveTextContent(/^v\d/);
    expect(button()).not.toHaveTextContent('whatsNew.badge');
  });

  // Only a scheduled entry in the latest window can light the button on its day.
  const scheduled = LATEST_ENTRIES.find((entry) => entry.showFrom !== undefined)?.showFrom;

  it.runIf(scheduled !== undefined)(
    "lights up at midnight when a scheduled entry's day comes, with no reload",
    async () => {
      const [year, month, day] = (scheduled ?? '').split('-').map(Number);
      vi.useFakeTimers({ now: new Date(year, month - 1, day - 1, 23, 59) });
      try {
        markAllSeen();
        render(<AppVersionButton />);
        expect(button()).not.toHaveTextContent('whatsNew.badge');

        await act(async () => {
          await vi.advanceTimersByTimeAsync(2 * 60 * 1000);
        });
        expect(button()).toHaveTextContent('whatsNew.badge');
      } finally {
        vi.useRealTimers();
      }
    }
  );

  it('badges unseen highlights and opens the digest', async () => {
    const user = userEvent.setup();
    behind();
    render(<AppVersionButton />);
    expect(button()).toHaveTextContent('whatsNew.badge');

    await user.click(button());
    expect(useViewStore.getState().whatsNewOpen).toBe(true);
  });

  it('a pending update takes precedence over unseen highlights', () => {
    behind();
    usePWAUpdateStore.getState().announceUpdate(() => {});
    render(<AppVersionButton />);
    // Both conditions are true, but only the update chip may render: the two
    // signals share one slot precisely so they cannot compete.
    expect(button()).toHaveTextContent('pwaUpdate.reload');
    expect(button()).not.toHaveTextContent('whatsNew.badge');
  });

  it('applies the update instead of opening the digest while one is pending', async () => {
    const user = userEvent.setup();
    const apply = vi.fn();
    usePWAUpdateStore.getState().announceUpdate(apply);
    render(<AppVersionButton />);

    await user.click(button());
    expect(apply).toHaveBeenCalledOnce();
    expect(useViewStore.getState().whatsNewOpen).toBe(false);
  });

  // The footer puts the chip after the app name, near the right of a 232 px rail
  // page. A centered bubble, laid out even while hidden, made the page scroll.
  it('keeps the tooltip from reaching past the right of a start-aligned chip', () => {
    render(<AppVersionButton />);
    const tooltip = screen.getByRole('tooltip', { hidden: true });
    expect(tooltip).toHaveClass('right-0');
    expect(tooltip).not.toHaveClass('left-1/2');
  });

  it('keeps the tooltip centered under a centered chip', () => {
    render(<AppVersionButton align="center" />);
    expect(screen.getByRole('tooltip', { hidden: true })).toHaveClass('left-1/2');
  });

  it('runs onBeforeAction first, so a panel can close behind it', async () => {
    const user = userEvent.setup();
    const onBeforeAction = vi.fn();
    render(<AppVersionButton onBeforeAction={onBeforeAction} />);

    await user.click(button());
    expect(onBeforeAction).toHaveBeenCalledOnce();
  });
});

describe('AppVersionRailButton', () => {
  beforeEach(() => {
    resetAllStores();
    localStorage.clear();
    reloadSeenState();
    usePWAUpdateStore.getState().clearUpdate();
  });

  it('renders nothing when there is nothing to say', () => {
    markAllSeen();
    const { container } = render(<AppVersionRailButton />);
    expect(container.firstChild).toBeNull();
  });

  it('stays available when a pending update needs applying', async () => {
    const user = userEvent.setup();
    const apply = vi.fn();
    usePWAUpdateStore.getState().announceUpdate(apply);
    render(<AppVersionRailButton />);

    await user.click(screen.getByRole('button', { name: 'pwaUpdate.reloadAria' }));
    expect(apply).toHaveBeenCalledOnce();
  });
});
