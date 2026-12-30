import { isPrepareFailure } from '@/agent/contract/prepareFailure';

export function isFailedChange(result: {
  readonly status?: unknown;
  readonly data?: unknown;
}): boolean {
  if (result.status === 'unavailable' || result.status === 'failed') return true;
  if (result.status !== 'shared') return false;
  return isPrepareFailure((result.data as { reason?: unknown } | null | undefined)?.reason);
}
