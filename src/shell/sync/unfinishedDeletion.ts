import { create } from 'zustand';
import type { SessionUser } from '@/core/sync/session/sessionApi';
import { useSessionStore } from '@/core/sync/session/useSession';

interface UnfinishedDeletionState {
  /**
   * A deletion failed and the server has named no signed-in person since, so
   * files can be left. While the person still shows as signed in, that only
   * means that the server gave no answer.
   */
  isUnfinished: boolean;
  /** The Account tab is open, with the notice in it. */
  isShownInTab: boolean;
  /**
   * Counts the failed deletions after which the server named the same person
   * again. Each one makes `SyncSessionMount` merge and start sync anew, because
   * the engine stopped for the deletion and has missed the edits since.
   */
  timesKept: number;
}

/** Outlives the Account tab: its notice is the only sign that files can be left. */
export const useUnfinishedDeletion = create<UnfinishedDeletionState>(() => ({
  isUnfinished: false,
  isShownInTab: false,
  timesKept: 0,
}));

/** For an effect of the component that shows the notice. */
export function showUnfinishedDeletionHere(): () => void {
  useUnfinishedDeletion.setState({ isShownInTab: true });
  return () => useUnfinishedDeletion.setState({ isShownInTab: false });
}

let stopWatching = (): void => {};

export function resetUnfinishedDeletion(): void {
  forgetUnfinishedDeletion();
  useUnfinishedDeletion.setState({ isShownInTab: false, timesKept: 0 });
}

export function forgetUnfinishedDeletion(): void {
  stopWatching();
  stopWatching = () => {};
  useUnfinishedDeletion.setState({ isUnfinished: false });
}

/**
 * `userBefore` is the session user from before the server was asked again. A
 * deletion ends the session first, and each answer of the server makes a new
 * user object. So a new one means that the deletion did not start, and a
 * sign-out from then on has nothing to do with it.
 *
 * That holds only once no deletion can be running: until `mayRunUntil`, one can
 * be on its way to the end of the session. The server is asked again then.
 *
 * `owner` is who asked for the deletion. Somebody else can have signed in since,
 * and sync starts for them without this.
 */
export function noteFailedDeletion(
  userBefore: SessionUser | null,
  mayRunUntil = 0,
  owner: SessionUser | null = userBefore
): void {
  forgetUnfinishedDeletion();
  const isNamedAgain = (user: SessionUser | null, before: SessionUser | null): boolean =>
    user !== null && user !== before && Date.now() >= mayRunUntil;
  const noteKept = (user: SessionUser | null): void => {
    if (user?.userId !== owner?.userId) return;
    useUnfinishedDeletion.setState(({ timesKept }) => ({ timesKept: timesKept + 1 }));
  };
  const session = useSessionStore.getState();
  if (isNamedAgain(session.user, userBefore)) {
    noteKept(session.user);
    return;
  }

  useUnfinishedDeletion.setState({ isUnfinished: true });
  const unsubscribe = useSessionStore.subscribe(({ user }, { user: before }) => {
    if (!isNamedAgain(user, before)) return;
    forgetUnfinishedDeletion();
    noteKept(user);
  });
  const wait = mayRunUntil - Date.now();
  const recheck = wait > 0 ? setTimeout(() => void session.refresh(), wait) : undefined;
  stopWatching = () => {
    unsubscribe();
    clearTimeout(recheck);
  };
}
