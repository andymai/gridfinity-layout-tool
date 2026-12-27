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
}

/** Outlives the Account tab: its notice is the only sign that files can be left. */
export const useUnfinishedDeletion = create<UnfinishedDeletionState>(() => ({
  isUnfinished: false,
}));

let stopWatching = (): void => {};

export function forgetUnfinishedDeletion(): void {
  stopWatching();
  useUnfinishedDeletion.setState({ isUnfinished: false });
}

/**
 * `userBefore` is the session user from before the server was asked again. A
 * deletion ends the session first, and each answer of the server makes a new
 * user object. So a new one means that the deletion did not start, and a
 * sign-out from then on has nothing to do with it.
 */
export function noteFailedDeletion(userBefore: SessionUser | null): void {
  forgetUnfinishedDeletion();
  const isNamedAgain = (user: SessionUser | null): boolean => user !== null && user !== userBefore;
  if (isNamedAgain(useSessionStore.getState().user)) return;
  useUnfinishedDeletion.setState({ isUnfinished: true });
  stopWatching = useSessionStore.subscribe(({ user }) => {
    if (isNamedAgain(user)) forgetUnfinishedDeletion();
  });
}
