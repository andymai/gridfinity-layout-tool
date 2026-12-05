import { randomBytes } from 'node:crypto';
import type { Redis } from 'ioredis';
import { oauthRequestKey } from '../redisKeys.js';
import { OAUTH_SCOPES, hashSecret } from './store.js';
import type { OAuthScope } from './store.js';

export const REQUEST_TTL_SECONDS = 10 * 60;
export const STATE_MAX_LENGTH = 512;

export interface PendingRequest {
  readonly clientId: string;
  readonly clientName: string;
  readonly clientHost: string;
  readonly redirectUri: string;
  readonly scopes: readonly OAuthScope[];
  readonly resource: string;
  readonly codeChallenge: string;
  readonly state?: string;
}

const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;

export function isCodeChallenge(value: string): boolean {
  return CHALLENGE.test(value);
}

export function parseScopes(value: string): readonly OAuthScope[] | null {
  const scopes = [...new Set(value.split(' ').filter(Boolean))];
  const known: readonly string[] = OAUTH_SCOPES;
  if (scopes.length === 0 || !scopes.every((scope) => known.includes(scope))) return null;
  return scopes as OAuthScope[];
}

// `iss` is RFC 9207: the client uses it to tell which server sent the answer.
export function clientRedirect(
  request: Pick<PendingRequest, 'redirectUri' | 'state'>,
  issuer: string,
  result: { readonly code: string } | { readonly error: string }
): string {
  const url = new URL(request.redirectUri);
  for (const [name, value] of Object.entries(result)) url.searchParams.set(name, value);
  if (request.state !== undefined) url.searchParams.set('state', request.state);
  url.searchParams.set('iss', issuer);
  return url.href;
}

export async function createPendingRequest(redis: Redis, request: PendingRequest): Promise<string> {
  const id = randomBytes(32).toString('base64url');
  await redis.set(
    oauthRequestKey(hashSecret(id)),
    JSON.stringify(request),
    'EX',
    REQUEST_TTL_SECONDS
  );
  return id;
}

function parse(raw: string | null): PendingRequest | null {
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as PendingRequest;
  } catch {
    return null;
  }
}

export async function readPendingRequest(redis: Redis, id: string): Promise<PendingRequest | null> {
  return parse(await redis.get(oauthRequestKey(hashSecret(id))));
}

/** Reads the request and deletes it in one transaction, so that one answer gets it. */
export async function takePendingRequest(redis: Redis, id: string): Promise<PendingRequest | null> {
  const key = oauthRequestKey(hashSecret(id));
  const results = await redis.multi().get(key).del(key).exec();
  if (results === null) throw new Error('OAuth request: the Redis transaction was lost');
  const [error, raw] = results[0];
  if (error) throw error;
  return parse(raw as string | null);
}
