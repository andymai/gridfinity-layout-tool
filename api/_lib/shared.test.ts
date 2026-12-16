import { describe, it, expect, vi } from 'vitest';
import type { VercelResponse } from '@vercel/node';
import { rateLimited } from './shared.js';

function createResponse() {
  const res = { setHeader: vi.fn(), status: vi.fn(() => res), json: vi.fn(() => res) };
  return res;
}

describe('rateLimited', () => {
  it('gives the wait in the header that clients read, and in the body', () => {
    const res = createResponse();
    rateLimited(res as unknown as VercelResponse, 42);
    expect(res.status).toHaveBeenCalledWith(429);
    expect(res.setHeader).toHaveBeenCalledWith('Retry-After', '42');
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ retryAfter: 42 }));
  });

  it('sends no header when the wait is unknown', () => {
    const res = createResponse();
    rateLimited(res as unknown as VercelResponse, undefined);
    expect(res.setHeader).not.toHaveBeenCalled();
  });
});
