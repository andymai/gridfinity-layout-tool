import Anthropic from '@anthropic-ai/sdk';

export type FailureCode = 'busy' | 'unavailable' | 'failed';

const BUSY_TYPES: ReadonlySet<string> = new Set(['rate_limit_error', 'overloaded_error']);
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
  const { status = 0, type } = caught as { status?: number; type: string | null };
  if (status === 429 || status === 529 || BUSY_TYPES.has(type ?? '')) return 'busy';
  if (REFUSED_TYPES.has(type ?? '')) return 'unavailable';
  return status >= 400 && status < 500 && status !== 408 ? 'unavailable' : 'failed';
}

export function failureDetail(caught: unknown): string {
  if (caught instanceof Anthropic.APIError) {
    const kind = caught.type ?? caught.constructor.name;
    return `API error ${caught.status ?? 'with no status'} ${kind}`;
  }
  return caught instanceof Error ? caught.message : String(caught);
}
