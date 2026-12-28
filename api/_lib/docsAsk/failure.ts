import Anthropic from '@anthropic-ai/sdk';

export type FailureCode = 'busy' | 'unavailable' | 'failed';

const BUSY_TYPES: ReadonlySet<string> = new Set(['rate_limit_error', 'overloaded_error']);
const BUSY_STATUSES: ReadonlySet<number> = new Set([429, 529]);
const REFUSED_TYPES: ReadonlySet<string> = new Set([
  'invalid_request_error',
  'authentication_error',
  'billing_error',
  'permission_error',
  'not_found_error',
  'request_too_large',
]);

export function failureCode(caught: unknown): FailureCode {
  if (caught instanceof Anthropic.CredentialsError) return 'unavailable';
  if (!(caught instanceof Anthropic.APIError)) return 'failed';
  const status: number | undefined = (caught as Anthropic.APIError).status;
  const type: string | null = (caught as Anthropic.APIError).type;
  if (
    (status !== undefined && BUSY_STATUSES.has(status)) ||
    (type !== null && BUSY_TYPES.has(type))
  )
    return 'busy';
  if (type !== null && REFUSED_TYPES.has(type)) return 'unavailable';
  if (status !== undefined && status >= 400 && status < 500 && status !== 408) return 'unavailable';
  return 'failed';
}

export function failureDetail(caught: unknown): string {
  if (caught instanceof Anthropic.APIError) {
    const kind = caught.type ?? caught.constructor.name;
    return `API error ${caught.status ?? 'with no status'} ${kind}`;
  }
  return caught instanceof Error ? caught.message : String(caught);
}
