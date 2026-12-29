import type { VercelRequest, VercelResponse } from '@vercel/node';
import { describe, expect, it } from 'vitest';
import vercelConfig from '../vercel.json';
import handler from './missing-asset';

function answer(method: string): { status: number; cacheControl: unknown } {
  const headers = new Map<string, unknown>();
  let status = 0;
  const res = {
    setHeader: (name: string, value: unknown) => headers.set(name, value),
    status: (code: number) => {
      status = code;
      return res;
    },
    send: () => res,
    json: () => res,
    end: () => res,
  };
  handler({ method, headers: {} } as VercelRequest, res as unknown as VercelResponse);
  return { status, cacheControl: headers.get('Cache-Control') };
}

describe('a hashed file that the deployment does not have', () => {
  it.each([
    ['GET', 404],
    ['HEAD', 404],
    ['POST', 405],
  ])('answers %s with %i, and no browser keeps the answer', (method, status) => {
    expect(answer(method)).toEqual({ status, cacheControl: 'no-store' });
  });

  it.each(['/assets/:path*', '/docs/assets/:path*'])('goes to this endpoint from %s', (source) => {
    expect(vercelConfig.rewrites).toContainEqual({ source, destination: '/api/missing-asset' });
  });
});
