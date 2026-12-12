import { createHash, createHmac, randomUUID, timingSafeEqual } from 'crypto';

/**
 * A GPU trace token: `v1.<payload>.<signature>`, both parts base64url. The
 * payload is JSON `{ "exp": <unix seconds>, "nonce": <uuid> }`, with
 * `"scan": <scan id>` in a token for one photo of an assistant's scan. The
 * signature is HMAC-SHA256 over `v1.<payload>` with the secret this API and
 * the trace service share. `services/trace/trace_service/tokens.py` checks the
 * same format; keep the two in step.
 */
/** As long as an open scan keeps its GPU up, which the token's pings to `/warm` do. */
export const TRACE_TOKEN_TTL_SECONDS = 600;

const VERSION = 'v1';

function sign(secret: string, signed: string): string {
  return createHmac('sha256', secret).update(signed).digest('base64url');
}

export function mintTraceToken(
  secret: string,
  nowSeconds: number,
  nonce: string = randomUUID(),
  scan?: string
): string {
  const exp = nowSeconds + TRACE_TOKEN_TTL_SECONDS;
  const payload = Buffer.from(
    JSON.stringify({ exp, nonce, ...(scan === undefined ? {} : { scan }) })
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

// The service signs a relay for 120 s; the rest covers the two clocks.
const RELAY_MOST_SECONDS = 180;

/**
 * Whether `header` is the trace service's `X-Trace-Relay` for these outlines
 * of this scan: `v1.<exp>.<signature>`, the signature HMAC-SHA256 over
 * `relay.v1.<scan>.<exp>.<sha256 hex of svg>`. `services/trace/trace_service/relay.py`
 * signs it; keep the two in step.
 */
export function relaySigned(
  secret: string,
  scan: string,
  svg: string,
  header: string | undefined,
  nowSeconds: number
): boolean {
  const parts = (header ?? '').split('.');
  if (parts.length !== 3 || parts[0] !== VERSION || !/^\d{1,12}$/.test(parts[1])) return false;
  const exp = Number(parts[1]);
  if (nowSeconds >= exp || exp > nowSeconds + RELAY_MOST_SECONDS) return false;
  const digest = createHash('sha256').update(svg).digest('hex');
  const expected = Buffer.from(sign(secret, `relay.${VERSION}.${scan}.${exp}.${digest}`));
  const given = Buffer.from(parts[2]);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
