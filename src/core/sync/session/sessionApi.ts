import { timeoutSignal } from '@/shared/utils/timeoutSignal';
import { apiFetch } from '../apiFetch';

export type AuthProvider = 'google' | 'github';

export interface SessionUser {
  userId: string;
  provider: AuthProvider;
  email: string;
  displayName?: string;
  /** Provider login handle (GitHub `login`); never a real name. */
  handle?: string;
  /** When this session began; tells it from a later one of the same person. */
  signedInAt?: number;
}

interface MeResponse {
  authenticated: boolean;
  user: SessionUser | null;
}

/** Returns the user if authenticated, null when anonymous, throws on transport/server errors. */
export async function getMe(): Promise<SessionUser | null> {
  const res = await apiFetch('/api/auth/me');
  if (!res.ok) throw new Error(`/api/auth/me failed (${res.status})`);
  const body = (await res.json()) as MeResponse;
  return body.authenticated ? body.user : null;
}

/**
 * POST /api/auth/logout. Idempotent: succeeds for 204 or 401. With `only`, the
 * server ends that user's session and leaves one from a later sign-in alone.
 */
export async function signOut(only?: SessionUser): Promise<void> {
  const named = only && {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: only.userId, signedInAt: only.signedInAt }),
  };
  const res = await apiFetch('/api/auth/logout', { method: 'POST', ...named });
  if (!res.ok && res.status !== 401) {
    throw new Error(`/api/auth/logout failed (${res.status})`);
  }
}

/** The function on the server ends after 60 seconds. */
const DELETE_ACCOUNT_LIMIT_MS = 90_000;

/** The deletion got no answer, so the server can still be at work on it. */
export class UnansweredDeletionError extends Error {
  readonly mayRunUntil: number;

  constructor(cause: unknown, mayRunUntil: number) {
    super(cause instanceof Error ? cause.message : String(cause));
    this.name = 'UnansweredDeletionError';
    this.mayRunUntil = mayRunUntil;
  }
}

/**
 * DELETE /api/sync/account. Server-side cascade clears every session,
 * blob, and KV key for the signed-in account, then clears the cookie
 * on the responding device. A 401 throws too: this request deleted
 * nothing, and an earlier one can have ended the session and then
 * left files behind.
 */
export async function deleteAccount(): Promise<void> {
  const mayRunUntil = Date.now() + DELETE_ACCOUNT_LIMIT_MS;
  const res = await apiFetch('/api/sync/account', {
    method: 'DELETE',
    signal: timeoutSignal(DELETE_ACCOUNT_LIMIT_MS),
  }).catch((error: unknown) => {
    throw new UnansweredDeletionError(error, mayRunUntil);
  });
  if (!res.ok) {
    throw new Error(`/api/sync/account DELETE failed (${res.status})`);
  }
}

export function signInUrl(provider: AuthProvider): string {
  return `/api/auth/login/${provider}`;
}
