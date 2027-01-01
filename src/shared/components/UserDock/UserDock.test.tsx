// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, cleanup } from '@testing-library/react';
import { useState } from 'react';
import { Button, Dialog } from '@/design-system';
import { UserDock } from './UserDock';
import { useSessionStore } from '@/core/sync/session/useSession';
import { useSyncStatusStore } from '@/core/sync/status';
import { useLibraryStore } from '@/core/store/library';
import { forgetSupporter, noteSupporter } from '@/shared/supporter';
import type { SupporterSheetProps } from '@/shared/supporter/components/SupporterSheet';
import { resetAllStores } from '@/test/testUtils';

vi.mock('@/core/sync/signOut', () => ({
  runSignOut: vi.fn().mockResolvedValue({ status: 'kept' }),
}));
vi.mock('@/core/sync/adapters/layoutAdapter', () => ({ layoutAdapter: {} }));
vi.mock('@/features/bin-designer/sync/designAdapter', () => ({ designAdapter: {} }));

/** Set: the sheet's file is still on its way, as on a slow connection. */
const sheetFile = vi.hoisted(() => ({ loading: null as Promise<never> | null }));

vi.mock('@/shared/supporter/components/SupporterSheet', () => ({
  SupporterSheet: ({ tool, from, waits, onClose }: SupporterSheetProps) => {
    // oxlint-disable-next-line typescript/only-throw-error -- a thrown promise is how a file on its way suspends
    if (sheetFile.loading !== null) throw sheetFile.loading;
    return (
      <div role="dialog" aria-label={`${tool} ${from}`} data-waits={waits}>
        <button onClick={onClose}>close</button>
      </div>
    );
  },
}));

import { runSignOut } from '@/core/sync/signOut';

const setSession = (
  status: 'unknown' | 'anonymous' | 'authenticated',
  user: {
    userId: string;
    provider: 'google' | 'github';
    email: string;
    displayName?: string;
    signInAgain?: boolean;
    supporterOnSale?: boolean;
  } | null = null
) => {
  useSessionStore.setState({ status, user });
};

const setLayoutCount = (count: number) => {
  useLibraryStore.setState((s) => ({
    library: {
      ...s.library,
      entries: Array.from({ length: count }, (_, i) => ({
        id: `entry-${i}` as never,
        name: `Layout ${i}`,
        createdAt: 0,
        modifiedAt: 0,
        preview: {
          drawerWidth: 5 as never,
          drawerDepth: 5 as never,
          drawerHeight: 1 as never,
          binCount: 0,
          layerCount: 1,
        },
      })),
    },
  }));
};

function DockWithSettings() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Other opener</Button>
      <UserDock onOpenSettings={() => setOpen(true)} />
      <Dialog.Root open={open} onClose={() => setOpen(false)}>
        <Dialog.Header title="App settings" closeAriaLabel="Close" />
      </Dialog.Root>
    </>
  );
}

describe('UserDock', () => {
  beforeEach(() => {
    resetAllStores();
    forgetSupporter();
    sheetFile.loading = null;
    setSession('unknown');
    setLayoutCount(0);
    useSyncStatusStore.setState({ state: 'idle', pendingCount: 0 });
    vi.mocked(runSignOut).mockClear();
  });
  afterEach(() => cleanup());

  it('says until when the account is a Supporter, in its menu only', () => {
    const user = { userId: 'u1', provider: 'google' as const, email: 'ann@example.com' };
    const until = new Date(2999, 0, 30, 12).toISOString();
    setSession('authenticated', user);
    const { rerender } = render(<UserDock />);
    act(() => noteSupporter({ supporter: null }, 'questions'));
    expect(screen.queryByText(/Supporter|AI Pass/)).toBeNull();
    act(() => noteSupporter({ supporter: { until } }, 'questions'));
    expect(screen.getByText('AI Pass until Jan 30, 2999')).toBeInTheDocument();
    act(() => setSession('anonymous'));
    rerender(<UserDock />);
    expect(screen.queryByText(/Supporter|AI Pass/)).toBeNull();
  });

  it('says to sign in again for a Ko-fi gift that waits, in the menu of that account only', () => {
    const line = 'A Ko-fi gift is waiting for you. Sign out and sign in again to get it.';
    const user = { userId: 'u1', provider: 'github' as const, email: 'ann@example.com' };
    setSession('authenticated', user);
    const { rerender } = render(<UserDock />);
    expect(screen.queryByText(line)).toBeNull();
    act(() => setSession('authenticated', { ...user, signInAgain: true }));
    rerender(<UserDock />);
    expect(screen.getByText(line)).toBeInTheDocument();
    act(() => setSession('anonymous'));
    rerender(<UserDock />);
    expect(screen.queryByText(line)).toBeNull();
  });

  it('names the membership of a member, and no end date', () => {
    const user = { userId: 'u1', provider: 'google' as const, email: 'ann@example.com' };
    const until = new Date(2999, 0, 30, 12).toISOString();
    setSession('authenticated', user);
    render(<UserDock />);
    act(() => noteSupporter({ supporter: { until, member: true } }, 'questions'));
    expect(screen.getByText('AI Pass with your Ko-fi membership')).toBeInTheDocument();
    expect(screen.queryByText(/2999/)).toBeNull();
  });

  describe('the way to the Supporter sheet', () => {
    const user = { userId: 'u1', provider: 'google' as const, email: 'ann@example.com' };
    const until = new Date(2999, 0, 30, 12).toISOString();
    const menu = (): HTMLElement => screen.getByRole('button', { name: /open account menu/i });
    const row = (name: string): HTMLElement | null => screen.queryByRole('button', { name });

    it('names the sheet for an account that is no Supporter, and for one that is', () => {
      setSession('authenticated', user);
      render(<UserDock />);
      fireEvent.click(menu());
      act(() => noteSupporter({ supporter: null, supporterOnSale: true }, 'questions'));
      expect(row('Get an AI Pass')).toBeInTheDocument();
      expect(row('Add AI Pass days')).toBeNull();
      act(() => noteSupporter({ supporter: { until }, supporterOnSale: true }, 'questions'));
      expect(row('Add AI Pass days')).toBeInTheDocument();
      expect(row('Get an AI Pass')).toBeNull();
    });

    it('has the row when only the session says that a pass is on sale, as with Ask AI turned off', () => {
      setSession('authenticated', { ...user, supporterOnSale: true });
      render(<UserDock />);
      fireEvent.click(menu());
      expect(row('Get an AI Pass')).toBeInTheDocument();
      act(() => setSession('authenticated', { ...user, supporterOnSale: false }));
      expect(row('Get an AI Pass')).toBeNull();
    });

    it('has no row while the time is not on sale, and none for a signed-out visitor', () => {
      setSession('authenticated', user);
      const { rerender } = render(<UserDock />);
      fireEvent.click(menu());
      act(() => noteSupporter({ supporter: null, supporterOnSale: false }, 'questions'));
      expect(row('Get an AI Pass')).toBeNull();
      act(() => noteSupporter({ supporter: { until }, supporterOnSale: false }, 'questions'));
      expect(row('Add AI Pass days')).toBeNull();
      act(() => {
        setSession('anonymous');
        noteSupporter({ supporter: null, supporterOnSale: true }, 'questions');
      });
      rerender(<UserDock />);
      expect(useSessionStore.getState().status).toBe('anonymous');
      expect(row('Get an AI Pass')).toBeNull();
    });

    it('opens the sheet with nothing that waits, keeps the menu open, and gives the focus back to its row', async () => {
      setSession('authenticated', user);
      render(<UserDock />);
      act(() => noteSupporter({ supporter: null, supporterOnSale: true }, 'questions'));
      fireEvent.click(menu());
      fireEvent.click(screen.getByRole('button', { name: 'Get an AI Pass' }));
      const sheet = await screen.findByRole('dialog', { name: 'layout account' });
      expect(sheet).not.toHaveAttribute('data-waits');
      // The sheet is outside the dock, and a press in it must not take its row away.
      fireEvent.pointerDown(sheet);
      expect(menu()).toHaveAttribute('aria-expanded', 'true');
      const close = screen.getByRole('button', { name: 'close' });
      close.focus();
      fireEvent.click(close);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByRole('button', { name: 'Get an AI Pass' })).toHaveFocus();
      fireEvent.pointerDown(document.body);
      expect(menu()).toHaveAttribute('aria-expanded', 'false');
    });

    it.each([
      ['Escape', () => fireEvent.keyDown(document, { key: 'Escape' })],
      ['a press outside', () => fireEvent.pointerDown(document.body)],
    ])(
      'closes the menu on %s while the sheet loads, and the sheet then stays away',
      async (_, leave) => {
        sheetFile.loading = new Promise<never>(() => undefined);
        setSession('authenticated', user);
        const { rerender } = render(<UserDock />);
        act(() => noteSupporter({ supporter: null, supporterOnSale: true }, 'questions'));
        fireEvent.click(menu());
        fireEvent.click(screen.getByRole('button', { name: 'Get an AI Pass' }));
        // The lazy file of the sheet resolves, and the sheet itself still waits.
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(menu()).toHaveAttribute('aria-expanded', 'true');
        leave();
        expect(menu()).toHaveAttribute('aria-expanded', 'false');
        sheetFile.loading = null;
        rerender(<UserDock />);
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(screen.queryByRole('dialog')).toBeNull();
      }
    );

    it('opens the sheet for the tool that holds the dock', async () => {
      setSession('authenticated', user);
      render(<UserDock tool="designer" />);
      act(() => noteSupporter({ supporter: null, supporterOnSale: true }, 'questions'));
      fireEvent.click(menu());
      fireEvent.click(screen.getByRole('button', { name: 'Get an AI Pass' }));
      expect(await screen.findByRole('dialog', { name: 'designer account' })).toBeInTheDocument();
    });

    it('has no row in the compact dock', () => {
      setSession('authenticated', user);
      render(<UserDock variant="compact" />);
      act(() => noteSupporter({ supporter: null, supporterOnSale: true }, 'questions'));
      expect(row('Get an AI Pass')).toBeNull();
    });
  });

  it('renders nothing while session status is "unknown"', () => {
    const { container } = render(<UserDock />);
    expect(container.firstChild).toBeNull();
  });

  it('shows the "Working locally" trigger label when anonymous', () => {
    setSession('anonymous');
    render(<UserDock />);
    expect(screen.getByText(/working locally/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /open account menu/i })).toBeTruthy();
  });

  it('reveals provider links when the anonymous trigger is opened', () => {
    setSession('anonymous');
    render(<UserDock />);
    fireEvent.click(screen.getByRole('button', { name: /open account menu/i }));
    expect(screen.getByRole('link', { name: /google/i })).toBeTruthy();
    expect(screen.getByRole('link', { name: /github/i })).toBeTruthy();
  });

  it('closes on Escape and marks the key as handled, so nothing behind it closes too', () => {
    setSession('anonymous');
    render(<UserDock />);
    const trigger = screen.getByRole('button', { name: /open account menu/i });
    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    const passedOn = fireEvent.keyDown(trigger, { key: 'Escape' });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(passedOn).toBe(false);
  });

  it('shows "Ready when you are" when the library is empty', () => {
    setSession('anonymous');
    setLayoutCount(0);
    render(<UserDock />);
    fireEvent.click(screen.getByRole('button', { name: /open account menu/i }));
    expect(screen.getByText(/ready when you are/i)).toBeTruthy();
  });

  it('shows the layout count when the library has entries', () => {
    setSession('anonymous');
    setLayoutCount(7);
    render(<UserDock />);
    fireEvent.click(screen.getByRole('button', { name: /open account menu/i }));
    expect(screen.getByText(/saved on this device · 7 layout/i)).toBeTruthy();
  });

  it('uses the same "Account menu" aria-label for anonymous and authed', () => {
    setSession('anonymous');
    const { container } = render(<UserDock />);
    expect(container.querySelector('[aria-label="Account menu"]')).toBeTruthy();
  });

  it('renders the display name when authenticated', () => {
    setSession('authenticated', {
      userId: 'u1',
      provider: 'github',
      email: 'andy@example.com',
      displayName: 'Andy Aragon',
    });
    render(<UserDock />);
    expect(screen.getAllByText('Andy Aragon')[0]).toBeTruthy();
  });

  it('renders the email when no display name is present', () => {
    setSession('authenticated', {
      userId: 'u1',
      provider: 'google',
      email: 'no-name@example.com',
    });
    render(<UserDock />);
    expect(screen.getAllByText('no-name@example.com')[0]).toBeTruthy();
  });

  it('shows the GitHub provider hairline when signed in via GitHub', () => {
    setSession('authenticated', {
      userId: 'u1',
      provider: 'github',
      email: 'a@x',
      displayName: 'Andy',
    });
    const { container } = render(<UserDock />);
    const hairline = container.querySelector('[aria-hidden="true"]') as HTMLElement;
    expect(hairline.style.background).toContain('rgb(110, 84, 148)');
  });

  it('shows the Google hairline when signed in via Google', () => {
    setSession('authenticated', {
      userId: 'u1',
      provider: 'google',
      email: 'a@x',
      displayName: 'Andy',
    });
    const { container } = render(<UserDock />);
    const hairline = container.querySelector('[aria-hidden="true"]') as HTMLElement;
    expect(hairline.style.background).toContain('rgb(66, 133, 244)');
  });

  it('omits the provider hairline when anonymous', () => {
    setSession('anonymous');
    const { container } = render(<UserDock />);
    const hairlines = container.querySelectorAll('div[style*="background"]');
    hairlines.forEach((el) => {
      const bg = (el as HTMLElement).style.background;
      expect(bg).not.toContain('rgb(110, 84, 148)');
      expect(bg).not.toContain('rgb(66, 133, 244)');
    });
  });

  it('expands to reveal sync status and sign-out when authenticated', () => {
    setSession('authenticated', {
      userId: 'u1',
      provider: 'github',
      email: 'andy@example.com',
      displayName: 'Andy',
    });
    render(<UserDock />);
    fireEvent.click(screen.getByRole('button', { name: /open account menu/i }));
    expect(screen.getByText(/all changes synced/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /sign out/i })).toBeTruthy();
  });

  it('omits the Settings menu item when no onOpenSettings handler is provided', () => {
    setSession('authenticated', {
      userId: 'u1',
      provider: 'google',
      email: 'a@x',
      displayName: 'A',
    });
    render(<UserDock />);
    fireEvent.click(screen.getByRole('button', { name: /open account menu/i }));
    expect(screen.queryByRole('button', { name: /^settings$/i })).toBeNull();
  });

  it('renders the Settings menu item and calls the handler when provided', () => {
    setSession('authenticated', {
      userId: 'u1',
      provider: 'google',
      email: 'a@x',
      displayName: 'A',
    });
    const onOpenSettings = vi.fn();
    render(<UserDock onOpenSettings={onOpenSettings} />);
    fireEvent.click(screen.getByRole('button', { name: /open account menu/i }));
    fireEvent.click(screen.getByRole('button', { name: /^settings$/i }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it('renders Settings in the anonymous menu when onOpenSettings is provided', () => {
    setSession('anonymous');
    const onOpenSettings = vi.fn();
    render(<UserDock onOpenSettings={onOpenSettings} />);
    fireEvent.click(screen.getByRole('button', { name: /open account menu/i }));
    fireEvent.click(screen.getByRole('button', { name: /^settings$/i }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it.each(['anonymous', 'authenticated'] as const)(
    'gets the focus back when the settings dialog closes (%s)',
    (status) => {
      setSession(
        status,
        status === 'authenticated' ? { userId: 'u1', provider: 'google', email: 'a@x' } : null
      );
      render(<DockWithSettings />);
      const trigger = screen.getByRole('button', { name: /open account menu/i });
      fireEvent.click(trigger);
      const settings = screen.getByRole('button', { name: /^settings$/i });
      settings.focus();
      fireEvent.click(settings);
      const dialog = screen.getByRole('dialog');
      expect(dialog.contains(document.activeElement)).toBe(true);

      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.activeElement).toBe(trigger);
    }
  );

  it('leaves the focus to the button that opened a dialog from outside the menu', () => {
    setSession('anonymous');
    render(<DockWithSettings />);
    const opener = screen.getByRole('button', { name: 'Other opener' });
    opener.focus();
    fireEvent.click(opener);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('triggers runSignOut when the sign-out item is clicked', () => {
    setSession('authenticated', {
      userId: 'u1',
      provider: 'google',
      email: 'a@x',
      displayName: 'A',
    });
    render(<UserDock />);
    fireEvent.click(screen.getByRole('button', { name: /open account menu/i }));
    fireEvent.click(screen.getByRole('button', { name: /sign out/i }));
    expect(runSignOut).toHaveBeenCalledTimes(1);
  });

  it('marks the collapsed menu region as inert so items are not tab-reachable', () => {
    setSession('authenticated', {
      userId: 'u1',
      provider: 'google',
      email: 'a@x',
      displayName: 'Andy',
    });
    const { container } = render(<UserDock />);
    const region = container.querySelector('[aria-label]');
    expect(region?.hasAttribute('inert')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /open account menu/i }));
    expect(region?.hasAttribute('inert')).toBe(false);
  });

  it('renders compact variant as a non-interactive avatar (no button, no name)', () => {
    setSession('authenticated', {
      userId: 'u1',
      provider: 'google',
      email: 'a@x',
      displayName: 'Andy',
    });
    render(<UserDock variant="compact" />);
    expect(screen.queryByText('Andy')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('compact variant exposes the local-mode tooltip when anonymous', () => {
    setSession('anonymous');
    const { container } = render(<UserDock variant="compact" />);
    const labelled = container.querySelector('[aria-label="Working locally · Sign in to sync"]');
    expect(labelled).toBeTruthy();
  });

  it('compact variant announces sync status for screen readers when authed', () => {
    setSession('authenticated', {
      userId: 'u1',
      provider: 'google',
      email: 'andy@example.com',
      displayName: 'Andy',
    });
    useSyncStatusStore.setState({ state: 'syncing', pendingCount: 1 });
    const { container } = render(<UserDock variant="compact" />);
    const labelled = container.querySelector('[role="status"][aria-label*="andy@example.com"]');
    expect(labelled).toBeTruthy();
    expect(labelled?.getAttribute('aria-label')).toContain('Syncing');
  });
});
