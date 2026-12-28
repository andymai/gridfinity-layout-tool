import type { VercelRequest, VercelResponse } from '@vercel/node';
import { describe, expect, it } from 'vitest';
import vercelConfig from '../vercel.json';
import handler from './missing-asset';

const ONE_YEAR_IMMUTABLE = 'public, max-age=31536000, immutable';

describe('a hashed file that the deployment does not have', () => {
  it('gets a 404 that no browser keeps', () => {
    const headers = new Map<string, unknown>();
    let status = 0;
    const res = {
      setHeader: (name: string, value: unknown) => headers.set(name, value),
      status: (code: number) => {
        status = code;
        return res;
      },
      send: () => res,
    };

    handler({} as VercelRequest, res as unknown as VercelResponse);

    expect(status).toBe(404);
    expect(headers.get('Cache-Control')).toBe('no-store');
  });

  it('goes to this endpoint from each folder that browsers keep for a year', () => {
    const folders = vercelConfig.headers
      .filter((rule) => rule.headers.some((header) => header.value === ONE_YEAR_IMMUTABLE))
      .map((rule) => rule.source)
      .filter((source) => source.endsWith('/:path*'));
    expect(folders).toContain('/assets/:path*');

    for (const folder of folders) {
      const first = vercelConfig.rewrites.find(
        (rule) => rule.source === folder || rule.source === '/docs/:path*'
      );
      expect(first, folder).toEqual({ source: folder, destination: '/api/missing-asset' });
    }
  });
});
