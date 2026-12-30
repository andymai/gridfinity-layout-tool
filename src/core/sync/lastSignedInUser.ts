import { isAppDataCleared } from '@/core/storage/dataCleared';
import { DELETED_ACCOUNT_KEY, LAST_SIGNED_IN_USER_KEY } from '@/core/storage/storageKeys';

/** The account that storage did not take. The older note that it kept names another one. */
let refused: string | null = null;
let ofThisPage: string | null = null;
let deletedHere: string | null = null;

/** The account that this page works for. Another tab can note a later one in the storage. */
export function accountOfPage(): string | null {
  return ofThisPage ?? readLastSignedInUserId();
}

export function readLastSignedInUserId(): string | null {
  return refused ?? readNote(LAST_SIGNED_IN_USER_KEY);
}

/** The account that the data here was last linked to, also when that one is deleted. */
export function accountOfLocalData(): string | null {
  return readLastSignedInUserId() ?? readNote(DELETED_ACCOUNT_KEY);
}

function readNote(key: string): string | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function persistLastSignedInUserId(userId: string): void {
  ofThisPage = userId;
  if (deletedHere === userId) deletedHere = null;
  if (typeof localStorage === 'undefined' || isAppDataCleared()) return;
  try {
    localStorage.removeItem(DELETED_ACCOUNT_KEY);
    localStorage.setItem(LAST_SIGNED_IN_USER_KEY, userId);
    refused = null;
  } catch {
    // Private mode or quota. With no older note, the mismatch guard of the next
    // page is permissive (no last user → silent claim).
    refused = userId;
  }
}

export function forgetDeletedUser(userId: string): void {
  if (readLastSignedInUserId() === userId) {
    clearLastSignedInUserId();
    noteDeletedAccount(userId);
  }
  ofThisPage = null;
  deletedHere = userId;
}

function noteDeletedAccount(userId: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(DELETED_ACCOUNT_KEY, userId);
  } catch {
    /* same caveat as persist */
  }
}

export function isForgottenUser(userId: string): boolean {
  const noted = readLastSignedInUserId();
  return noted === null || (noted !== userId && deletedHere === userId);
}

export function clearLastSignedInUserId(): void {
  refused = null;
  ofThisPage = null;
  deletedHere = null;
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(LAST_SIGNED_IN_USER_KEY);
    localStorage.removeItem(DELETED_ACCOUNT_KEY);
  } catch {
    /* same caveat as persist */
  }
}
