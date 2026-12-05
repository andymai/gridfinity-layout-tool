import { err, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { apiFetch } from '@/core/sync/apiFetch';

export interface ConsentRequest {
  readonly clientName: string;
  readonly clientHost: string;
  readonly redirectTarget: string;
  readonly scopes: readonly string[];
}

/** `expired` also covers an id that the server never made: it tells the two apart to no one. */
export type ConsentError = 'expired' | 'signedOut' | 'unavailable' | 'failed';

function errorOf(status: number): ConsentError {
  if (status === 404) return 'expired';
  if (status === 401) return 'signedOut';
  if (status === 503) return 'unavailable';
  return 'failed';
}

function isConsentRequest(value: unknown): value is ConsentRequest {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.clientName === 'string' &&
    typeof record.clientHost === 'string' &&
    typeof record.redirectTarget === 'string' &&
    Array.isArray(record.scopes) &&
    record.scopes.every((scope) => typeof scope === 'string')
  );
}

export async function readConsentRequest(
  id: string
): Promise<Result<ConsentRequest, ConsentError>> {
  try {
    const res = await apiFetch(`/api/oauth/consent?request=${encodeURIComponent(id)}`);
    if (!res.ok) return err(errorOf(res.status));
    const body: unknown = await res.json();
    return isConsentRequest(body) ? ok(body) : err('failed');
  } catch {
    return err('failed');
  }
}

/** Sends the maker's answer. The value is the address that takes the browser back to the client. */
export async function answerConsentRequest(
  id: string,
  approve: boolean
): Promise<Result<string, ConsentError>> {
  try {
    const res = await apiFetch('/api/oauth/consent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ request: id, approve }),
    });
    if (!res.ok) return err(errorOf(res.status));
    const body = (await res.json()) as { redirectTo?: unknown };
    return typeof body.redirectTo === 'string' ? ok(body.redirectTo) : err('failed');
  } catch {
    return err('failed');
  }
}
