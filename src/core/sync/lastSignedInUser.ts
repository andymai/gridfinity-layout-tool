import { isAppDataCleared } from '@/core/storage/dataCleared';
import { LAST_SIGNED_IN_USER_KEY } from '@/core/storage/storageKeys';

/** The account that storage did not take. The older note that it kept names another one. */
let refused: string | null = null;

export function readLastSignedInUserId(): string | null {
  if (refused !== null) return refused;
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
    refused = null;
  } catch {
    // Private mode or quota. With no older note, the mismatch guard of the next
    // page is permissive (no last user → silent claim).
    refused = userId;
  }
}

export function clearLastSignedInUserId(): void {
  refused = null;
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(LAST_SIGNED_IN_USER_KEY);
  } catch {
    /* same caveat as persist */
  }
}
