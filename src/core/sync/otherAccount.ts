import { accountGeneration } from '@/core/sync/accountGeneration';
import { ACCOUNT_MISMATCH_CODE, SYNC_ACCOUNT_HEADER } from '@/core/sync/payloadKey';
import { useSessionStore } from '@/core/sync/session/useSession';
import { useSyncStatusStore } from '@/core/sync/status';

let askingFor: number | null = null;

export function accountHeader(account: string | null): Record<string, string> {
  return account === null ? {} : { [SYNC_ACCOUNT_HEADER]: account };
}

export async function isForOtherAccount(res: Response): Promise<boolean> {
  if (res.status !== 409) return false;
  try {
    const { code } = (await res.clone().json()) as { code?: unknown };
    return code === ACCOUNT_MISMATCH_CODE;
  } catch {
    // A 409 without a JSON body is not this refusal, so the caller handles it.
    return false;
  }
}

export function askWhoIsSignedIn(): void {
  useSyncStatusStore.getState().reportOffline('Another account is signed in');
  const generation = accountGeneration();
  if (askingFor === generation) return;
  askingFor = generation;
  void useSessionStore
    .getState()
    .refresh()
    .catch(() => {
      // The next refused request asks again.
    })
    .finally(() => {
      if (askingFor === generation) askingFor = null;
    });
}
