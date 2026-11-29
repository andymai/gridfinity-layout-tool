import type { VercelRequest } from '@vercel/node';

const PRODUCTION_ORIGIN = 'https://gridfinitylayouttool.com';

/**
 * The app origin that tool links point to: a preview deployment links to
 * itself, so a link format that is new on its branch can be opened there.
 */
export function appOrigin(env: Readonly<Record<string, string | undefined>> = process.env): string {
  return env.VERCEL_ENV === 'preview' && env.VERCEL_URL
    ? `https://${env.VERCEL_URL}`
    : PRODUCTION_ORIGIN;
}

// The browser panel is same-origin, so a request from another site is a
// script spending this site's budget. Comparing with Host and not with a
// fixed list lets every domain of one deployment in, branch aliases too.
export function originAllowed(req: VercelRequest): boolean {
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  if (process.env.VERCEL_ENV !== 'production' && /^http:\/\/localhost(:\d+)?$/.test(origin))
    return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}
