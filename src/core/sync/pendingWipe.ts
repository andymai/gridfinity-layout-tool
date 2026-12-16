import { PENDING_WIPE_KEY } from '@/core/storage/storageKeys';

/**
 * Keeps the wipe that the person chose until it is done. The page can be closed
 * at any moment of it, and the next one is perhaps opened by somebody else.
 */
export function noteWipe(): void {
  try {
    localStorage.setItem(PENDING_WIPE_KEY, '1');
  } catch {
    // Without storage, the wipe ends with this page.
  }
}

export function withdrawWipe(): void {
  try {
    localStorage.removeItem(PENDING_WIPE_KEY);
  } catch {
    /* see noteWipe */
  }
}

export function isWipePending(): boolean {
  try {
    return localStorage.getItem(PENDING_WIPE_KEY) !== null;
  } catch {
    return false;
  }
}
