import type { VercelRequest } from '@vercel/node';

/** The size of a request's body: what it declares, or what it holds when that is more. */
export function bodyBytes(req: VercelRequest): number {
  const declared = Number(req.headers['content-length'] ?? 0);
  return Math.max(declared, Buffer.byteLength(JSON.stringify(req.body ?? null)));
}
