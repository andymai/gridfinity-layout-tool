import { err, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { apiFetch } from '@/core/sync/apiFetch';

export interface AssistantGrant {
  readonly id: string;
  readonly clientName: string;
  readonly clientHost: string;
  readonly scopes: readonly string[];
  readonly createdAt: number;
}

export type GrantsError = 'failed';

function isGrant(value: unknown): value is AssistantGrant {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === 'string' &&
    typeof record.clientName === 'string' &&
    typeof record.clientHost === 'string' &&
    typeof record.createdAt === 'number' &&
    Array.isArray(record.scopes) &&
    record.scopes.every((scope) => typeof scope === 'string')
  );
}

export async function readGrants(): Promise<Result<AssistantGrant[], GrantsError>> {
  try {
    const res = await apiFetch('/api/oauth/grants');
    if (!res.ok) return err('failed');
    const body = (await res.json()) as { grants?: unknown };
    return Array.isArray(body.grants) && body.grants.every(isGrant)
      ? ok(body.grants)
      : err('failed');
  } catch {
    return err('failed');
  }
}

export async function endGrant(id: string): Promise<Result<null, GrantsError>> {
  try {
    const res = await apiFetch(`/api/oauth/grants?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    // 404: another tab or device ended it, so it is gone, which is what the maker asked for.
    return res.ok || res.status === 404 ? ok(null) : err('failed');
  } catch {
    return err('failed');
  }
}
