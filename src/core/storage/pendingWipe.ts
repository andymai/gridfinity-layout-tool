import { generateUUID } from '@/shared/utils/uuid';
import { PENDING_WIPE_KEY } from './storageKeys';

function read(): readonly string[] {
  try {
    return localStorage.getItem(PENDING_WIPE_KEY)?.split(' ') ?? [];
  } catch {
    return [];
  }
}

function store(requests: readonly string[]): void {
  try {
    if (requests.length === 0) localStorage.removeItem(PENDING_WIPE_KEY);
    else localStorage.setItem(PENDING_WIPE_KEY, requests.join(' '));
  } catch {
    // Without storage, the wipe ends with this page.
  }
}

/**
 * Keeps the wipe that the person chose until it is done. The page can be closed
 * at any moment of it, and the next one is perhaps opened by somebody else.
 * Several tabs can ask for one at a time, so each request has its own id.
 */
export function noteWipe(): string {
  const request = generateUUID();
  store([...read(), request]);
  return request;
}

export function withdrawWipe(request: string): void {
  store(read().filter((id) => id !== request));
}

/** For a wipe that is done, which is what every request asked for. */
export function settleWipes(): void {
  store([]);
}

export function isWipePending(): boolean {
  return read().length > 0;
}
