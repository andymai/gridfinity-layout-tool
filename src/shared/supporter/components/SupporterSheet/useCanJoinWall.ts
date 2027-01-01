import { useEffect, useState } from 'react';
import { apiFetch } from '@/core/sync/apiFetch';
import { useSessionStore } from '@/core/sync/session/useSession';
import { timeoutSignal } from '@/shared/utils/timeoutSignal';

const LIMIT_MS = 10_000;

async function read(): Promise<boolean> {
  try {
    const response = await apiFetch('/api/supporters/me', {
      signal: timeoutSignal(LIMIT_MS),
      // The link is an extra, so a session that ended must not sign the maker out here.
      suppressForcedSignOut: true,
    });
    return response.ok && ((await response.json()) as { canJoin?: unknown }).canJoin === true;
  } catch {
    // With no answer, the sheet offers nothing that the wall could refuse.
    return false;
  }
}

/** Whether the account may add a name to the supporters wall, and has none there. */
export function useCanJoinWall(): boolean {
  const userId = useSessionStore((s) => s.user?.userId);
  const [joiner, setJoiner] = useState<string | undefined>();
  useEffect(() => {
    if (userId === undefined) return undefined;
    let current = true;
    void read().then((canJoin) => {
      if (current && canJoin) setJoiner(userId);
    });
    return () => {
      current = false;
      setJoiner(undefined);
    };
  }, [userId]);
  return userId !== undefined && joiner === userId;
}
