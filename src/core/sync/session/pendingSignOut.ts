import { isAppDataCleared } from '@/core/storage/dataCleared';
import { PENDING_SIGN_OUT_KEY } from '@/core/storage/storageKeys';
import { isWipePending } from '@/core/storage/pendingWipe';
import { getMe, signOut, type SessionUser } from './sessionApi';

/** The same person can sign in again, and that session must stay. */
function sessionOf(user: SessionUser): string {
  return `${user.userId}:${user.signedInAt ?? ''}`;
}

export function isSameSession(a: SessionUser | null, b: SessionUser | null): boolean {
  return a === null || b === null ? a === b : sessionOf(a) === sessionOf(b);
}

function store(session: string | null): void {
  try {
    if (session === null) localStorage.removeItem(PENDING_SIGN_OUT_KEY);
    else localStorage.setItem(PENDING_SIGN_OUT_KEY, session);
  } catch {
    // Without storage, only this page knows that the person signed out.
  }
}

function read(): string | null {
  try {
    return localStorage.getItem(PENDING_SIGN_OUT_KEY);
  } catch {
    return null;
  }
}

/** Another tab can note a newer sign-out while this one waits for the server. */
function forget(session: string): void {
  if (read() === session) store(null);
}

/**
 * Notes that `user` signs out here. Until the server confirms it, every start
 * and refresh of the app in this browser treats the session as ended and ends
 * it on the server, because the cookie would otherwise bring the account back.
 */
export function noteSignOut(user: SessionUser | null): void {
  if (user) store(sessionOf(user));
}

/** For a sign-out that stopped before it reached the server. */
export function withdrawSignOut(user: SessionUser | null): void {
  if (user) forget(sessionOf(user));
}

/**
 * Holds a lock while `signOutHere` runs, which sends the last changes first. The
 * browser gives the lock up with the page, so the other tabs can tell it from a
 * sign-out that nobody will finish.
 */
export async function whileSendingLastChanges<T>(signOutHere: () => Promise<T>): Promise<T> {
  if (!('locks' in navigator)) return signOutHere();
  const started: { signOut?: Promise<T> } = {};
  try {
    return await navigator.locks.request(PENDING_SIGN_OUT_KEY, { mode: 'shared' }, () => {
      started.signOut = signOutHere();
      return started.signOut;
    });
  } catch (error: unknown) {
    // The sign-out runs on when a wipe takes its lock away.
    if (started.signOut) return started.signOut;
    throw error;
  }
}

/**
 * For a wipe, which has the other pages start again. One that the browser has
 * put to sleep does not, and would keep its lock. The pages that do start would
 * then go on with the session and load the account's data once more.
 */
export async function stopSendingLastChanges(): Promise<void> {
  if (!('locks' in navigator)) return;
  await navigator.locks.request(PENDING_SIGN_OUT_KEY, { steal: true }, () => Promise.resolve());
}

async function isSendingLastChanges(): Promise<boolean> {
  if (!('locks' in navigator)) return false;
  const { held = [] } = await navigator.locks.query();
  return held.some(({ name }) => name === PENDING_SIGN_OUT_KEY);
}

export async function endSession(user: SessionUser | null): Promise<void> {
  // A note of another session is of a newer sign-out, in another tab.
  if (read() === null) noteSignOut(user);
  await signOut(user ?? undefined);
  withdrawSignOut(user);
}

/**
 * Ends the session of a noted sign-out for a start that stays closed, so that no
 * refresh of the app will. The note stays while the server does not answer.
 */
export async function endNotedSession(): Promise<void> {
  const pending = read();
  if (pending === null) return;
  try {
    const user = await getMe();
    if (user && sessionOf(user) === pending) await signOut(user);
    forget(pending);
  } catch {
    /* The next start tries again. */
  }
}

/** `user` as the server names them, or null when they already signed out here. */
export async function unlessSignedOut(user: SessionUser | null): Promise<SessionUser | null> {
  const pending = read();
  // A wipe that has not ended can fail, and then the person stays signed in. One
  // that its page did not live to end is finished before a start gets here.
  if (pending === null || isWipePending() || isAppDataCleared()) return user;
  if (user === null || sessionOf(user) !== pending) {
    store(null);
    return user;
  }
  if (await isSendingLastChanges()) return user;
  // Not awaited: the app must not wait for a server that does not answer. It
  // names `user`, because another tab may have signed in since.
  void signOut(user).then(
    () => forget(pending),
    () => undefined
  );
  return null;
}
