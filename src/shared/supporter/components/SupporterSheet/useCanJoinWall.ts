import { useEffect, useState } from 'react';
import { apiFetch } from '@/core/sync/apiFetch';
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
  const [canJoin, setCanJoin] = useState(false);
  useEffect(() => {
    let shown = true;
    void read().then((can) => {
      if (shown) setCanJoin(can);
    });
    return () => {
      shown = false;
    };
  }, []);
  return canJoin;
}
