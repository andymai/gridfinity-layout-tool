import { isDatabaseMissing } from '@/shared/utils/missingDatabase';
import { generateUUID } from '@/shared/utils/uuid';
import { PENDING_CLEAR_KEY, PENDING_WIPE_KEY_PREFIX } from './storageKeys';

const EVERYTHING = '1';
/** No longer than `EVERYTHING`, so a full storage takes it in that place. */
const ONLY_DATABASE = '2';

/** What each noted wipe still has to remove, by its key. */
function notedWipes(): Map<string, string | null> {
  try {
    const keys = Object.keys(localStorage).filter((key) => key.startsWith(PENDING_WIPE_KEY_PREFIX));
    return new Map(keys.map((key) => [key, localStorage.getItem(key)]));
  } catch {
    return new Map();
  }
}

const newRequest = (): string => `${PENDING_WIPE_KEY_PREFIX}${generateUUID()}`;

function note(request: string, left: string): void {
  try {
    localStorage.setItem(request, left);
  } catch {
    // Without storage, the wipe ends with this page.
  }
}

/**
 * Keeps the wipe that the person chose until it is done. The page can be closed
 * at any moment of it, and the next one is perhaps opened by somebody else.
 * Several tabs can ask for one at a time, and nothing locks localStorage between
 * them, so each request has a key of its own.
 */
export function noteWipe(): string {
  const request = newRequest();
  note(request, EVERYTHING);
  return request;
}

function forget(request: string): void {
  try {
    localStorage.removeItem(request);
  } catch {
    // Nothing was noted either.
  }
}

/** Another tab can have done the wipe except for the database, and that part must then follow. */
export function withdrawWipe(request: string): void {
  if (notedWipes().get(request) !== ONLY_DATABASE) forget(request);
}

/** For a wipe that is done, which is what every request asked for. */
export function settleWipes(): void {
  for (const request of notedWipes().keys()) forget(request);
}

/** For the database part of a wipe. A request for a whole one, from meanwhile, stays. */
export function settleDatabaseWipes(): void {
  for (const [request, left] of notedWipes()) if (left === ONLY_DATABASE) forget(request);
}

/**
 * For a wipe that is done except for the database, which this page does not have.
 * A storage that was full did not take the request, and has space for it by now.
 */
export function leaveDatabaseToWipe(): void {
  const requests = [...notedWipes().keys()];
  if (requests.length === 0) requests.push(newRequest());
  for (const request of requests) note(request, ONLY_DATABASE);
}

/** What localStorage holds is then from after the wipe, and stays. */
export function isOnlyDatabaseLeftToWipe(): boolean {
  const left = [...notedWipes().values()];
  return left.length > 0 && left.every((what) => what === ONLY_DATABASE);
}

/** Whether there is a wipe that this page can finish. */
export function isWipePending(): boolean {
  if (isDatabaseMissing() && isOnlyDatabaseLeftToWipe()) return false;
  return notedWipes().size > 0;
}

/** For "Clear all data" on a page without a database. */
export function leaveDatabasesToClear(): void {
  note(PENDING_CLEAR_KEY, '1');
}

/** Whether there are databases that "Clear all data" left to this page. */
export function isClearPending(): boolean {
  try {
    return !isDatabaseMissing() && localStorage.getItem(PENDING_CLEAR_KEY) !== null;
  } catch {
    // Nothing was noted either.
    return false;
  }
}

export function settleClear(): void {
  forget(PENDING_CLEAR_KEY);
}
