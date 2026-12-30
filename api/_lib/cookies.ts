import type { VercelRequest, VercelResponse } from '@vercel/node';

/**
 * Cookie helpers for the auth flow.
 *
 * Three cookies in play:
 *   1. Session cookie  — `__Host-gflt_session` (prod) / `gflt_session` (dev). 1 year.
 *      Holds the opaque session token; verified by KV lookup, not signature. The
 *      KV record ends the session, often long before the cookie goes.
 *   2. OAuth state     — `__Host-gflt_oauth_state` (prod) / `gflt_oauth_state`
 *      (dev). Short-lived (10 min). CSRF token for the OAuth round-trip;
 *      compared byte-for-byte against the provider's `state` param on callback.
 *   3. PKCE verifier   — `__Host-gflt_oauth_verifier` (prod) /
 *      `gflt_oauth_verifier` (dev). Short-lived (10 min). Only set for
 *      providers that use PKCE (Google). GitHub doesn't use PKCE.
 *
 * Why no HMAC signing: with `HttpOnly + Secure + SameSite=Lax`, client JS can't
 * read or write these cookies. Browser-enforced cookie isolation provides the
 * integrity guarantee. Session tokens are opaque random values looked up in KV;
 * tampering yields a key that doesn't exist (lookup returns null → 401).
 *
 * The `__Host-` prefix in production enforces Path=/ + Secure + no Domain
 * attribute, which prevents subdomain confusion attacks. The prefix requires
 * Secure (HTTPS), so we drop it in local dev where HTTP is fine.
 *
 * All THREE carry the prefix, not just the session. Cookie integrity is the
 * only anti-CSRF defense the OAuth callback has: it is a cross-site top-level
 * GET, so checkCsrfDefense cannot apply, the state comparison has no
 * per-victim binding, and GitHub uses no PKCE. Without the prefix these two
 * can be scoped to the registrable domain and planted by a sibling subdomain
 * (cookie tossing), which turns the state check into a formality and lets an
 * attacker sign a victim into the attacker's own account.
 */

const SESSION_COOKIE_NAME_PROD = '__Host-gflt_session';
const SESSION_COOKIE_NAME_DEV = 'gflt_session';
const STATE_COOKIE_NAME_PROD = '__Host-gflt_oauth_state';
const STATE_COOKIE_NAME_DEV = 'gflt_oauth_state';
const VERIFIER_COOKIE_NAME_PROD = '__Host-gflt_oauth_verifier';
const VERIFIER_COOKIE_NAME_DEV = 'gflt_oauth_verifier';
const CONSENT_BROWSER_COOKIE_NAME_PROD = '__Host-gflt_consent_browser';
const CONSENT_BROWSER_COOKIE_NAME_DEV = 'gflt_consent_browser';

/** The longest life of a session, however often it is used. */
export const SESSION_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;
const OAUTH_TEMP_MAX_AGE_SECONDS = 10 * 60; // 10 minutes

function isSecureContext(): boolean {
  return process.env.VERCEL_ENV === 'production' || process.env.VERCEL_ENV === 'preview';
}

export function getSessionCookieName(): string {
  return isSecureContext() ? SESSION_COOKIE_NAME_PROD : SESSION_COOKIE_NAME_DEV;
}

function getStateCookieName(): string {
  return isSecureContext() ? STATE_COOKIE_NAME_PROD : STATE_COOKIE_NAME_DEV;
}

function getVerifierCookieName(): string {
  return isSecureContext() ? VERIFIER_COOKIE_NAME_PROD : VERIFIER_COOKIE_NAME_DEV;
}

interface CookieOptions {
  maxAgeSeconds: number;
  /** Override Secure for the session cookie in dev (HTTP). */
  secure?: boolean;
}

function buildCookie(name: string, value: string, opts: CookieOptions): string {
  const parts = [
    `${name}=${value}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${opts.maxAgeSeconds}`,
  ];
  if (opts.secure ?? isSecureContext()) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

function buildClearCookie(name: string): string {
  return `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${
    isSecureContext() ? '; Secure' : ''
  }`;
}

export function setSessionCookie(res: VercelResponse, token: string): void {
  appendSetCookie(
    res,
    buildCookie(getSessionCookieName(), token, {
      maxAgeSeconds: SESSION_MAX_AGE_SECONDS,
    })
  );
}

export function clearSessionCookie(res: VercelResponse): void {
  appendSetCookie(res, buildClearCookie(getSessionCookieName()));
}

export function setOAuthStateCookie(res: VercelResponse, state: string): void {
  appendSetCookie(
    res,
    buildCookie(getStateCookieName(), state, { maxAgeSeconds: OAUTH_TEMP_MAX_AGE_SECONDS })
  );
}

export function setOAuthVerifierCookie(res: VercelResponse, verifier: string): void {
  appendSetCookie(
    res,
    buildCookie(getVerifierCookieName(), verifier, { maxAgeSeconds: OAUTH_TEMP_MAX_AGE_SECONDS })
  );
}

export function clearOAuthCookies(res: VercelResponse): void {
  appendSetCookie(res, buildClearCookie(getStateCookieName()));
  appendSetCookie(res, buildClearCookie(getVerifierCookieName()));
}

// One cookie for each consent request. With one shared cookie, two requests that start at
// the same time in a new browser would each set another secret, and the first would lose its own.
function getConsentBrowserCookieName(tag: string): string {
  const name = isSecureContext()
    ? CONSENT_BROWSER_COOKIE_NAME_PROD
    : CONSENT_BROWSER_COOKIE_NAME_DEV;
  return `${name}_${tag}`;
}

export function setConsentBrowserCookie(res: VercelResponse, tag: string, value: string): void {
  appendSetCookie(
    res,
    buildCookie(getConsentBrowserCookieName(tag), value, {
      maxAgeSeconds: OAUTH_TEMP_MAX_AGE_SECONDS,
    })
  );
}

export function clearConsentBrowserCookie(res: VercelResponse, tag: string): void {
  appendSetCookie(res, buildClearCookie(getConsentBrowserCookieName(tag)));
}

export function readConsentBrowserCookie(req: VercelRequest, tag: string): string | null {
  return readCookie(req, getConsentBrowserCookieName(tag));
}

export function readSessionCookie(req: VercelRequest): string | null {
  return readCookie(req, getSessionCookieName());
}

export function readOAuthStateCookie(req: VercelRequest): string | null {
  return readCookie(req, getStateCookieName());
}

export function readOAuthVerifierCookie(req: VercelRequest): string | null {
  return readCookie(req, getVerifierCookieName());
}

/** A damaged value counts as no cookie, or it would break every request until it expires. */
function readCookie(req: VercelRequest, name: string): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    const key = part.slice(0, eq).trim();
    if (key === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

/**
 * Append a Set-Cookie header without clobbering any prior value. Vercel's
 * `res.setHeader` replaces; using `appendHeader` (Node 18+) accumulates.
 */
function appendSetCookie(res: VercelResponse, value: string): void {
  const existing = res.getHeader('Set-Cookie');
  if (existing === undefined) {
    res.setHeader('Set-Cookie', value);
    return;
  }
  const arr = Array.isArray(existing) ? existing.map(String) : [String(existing)];
  arr.push(value);
  res.setHeader('Set-Cookie', arr);
}
