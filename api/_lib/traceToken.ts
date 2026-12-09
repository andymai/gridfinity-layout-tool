import { createHmac, randomUUID, timingSafeEqual } from 'crypto';

/**
 * A GPU trace token: `v1.<payload>.<signature>`, both parts base64url. The
 * payload is JSON `{ "exp": <unix seconds>, "nonce": <uuid> }`, and the
 * signature is HMAC-SHA256 over `v1.<payload>` with the secret this API and
 * the trace service share. `services/trace/trace_service/tokens.py` checks the
 * same format; keep the two in step.
 */
export const TRACE_TOKEN_TTL_SECONDS = 300;

const VERSION = 'v1';

function sign(secret: string, signed: string): string {
  return createHmac('sha256', secret).update(signed).digest('base64url');
}

export function mintTraceToken(
  secret: string,
  nowSeconds: number,
  nonce: string = randomUUID()
): string {
  const payload = Buffer.from(
    JSON.stringify({ exp: nowSeconds + TRACE_TOKEN_TTL_SECONDS, nonce })
  ).toString('base64url');
  const signed = `${VERSION}.${payload}`;
  return `${signed}.${sign(secret, signed)}`;
}

/** Whether `token` is one this secret signed, with a nonce, and it has not expired. */
export function traceTokenValid(secret: string, token: string, nowSeconds: number): boolean {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== VERSION) return false;
  const expected = Buffer.from(sign(secret, `${parts[0]}.${parts[1]}`));
  const given = Buffer.from(parts[2]);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return false;
  try {
    const { exp, nonce } = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
      exp?: unknown;
      nonce?: unknown;
    };
    return typeof nonce === 'string' && nonce !== '' && typeof exp === 'number' && nowSeconds < exp;
  } catch {
    return false;
  }
}
