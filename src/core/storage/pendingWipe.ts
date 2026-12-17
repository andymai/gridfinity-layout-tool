import { generateUUID } from '@/shared/utils/uuid';
import { PENDING_WIPE_KEY_PREFIX } from './storageKeys';

function notedKeys(): string[] {
  try {
    return Object.keys(localStorage).filter((key) => key.startsWith(PENDING_WIPE_KEY_PREFIX));
  } catch {
    return [];
  }
}

/**
 * Keeps the wipe that the person chose until it is done. The page can be closed
 * at any moment of it, and the next one is perhaps opened by somebody else.
 * Several tabs can ask for one at a time, and nothing locks localStorage between
 * them, so each request has a key of its own.
 */
export function noteWipe(): string {
  const request = `${PENDING_WIPE_KEY_PREFIX}${generateUUID()}`;
  try {
    localStorage.setItem(request, '1');
  } catch {
    // Without storage, the wipe ends with this page.
  }
  return request;
}

export function withdrawWipe(request: string): void {
  try {
    localStorage.removeItem(request);
  } catch {
    // Nothing was noted either.
  }
}

/** For a wipe that is done, which is what every request asked for. */
export function settleWipes(): void {
  notedKeys().forEach(withdrawWipe);
}

export function isWipePending(): boolean {
  return notedKeys().length > 0;
}
