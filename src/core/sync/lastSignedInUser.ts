import { isAppDataCleared } from '@/core/storage/dataCleared';
import { LAST_SIGNED_IN_USER_KEY } from '@/core/storage/storageKeys';

export function readLastSignedInUserId(): string | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    return localStorage.getItem(LAST_SIGNED_IN_USER_KEY);
  } catch {
    return null;
  }
}

export function persistLastSignedInUserId(userId: string): void {
  if (typeof localStorage === 'undefined' || isAppDataCleared()) return;
  try {
    localStorage.setItem(LAST_SIGNED_IN_USER_KEY, userId);
  } catch {
    /* private mode / quota — silent. The mismatch guard becomes
       permissive in this case (no last user → silent claim). */
  }
}

export function clearLastSignedInUserId(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(LAST_SIGNED_IN_USER_KEY);
  } catch {
    /* same caveat as persist */
  }
}
