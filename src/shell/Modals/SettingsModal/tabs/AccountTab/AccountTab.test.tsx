// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, cleanup, fireEvent } from '@testing-library/react';
import { AccountTab } from './AccountTab';
import { useSessionStore } from '@/core/sync/session/useSession';
import { useSyncStatusStore } from '@/core/sync/status';
import { useSettingsStore, useToastStore } from '@/core/store';
import { resetAllStores } from '@/test/testUtils';
import type * as SessionApi from '@/core/sync/session/sessionApi';
import {
  getEmailConsentUserId,
  setEmailConsentUserId,
} from '@/shared/analytics/posthog/emailConsent';

vi.mock('@/core/sync/signOut', () => ({
  runSignOut: vi.fn().mockResolvedValue({ status: 'kept' }),
}));
vi.mock('@/core/sync/deleteAccount', () => ({
  runDeleteAccount: vi.fn().mockResolvedValue({ status: 'deleted' }),
}));
vi.mock('@/core/sync/session/sessionApi', async (importOriginal) => ({
  ...(await importOriginal<typeof SessionApi>()),
  getMe: vi.fn(),
}));
vi.mock('@/core/sync/adapters/layoutAdapter', () => ({ layoutAdapter: {} }));
vi.mock('@/features/bin-designer/sync/designAdapter', () => ({ designAdapter: {} }));

import { useUnfinishedDeletion } from '@/shell/sync/unfinishedDeletion';
import { runSignOut } from '@/core/sync/signOut';
import { runDeleteAccount } from '@/core/sync/deleteAccount';
import { getMe, type SessionUser } from '@/core/sync/session/sessionApi';

describe('AccountTab', () => {
  beforeEach(() => {
    resetAllStores();
    localStorage.clear();
    useSessionStore.setState({ status: 'unknown', user: null });
    useSyncStatusStore.setState({ state: 'idle', pendingCount: 0 });
    vi.mocked(runSignOut).mockClear();
    vi.mocked(runDeleteAccount).mockClear();
  });
  afterEach(() => cleanup());

  it('shows the local-mode framing and provider buttons when anonymous', () => {
    useSessionStore.setState({ status: 'anonymous', user: null });
    render(<AccountTab />);
    expect(screen.getByText(/working locally/i)).toBeTruthy();
    expect(screen.getByText(/your layouts are saved on this device\./i)).toBeTruthy();
    expect(screen.getByText(/with sync, you can:/i)).toBeTruthy();
    expect(screen.getByText(/sync across all your devices/i)).toBeTruthy();
    expect(screen.getByText(/never lose a layout/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /sign in with google/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /sign in with github/i })).toBeTruthy();
  });

  it('reads the assistants, their proposals and their changes again when another account signs in', async () => {
    const grant = (clientName: string) => ({
      id: 'a'.repeat(32),
      clientName,
      clientHost: 'helper.example',
      scopes: [],
      createdAt: 0,
    });
    const proposal = (name: string) => ({
      id: '11111111-2222-3333-4444-555555555555',
      kind: 'design',
      name,
      designId: 'design_1_abc123',
      summary: 'Make it wider',
      set: [{ path: 'width', value: 3 }],
      pockets: [],
      createdAt: 0,
      status: 'pending',
    });
    const version = (name: string) => ({
      id: '22222222-2222-3333-4444-555555555555',
      kind: 'layout',
      itemId: 'aaaaaaaa-2222-3333-4444-555555555555',
      name,
      cause: 'change',
      by: 'Helper',
      createdAt: 0,
    });
    const reads = { grants: 0, proposals: 0, versions: 0 };
    const answers = {
      grants: (first: boolean) => ({ grants: [grant(first ? 'First Bot' : 'Second Bot')] }),
      proposals: (first: boolean) => ({
        proposals: [proposal(first ? 'First bin' : 'Second bin')],
      }),
      versions: (first: boolean) => ({
        versions: [version(first ? 'First drawer' : 'Second drawer')],
        keptDays: 30,
      }),
    };
    const fetchMock = vi.fn<typeof fetch>((input) => {
      const kind = (['proposals', 'versions'] as const).find(
        (one) => typeof input === 'string' && input.includes(`/api/oauth/${one}`)
      );
      const read = kind ?? 'grants';
      return Promise.resolve(new Response(JSON.stringify(answers[read](reads[read]++ === 0))));
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      useSessionStore.setState({
        status: 'authenticated',
        user: { userId: 'u1', provider: 'google', email: 'a@x' },
      });
      render(<AccountTab />);
      expect(await screen.findByText('First Bot')).toBeTruthy();
      expect(await screen.findByText('Bin design: First bin')).toBeTruthy();
      expect(await screen.findByText('Layout: First drawer')).toBeTruthy();
      act(() =>
        useSessionStore.setState({
          status: 'authenticated',
          user: { userId: 'u2', provider: 'google', email: 'b@x' },
        })
      );
      expect(await screen.findByText('Second Bot')).toBeTruthy();
      expect(screen.queryByText('First Bot')).toBeNull();
      expect(await screen.findByText('Bin design: Second bin')).toBeTruthy();
      expect(screen.queryByText('Bin design: First bin')).toBeNull();
      expect(await screen.findByText('Layout: Second drawer')).toBeTruthy();
      expect(screen.queryByText('Layout: First drawer')).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('uses the universal "Account" heading regardless of auth state', () => {
    useSessionStore.setState({ status: 'anonymous', user: null });
    const { rerender } = render(<AccountTab />);
    expect(screen.getAllByText(/^account$/i).length).toBeGreaterThan(0);
    useSessionStore.setState({
      status: 'authenticated',
      user: { userId: 'u1', provider: 'google', email: 'a@x', displayName: 'A' },
    });
    rerender(<AccountTab />);
    expect(screen.getAllByText(/^account$/i).length).toBeGreaterThan(0);
  });

  it('renders identity and sync status when authenticated', () => {
    useSessionStore.setState({
      status: 'authenticated',
      user: {
        userId: 'u1',
        provider: 'github',
        email: 'andy@example.com',
        displayName: 'Andy Aragon',
      },
    });
    useSyncStatusStore.setState({ state: 'idle', pendingCount: 0 });
    render(<AccountTab />);
    expect(screen.getByText('Andy Aragon')).toBeTruthy();
    expect(screen.getByText('andy@example.com')).toBeTruthy();
    expect(screen.getByText(/all changes synced/i)).toBeTruthy();
    expect(screen.getByText(/not synced yet/i)).toBeTruthy();
  });

  it('triggers runSignOut from the sign-out button', () => {
    useSessionStore.setState({
      status: 'authenticated',
      user: { userId: 'u1', provider: 'google', email: 'a@x', displayName: 'A' },
    });
    render(<AccountTab />);
    fireEvent.click(screen.getByRole('button', { name: /sign out/i }));
    expect(runSignOut).toHaveBeenCalledTimes(1);
  });

  it('renders the Danger Zone with a Delete account button when authenticated', () => {
    useSessionStore.setState({
      status: 'authenticated',
      user: { userId: 'u1', provider: 'google', email: 'a@x', displayName: 'A' },
    });
    render(<AccountTab />);
    expect(screen.getByText(/danger zone/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /delete account/i })).toBeTruthy();
  });

  it('does NOT render the Delete account button when anonymous', () => {
    useSessionStore.setState({ status: 'anonymous', user: null });
    render(<AccountTab />);
    expect(screen.queryByRole('button', { name: /delete account/i })).toBeNull();
    expect(screen.queryByText(/danger zone/i)).toBeNull();
  });

  it('triggers runDeleteAccount from the Delete account button', () => {
    useSessionStore.setState({
      status: 'authenticated',
      user: { userId: 'u1', provider: 'google', email: 'a@x', displayName: 'A' },
    });
    render(<AccountTab />);
    fireEvent.click(screen.getByRole('button', { name: /delete account/i }));
    expect(runDeleteAccount).toHaveBeenCalledTimes(1);
  });

  it('surfaces pending count and last error when sync is degraded', () => {
    useSessionStore.setState({
      status: 'authenticated',
      user: { userId: 'u1', provider: 'google', email: 'a@x', displayName: 'A' },
    });
    useSyncStatusStore.setState({
      state: 'error',
      pendingCount: 3,
      lastError: 'quota exceeded',
    });
    render(<AccountTab />);
    expect(screen.getByText(/sync error/i)).toBeTruthy();
    expect(screen.getByText(/3 pending/i)).toBeTruthy();
    expect(screen.getByText(/quota exceeded/)).toBeTruthy();
  });

  it.each([
    [false, 'Last error: This device could not sync everything (Baseplates). It will try again.'],
    [
      true,
      'Last error: This device is out of storage space, so it could not sync everything (Baseplates). Free up space.',
    ],
  ])('says what this device could not store (disk full: %s)', (isDeviceFull, text) => {
    useSyncStatusStore.setState({
      state: 'error',
      lastError: { kind: 'baseplates', isDeviceFull },
    });
    render(<AccountTab />);
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('offers product emails off by default, and records the opt-in', () => {
    useSessionStore.setState({
      status: 'authenticated',
      user: { userId: 'u1', provider: 'google', email: 'a@x', displayName: 'A' },
    });
    render(<AccountTab />);
    const toggle = screen.getByRole('switch', { name: /send me tips and product news/i });
    expect((toggle as HTMLInputElement).checked).toBe(false);
    fireEvent.click(toggle);
    expect(getEmailConsentUserId()).toBe('u1');
  });

  it('disables product emails while usage data is off', () => {
    useSettingsStore.getState().updateSetting('analyticsEnabled', false);
    useSessionStore.setState({
      status: 'authenticated',
      user: { userId: 'u1', provider: 'google', email: 'a@x', displayName: 'A' },
    });
    render(<AccountTab />);
    const toggle = screen.getByRole('switch', { name: /send me tips and product news/i });
    expect((toggle as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(/product emails need usage data/i)).toBeTruthy();
  });

  it("shows another account's consent as off", () => {
    setEmailConsentUserId('someone-else');
    useSessionStore.setState({
      status: 'authenticated',
      user: { userId: 'u1', provider: 'google', email: 'a@x', displayName: 'A' },
    });
    render(<AccountTab />);
    const toggle = screen.getByRole('switch', { name: /send me tips and product news/i });
    expect((toggle as HTMLInputElement).checked).toBe(false);
  });

  it('withdraws email consent after the account is deleted', async () => {
    setEmailConsentUserId('u1');
    useSessionStore.setState({
      status: 'authenticated',
      user: { userId: 'u1', provider: 'google', email: 'a@x', displayName: 'A' },
    });
    render(<AccountTab />);
    fireEvent.click(screen.getByRole('button', { name: /delete account/i }));
    await vi.waitFor(() => expect(getEmailConsentUserId()).toBe(''));
  });

  describe('after a deletion', () => {
    const USER: SessionUser = { userId: 'u1', provider: 'google', email: 'a@x' };
    const UNFINISHED = /isn't completely deleted.*Sign in again/;

    const FAILED = { status: 'error', message: 'Failed to fetch' } as const;

    async function deleteAccount(): Promise<void> {
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
      });
    }

    async function signOut(): Promise<void> {
      vi.mocked(runSignOut).mockImplementationOnce(async ({ onAnonymous }) => {
        onAnonymous();
        return { status: 'kept' };
      });
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
      });
    }

    beforeEach(() => {
      useSessionStore.setState({ status: 'authenticated', user: USER });
      useUnfinishedDeletion.setState({ isUnfinished: false });
      vi.mocked(getMe).mockResolvedValue(null);
    });

    it('says next to the sign-in buttons that an unfinished one needs a repeat, and focuses that', async () => {
      vi.mocked(runDeleteAccount).mockResolvedValueOnce({
        status: 'error',
        message: '/api/sync/account DELETE failed (500)',
      });
      render(<AccountTab />);
      await deleteAccount();

      const notice = screen.getByRole('alert');
      expect(notice).toHaveTextContent(UNFINISHED);
      expect(notice).not.toHaveTextContent(/api|500/);
      expect(notice).toHaveFocus();
      expect(screen.getByRole('button', { name: /sign in with google/i })).toBeTruthy();
      expect(useToastStore.getState().toasts).toEqual([]);
    });

    it('shows an unfinished one again when the tab opens again, and leaves the focus', async () => {
      vi.mocked(runDeleteAccount).mockResolvedValueOnce(FAILED);
      render(<AccountTab />);
      await deleteAccount();
      cleanup();

      render(<AccountTab />);
      expect(screen.getByRole('alert')).toHaveTextContent(UNFINISHED);
      expect(document.body).toHaveFocus();
    });

    it('shows no unfinished one after a new sign-in, also with the tab closed meanwhile', async () => {
      vi.mocked(runDeleteAccount).mockResolvedValueOnce(FAILED);
      render(<AccountTab />);
      await deleteAccount();
      cleanup();
      act(() => useSessionStore.getState().setAuthenticated({ ...USER }));
      act(() => useSessionStore.getState().setAnonymous());

      render(<AccountTab />);
      expect(screen.getByRole('button', { name: /sign in with google/i })).toBeTruthy();
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('keeps the person signed in, with a plain message, when the server does not answer', async () => {
      vi.mocked(runDeleteAccount).mockResolvedValueOnce(FAILED);
      vi.mocked(getMe).mockRejectedValue(new TypeError('Failed to fetch'));
      render(<AccountTab />);
      await deleteAccount();

      expect(screen.queryByRole('alert')).toBeNull();
      expect(useToastStore.getState().toasts).toMatchObject([
        { type: 'error', message: expect.stringMatching(/Check your connection/) },
      ]);
      expect(useToastStore.getState().toasts[0].message).not.toMatch(/fetch/);

      // The answer got lost, and a later request finds the session ended.
      act(() => useSessionStore.getState().setAnonymous());
      expect(screen.getByRole('alert')).toHaveTextContent(UNFINISHED);
    });

    it('says nothing at a normal sign-out when the server did not start', async () => {
      vi.mocked(runDeleteAccount).mockResolvedValueOnce(FAILED);
      vi.mocked(getMe).mockImplementation(async () => ({ ...USER }));
      render(<AccountTab />);
      await deleteAccount();
      expect(useToastStore.getState().toasts).toMatchObject([
        { type: 'error', message: expect.stringMatching(/Check your connection/) },
      ]);

      await signOut();
      expect(screen.getByRole('button', { name: /sign in with google/i })).toBeTruthy();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.getByRole('heading', { name: 'Account' })).not.toHaveFocus();
    });

    it('says nothing at a normal sign-out when a later answer still names the person', async () => {
      vi.mocked(runDeleteAccount).mockResolvedValueOnce(FAILED);
      vi.mocked(getMe).mockRejectedValueOnce(new TypeError('Failed to fetch'));
      vi.mocked(getMe).mockImplementation(async () => ({ ...USER }));
      render(<AccountTab />);
      await deleteAccount();
      await act(() => useSessionStore.getState().refresh());

      await signOut();
      expect(screen.getByRole('button', { name: /sign in with google/i })).toBeTruthy();
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('leaves a message that stays when the tab is gone before the answer', async () => {
      const deletion = Promise.withResolvers<{ status: 'error'; message: string }>();
      vi.mocked(runDeleteAccount).mockReturnValueOnce(deletion.promise);
      render(<AccountTab />);
      await deleteAccount();
      cleanup();
      await act(async () => deletion.resolve({ status: 'error', message: 'failed (500)' }));

      expect(useToastStore.getState().toasts).toMatchObject([
        { type: 'error', duration: 0, message: expect.stringMatching(UNFINISHED) },
      ]);
    });

    it('moves the focus to the heading when the account is gone', async () => {
      vi.mocked(runDeleteAccount).mockImplementationOnce(async ({ onAnonymous }) => {
        onAnonymous();
        return { status: 'deleted' };
      });
      render(<AccountTab />);
      await deleteAccount();

      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.getByRole('heading', { name: 'Account' })).toHaveFocus();
    });
  });

  it('hides product emails when signed out', () => {
    useSessionStore.setState({ status: 'anonymous', user: null });
    render(<AccountTab />);
    expect(screen.queryByRole('switch', { name: /send me tips and product news/i })).toBeNull();
  });
});
