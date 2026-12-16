import { PENDING_SIGN_OUT_KEY } from '@/core/storage/storageKeys';
import { signOut, type SessionUser } from './sessionApi';

/** The same person can sign in again, and that session must stay. */
function sessionOf(user: SessionUser): string {
  return `${user.userId}:${user.signedInAt ?? ''}`;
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

/**
 * Signs out on the server. Until the server confirms it, every start and
 * refresh of the app in this browser treats the session as ended and tries
 * again, because the cookie would otherwise bring the account back.
 */
export async function endSession(user: SessionUser | null): Promise<void> {
  if (user) store(sessionOf(user));
  await signOut();
  store(null);
}

/** `user` as the server names them, or null when they already signed out here. */
export async function unlessSignedOut(user: SessionUser | null): Promise<SessionUser | null> {
  const pending = read();
  if (pending === null) return user;
  if (user === null || sessionOf(user) !== pending) {
    store(null);
    return user;
  }
  // `user` can be an old answer: another tab may have signed in since.
  await signOut(user).then(
    () => store(null),
    () => undefined
  );
  return null;
}
