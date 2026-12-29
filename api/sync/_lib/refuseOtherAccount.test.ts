import type { VercelRequest, VercelResponse } from '@vercel/node';
import { describe, expect, it, vi } from 'vitest';
import { refuseOtherAccount } from './refuseOtherAccount';

function check(named: string | string[] | undefined) {
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));
  const req = { headers: { 'x-sync-account': named } } as unknown as VercelRequest;
  const isRefused = refuseOtherAccount(req, { status } as unknown as VercelResponse, 'user-1');
  return { isRefused, status, json };
}

describe('refuseOtherAccount', () => {
  it.each([[undefined], ['user-1'], [['user-1', 'user-1']]])(
    'sends no answer to a request that names %j',
    (named) => {
      const { isRefused, status } = check(named);
      expect(isRefused).toBe(false);
      expect(status).not.toHaveBeenCalled();
    }
  );

  it.each([['user-2'], [''], [['user-1', 'user-2']]])(
    'answers 409 to a request that names %j',
    (named) => {
      const { isRefused, status, json } = check(named);
      expect(isRefused).toBe(true);
      expect(status).toHaveBeenCalledWith(409);
      expect(json).toHaveBeenCalledWith({
        error: 'Another account is signed in now.',
        code: 'ACCOUNT_MISMATCH',
      });
    }
  );
});
