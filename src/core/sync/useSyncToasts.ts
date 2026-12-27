import { useEffect, useRef } from 'react';
import { useTranslation } from '@/i18n';
import { useToastStore } from '@/core/store';
import { recoverStaleBundle } from '@/shared/pwa/staleRecovery';
import { FIREWALL_CHALLENGE_EVENT, firewallChallenged } from './firewallChallenge';
import { onEngineEvent, type EngineEvent } from './engine';
import { OPEN_LAYOUT_DELETED_EVENT, type OpenLayoutDeleted } from './adapters/layoutAdapter';
import { useSessionStore } from './session/useSession';
import { useSyncStatusStore } from './status';

const OFFLINE_DEBOUNCE_MS = 4_000;
const CHALLENGE_TOAST_KEY = 'sync-firewall-challenge';

/**
 * Surface engine and offline events as toasts. The "no header status
 * indicator" decision (see plan) means this is the only place where the
 * sync feature speaks to the user — silent on the happy path, vocal on
 * the cases where the user needs to know something happened.
 */
export function useSyncToasts(): void {
  const t = useTranslation();
  const addToast = useToastStore((s) => s.addToast);
  const offlineToastFiredAt = useRef<number>(0);
  /** The last sync before the outage that the toast told of. Null before the first one. */
  const toldAfterSync = useRef<number | undefined | null>(null);
  const challengeToastShown = useRef(false);

  useEffect(() => {
    return onEngineEvent((event: EngineEvent) => {
      if (event.type === 'remote-replaced-local') {
        addToast(t('sync.conflictPulled'), 'info');
        return;
      }
      if (event.reason === 'deleted-elsewhere') addToast(t('sync.deletedElsewhere'), 'info');
      else if (event.reason === 'quota') addToast(t('sync.quotaExceeded'), 'error');
      else if (event.reason === 'gave-up') addToast(t('sync.pushFailed'), 'error');
    });
  }, [addToast, t]);

  useEffect(() => {
    const tell = (event: Event): void => {
      const { nowOpen } = (event as CustomEvent<OpenLayoutDeleted>).detail;
      addToast(t('sync.openLayoutDeleted', { name: nowOpen }), 'info');
    };
    window.addEventListener(OPEN_LAYOUT_DELETED_EVENT, tell);
    return () => window.removeEventListener(OPEN_LAYOUT_DELETED_EVENT, tell);
  }, [addToast, t]);

  useEffect(() => {
    return useSyncStatusStore.subscribe((state, prev) => {
      // Only fire on the transition INTO offline, not while it stays.
      if (state.state !== 'offline' || prev.state === 'offline') return;
      // The challenge toast below says what to do instead.
      if (firewallChallenged()) return;
      // Each retry goes through 'syncing', so only a sync since then ends the outage.
      if (toldAfterSync.current === state.lastSyncedAt) return;
      const now = Date.now();
      if (now - offlineToastFiredAt.current < OFFLINE_DEBOUNCE_MS) return;
      offlineToastFiredAt.current = now;
      toldAfterSync.current = state.lastSyncedAt;
      addToast(t('sync.workingOffline'), 'info');
    });
  }, [addToast, t]);

  useEffect(() => {
    // The challenge can come before this hook mounts or before sign-in
    // settles, so the latch is read again at each of those points.
    const addChallengeToast = () =>
      addToast({
        message: t('sync.firewallChallenge'),
        type: 'info',
        duration: 0,
        key: CHALLENGE_TOAST_KEY,
        action: {
          label: t('pwaUpdate.reload'),
          // A plain reload gets index.html from the service worker and never
          // reaches the firewall. Only a network navigation can pass the
          // challenge, so the worker goes first.
          onClick: () => void recoverStaleBundle('firewall_challenge', { force: true }),
        },
      });
    const show = () => {
      if (challengeToastShown.current || !firewallChallenged()) return;
      if (useSessionStore.getState().status !== 'authenticated') return;
      challengeToastShown.current = true;
      addChallengeToast();
    };
    show();
    window.addEventListener(FIREWALL_CHALLENGE_EVENT, show);
    const unsubscribe = useSessionStore.subscribe((state, prev) => {
      if (state.status === 'authenticated' && prev.status !== 'authenticated') show();
    });
    // The queue keeps the newest few toasts. A dismissal removes this one
    // alone, while an eviction removes it as another arrives: only an evicted
    // prompt comes back.
    const unsubscribeToasts = useToastStore.subscribe((state, prev) => {
      if (!challengeToastShown.current) return;
      const has = (toasts: typeof state.toasts) =>
        toasts.some((x) => x.key === CHALLENGE_TOAST_KEY);
      if (!has(prev.toasts) || has(state.toasts)) return;
      if (state.toasts.some((x) => !prev.toasts.some((p) => p.id === x.id))) addChallengeToast();
    });
    return () => {
      window.removeEventListener(FIREWALL_CHALLENGE_EVENT, show);
      unsubscribe();
      unsubscribeToasts();
    };
  }, [addToast, t]);
}
