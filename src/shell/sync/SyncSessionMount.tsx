import { useCallback, useEffect, useState } from 'react';
import { restartApp } from '@/core/storage/dataCleared';
import { cancelClaims, runClaim, type AccountMismatchChoice } from '@/core/sync/claim';
import { start, stop } from '@/core/sync/engine';
import { endPulls } from '@/core/sync/poller';
import { queueProvisionalDeletes, settleProvisionalDeletes } from '@/core/sync/provisionalDeletes';
import { useSessionLifecycle, useSessionStore } from '@/core/sync/session/useSession';
import { useDebouncedPush } from '@/core/sync/triggers/useDebouncedPush';
import { useVisibilityFlush } from '@/core/sync/triggers/useVisibilityFlush';
import { useBeaconFlush } from '@/core/sync/triggers/useBeaconFlush';
import { usePeriodicPoll } from '@/core/sync/triggers/usePeriodicPoll';
import { useSyncToasts } from '@/core/sync/useSyncToasts';
import { AccountMismatchDialog } from '@/core/sync/dialogs/AccountMismatchDialog';
import { beginMeshCloudSession, endMeshCloudSession } from '@/shared/generation/meshCloud';
import { syncAdapters } from '@/shared/sync/syncAdapters';
import { useUnfinishedDeletion } from './unfinishedDeletion';
import { useUnfinishedDeletionToast } from './useUnfinishedDeletionToast';

/**
 * Boot point for the sync feature. Owns:
 *
 *   - session lifecycle (auth bookkeeping)
 *   - engine start/stop tied to authenticated status
 *   - first-sign-in claim flow (anonymous → authenticated)
 *   - account-mismatch dialog
 *   - 4 trigger hooks
 *   - toast subscriber
 */
export function SyncSessionMount() {
  useSessionLifecycle();

  const status = useSessionStore((s) => s.status);
  // An account switch can arrive without leaving 'authenticated' (another
  // tab's sign-in), and must still end this account's session.
  const userId = useSessionStore((s) => s.user?.userId ?? null);
  const timesKept = useUnfinishedDeletion((s) => s.timesKept);

  const [mismatchPrompt, setMismatchPrompt] = useState<{
    localCount: number | null;
    newAccountLabel: string;
    resolve: (choice: AccountMismatchChoice) => void;
  } | null>(null);

  const promptAccountMismatch = useCallback(
    (input: { localCount: number | null; newUserId: string; newAccountLabel: string }) =>
      new Promise<AccountMismatchChoice>((resolve) => {
        setMismatchPrompt({
          localCount: input.localCount,
          newAccountLabel: input.newAccountLabel,
          resolve,
        });
      }),
    []
  );

  useEffect(() => {
    if (status === 'unknown') return queueProvisionalDeletes(syncAdapters, 'answer');
    if (status === 'anonymous') {
      void settleProvisionalDeletes(null);
      return queueProvisionalDeletes(syncAdapters, 'comparison');
    }

    // Read user via getState() so this effect doesn't depend on the
    // user reference — Zustand may emit a new user object while
    // status stays 'authenticated', which would otherwise restart
    // the engine for no reason.
    const currentUser = useSessionStore.getState().user;
    // Contract: if status === 'authenticated' the user object is
    // populated atomically. If we ever observe an intermediate state
    // where it isn't, do nothing — starting the engine without a
    // user would immediately 401 and skip the claim flow entirely.
    // The next session emission will retrigger this effect.
    if (!currentUser) return;

    let cancelled = false;
    beginMeshCloudSession();
    // Run claim before start(): the engine drains outbox and polls
    // immediately, and we don't want the prior user's pending
    // pushes to flush under the new account before discard can
    // wipe them. runClaim is single-flight per userId so a
    // StrictMode-style double effect run coalesces.
    void runClaim({
      adapters: syncAdapters,
      userId: currentUser.userId,
      newAccountLabel: currentUser.email,
      promptAccountMismatch,
    }).then((result) => {
      // Skip engine start on 'unauthorized': the manifest 401 means
      // session sort-out is in flight (the engine's own forced-401
      // handler will flip to anonymous), and starting now would
      // immediately retrigger that path. Other terminal states
      // ('merged' | 'error') start the engine —
      // 'error' relies on the engine's own retry/backoff to recover.
      // After a discard that failed, the next start asks again, or finishes it.
      if (result.status === 'discarded' || result.status === 'discard-failed') {
        restartApp();
        return;
      }
      if (cancelled || result.status === 'cancelled') return;
      if (result.status !== 'unauthorized') start(syncAdapters);
    });
    return () => {
      cancelled = true;
      // The periodic poll keeps running across an account switch, so its pulls
      // end here, and the next claim waits for a write one had in progress, or
      // one the engine had under way.
      const writes = Promise.all([endPulls(), stop()]).then(() => undefined);
      void cancelClaims(() => writes);
      // The claim's pulls start mesh downloads before the engine exists, so
      // stopping the engine alone would leave them, and their retry timer, to
      // run on under no account or the next one.
      endMeshCloudSession();
    };
  }, [status, userId, timesKept, promptAccountMismatch]);

  useDebouncedPush();
  useVisibilityFlush();
  useBeaconFlush(syncAdapters);
  usePeriodicPoll(syncAdapters);
  useSyncToasts();
  useUnfinishedDeletionToast();

  if (mismatchPrompt) {
    return (
      <AccountMismatchDialog
        isOpen={true}
        localCount={mismatchPrompt.localCount}
        newAccountLabel={mismatchPrompt.newAccountLabel}
        onChoice={(choice) => {
          mismatchPrompt.resolve(choice);
          setMismatchPrompt(null);
        }}
      />
    );
  }
  return null;
}
