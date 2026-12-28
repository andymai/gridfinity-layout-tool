import { create } from 'zustand';
import { useEffect } from 'react';
import { FORCED_SIGN_OUT_EVENT } from '../apiFetch';
import { onAccountChanged } from '../accountGeneration';
import { cancelClaims } from '../claimRuns';
import { clearAllButDeletesOfAccounts } from '@/core/sync/outbox';
import { resetPullState } from '../pullState';
import { unlessSignedOut } from './pendingSignOut';
import { getMe, type SessionUser } from './sessionApi';
import { generateUUID } from '@/shared/utils/uuid';

export type SessionStatus = 'unknown' | 'anonymous' | 'authenticated';

interface SessionState {
  status: SessionStatus;
  user: SessionUser | null;
  /** Refresh from /api/auth/me. Broadcasts the resulting state to other tabs. */
  refresh: () => Promise<void>;
  /** Local sign-in commit (e.g. after OAuth callback). Broadcasts. */
  setAuthenticated: (user: SessionUser) => void;
  /** Local sign-out commit (explicit sign-out, forced 401). Broadcasts. */
  setAnonymous: () => void;
  /** Apply an external state change (e.g. another tab's broadcast) without
   *  re-broadcasting. Use only inside the BroadcastChannel handler. */
  applyRemoteState: (status: 'authenticated' | 'anonymous') => Promise<void>;
}

export const useSessionStore = create<SessionState>((set, get) => ({
  status: 'unknown',
  user: null,
  refresh: async () => {
    // A self-hosted build has no auth API. Without this the first refresh
    // throws, the status never leaves 'unknown', and every sign-in surface
    // sits behind a permanent skeleton. Not broadcast: it is a local default,
    // not a server answer.
    if ((import.meta.env.VITE_SELF_HOSTED as string | undefined) === '1') {
      set({ status: 'anonymous', user: null });
      return;
    }
    const next = await refreshFromServer();
    if (!next) return;
    set(next.state);
    broadcastSessionChange(next.broadcastType);
  },
  setAuthenticated: (user) => {
    set({ status: 'authenticated', user });
    broadcastSessionChange('authenticated');
  },
  setAnonymous: () => {
    set({ status: 'anonymous', user: null });
    broadcastSessionChange('anonymous');
  },
  applyRemoteState: async (status) => {
    if (status === 'authenticated') {
      // Another tab signed in, and the shared cookie may already name another
      // account: a 401 to a request sent before now must not sign it out.
      onAccountChanged();
      // Fetch the user record (we don't trust the broadcast payload — the
      // cookie is the source of truth).
      const next = await refreshFromServer();
      if (next) set(next.state);
    } else if (get().status !== 'anonymous') {
      set({ status: 'anonymous', user: null });
    }
  },
}));

/**
 * Bumped by each refresh and each account change, so a refresh that a later
 * one or a sign-out overtook drops its answer.
 */
let refreshes = 0;

useSessionStore.subscribe((state, prev) => {
  if (state.user?.userId === prev.user?.userId) return;
  onAccountChanged();
  refreshes++;
});

/**
 * Hits /api/auth/me and returns the resulting state, or null on transient
 * error or when a later refresh started meanwhile: across rapid account
 * switches, an older answer names an account the cookie no longer does.
 */
async function refreshFromServer(): Promise<{
  state: { status: SessionStatus; user: SessionUser | null };
  broadcastType: 'authenticated' | 'anonymous';
} | null> {
  const refresh = ++refreshes;
  try {
    const answer = await getMe();
    if (refresh !== refreshes) return null;
    const user = await unlessSignedOut(answer);
    if (refresh !== refreshes) return null;
    return user
      ? { state: { status: 'authenticated', user }, broadcastType: 'authenticated' }
      : { state: { status: 'anonymous', user: null }, broadcastType: 'anonymous' };
  } catch {
    // Network error during refresh: don't mutate state. Better to stay where
    // we are and re-try on next visibility flip than spuriously sign out.
    return null;
  }
}

const SESSION_CHANNEL = 'gflt-session';

interface SessionBroadcast {
  type: 'authenticated' | 'anonymous';
  /** Tab-local id so the sender can ignore its own broadcast. */
  source: string;
}

let tabId: string | null = null;
const thisTab = (): string => (tabId ??= generateUUID());

let channel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (!channel) channel = new BroadcastChannel(SESSION_CHANNEL);
  return channel;
}

function broadcastSessionChange(type: SessionBroadcast['type']): void {
  getChannel()?.postMessage({ type, source: thisTab() } satisfies SessionBroadcast);
}

/**
 * Hook that wires three triggers to refresh the session store:
 *   1. Mount — initial `getMe()` resolves the 'unknown' status.
 *   2. `visibilitychange` to visible — catches sessions that expired or
 *      were revoked while the tab was hidden.
 *   3. `BroadcastChannel('gflt-session')` — multi-tab coherence: another
 *      tab's sign-in/out propagates instantly, no polling.
 *   4. `gflt:forced-sign-out` window event — `apiFetch` emits this on 401,
 *      letting any in-flight authenticated request flip the UI.
 *
 * Mount this once near the app root. It's idempotent — additional mounts
 * just register additional listeners that all share the singleton store.
 */
export function useSessionLifecycle(): void {
  useEffect(() => {
    const refresh = useSessionStore.getState().refresh;
    void refresh();

    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void refresh();
      }
    };
    const onForcedSignOut = () => {
      // Cookie is already invalid — any pending push will 401 too. Clear
      // the queued saves and reset the manifest high-water mark so a later
      // sign-in (especially as a different user via the mismatch flow's
      // 'merge' path) can't drain the prior user's queued PUTs under
      // the new account. The sign-in merge finds a newer item here and sends
      // it, but nothing here tells it of a delete, so a delete that names its
      // account stays. A sign-in claim still running is cancelled first, and
      // any push it was queueing lands before the clear. The next
      // account's claim waits for the clear, so it cannot erase that claim's
      // pushes.
      void cancelClaims(clearAllButDeletesOfAccounts).catch(() => {
        /* IDB failure is non-blocking; setAnonymous below still flips UI */
      });
      resetPullState();
      useSessionStore.getState().setAnonymous();
    };
    const onChannelMessage = (e: MessageEvent<SessionBroadcast | undefined>) => {
      const data = e.data;
      if (!data || data.source === thisTab()) return;
      // applyRemoteState mutates without re-broadcasting — prevents cross-tab
      // ping-pong where every tab keeps echoing the message it just received.
      void useSessionStore.getState().applyRemoteState(data.type);
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener(FORCED_SIGN_OUT_EVENT, onForcedSignOut);
    const ch = getChannel();
    ch?.addEventListener('message', onChannelMessage);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener(FORCED_SIGN_OUT_EVENT, onForcedSignOut);
      ch?.removeEventListener('message', onChannelMessage);
    };
  }, []);
}
