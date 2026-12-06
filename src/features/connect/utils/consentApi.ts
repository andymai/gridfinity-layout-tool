import { err, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { apiFetch } from '@/core/sync/apiFetch';

export interface ConsentRequest {
  readonly clientName: string;
  readonly clientHost: string;
  readonly redirectTarget: string;
  readonly scopes: readonly string[];
  /** The scopes that the maker turns on one by one. The others come with Allow. */
  readonly optional: readonly string[];
}

/** `expired` also covers an id that the server never made: it tells the two apart to no one. */
export type ConsentError = 'expired' | 'signedOut' | 'unavailable' | 'failed';

function errorOf(status: number): ConsentError {
  if (status === 404) return 'expired';
  if (status === 401) return 'signedOut';
  if (status === 503) return 'unavailable';
  return 'failed';
}

const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((one) => typeof one === 'string');

function consentRequest(value: unknown): ConsentRequest | null {
  if (typeof value !== 'object' || value === null) return null;
  const { clientName, clientHost, redirectTarget, scopes, optional } = value as Record<
    string,
    unknown
  >;
  if (
    typeof clientName !== 'string' ||
    typeof clientHost !== 'string' ||
    typeof redirectTarget !== 'string' ||
    !isStrings(scopes)
  ) {
    return null;
  }
  return {
    clientName,
    clientHost,
    redirectTarget,
    scopes,
    optional: isStrings(optional) ? optional : [],
  };
}

export async function readConsentRequest(
  id: string
): Promise<Result<ConsentRequest, ConsentError>> {
  try {
    const res = await apiFetch(`/api/oauth/consent?request=${encodeURIComponent(id)}`);
    if (!res.ok) return err(errorOf(res.status));
    const request = consentRequest(await res.json());
    return request === null ? err('failed') : ok(request);
  } catch {
    return err('failed');
  }
}

export async function answerConsentRequest(
  id: string,
  approve: boolean,
  optIn: readonly string[] = []
): Promise<Result<string, ConsentError>> {
  try {
    const res = await apiFetch('/api/oauth/consent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(approve ? { request: id, approve, optIn } : { request: id, approve }),
    });
    if (!res.ok) return err(errorOf(res.status));
    const body = (await res.json()) as { redirectTo?: unknown };
    return typeof body.redirectTo === 'string' ? ok(body.redirectTo) : err('failed');
  } catch {
    return err('failed');
  }
}
