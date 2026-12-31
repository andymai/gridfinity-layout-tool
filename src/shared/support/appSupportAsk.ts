import { useSessionStore } from '@/core/sync/session/useSession';
import type { SessionStatus } from '@/core/sync/session/useSession';
import { isSupporter } from '@/shared/supporter';
import { claimSupportAsk, signedInSupporter } from './kofiAsk';

/**
 * Resolves when the app knows whether the maker is signed in. A failed
 * session read keeps the status `unknown`, and then this never resolves.
 */
export function knownSession(): Promise<Exclude<SessionStatus, 'unknown'>> {
  return new Promise((resolve) => {
    const settled = (status: SessionStatus): boolean => {
      if (status === 'unknown') return false;
      resolve(status);
      return true;
    };
    if (settled(useSessionStore.getState().status)) return;
    const stop = useSessionStore.subscribe((state) => {
      if (settled(state.status)) stop();
    });
  });
}

/**
 * The app's Ko-fi ask. It waits for a known session before it takes the week,
 * so a supporter whose sign-in is still loading is not asked. A signed-out
 * maker cannot be a recognized supporter, so only a sign-in reads the server.
 */
export async function claimAppSupportAsk(): Promise<boolean> {
  const status = await knownSession();
  if (isSupporter()) return false;
  const supporter =
    status === 'authenticated' ? signedInSupporter : (): Promise<boolean> => Promise.resolve(false);
  return claimSupportAsk(new Date(), supporter);
}
