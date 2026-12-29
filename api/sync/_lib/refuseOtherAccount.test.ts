import { describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { refuseOtherAccount } from './refuseOtherAccount.js';

function ask(named?: string | string[]) {
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));
  const req = { headers: { 'x-sync-account': named } } as unknown as VercelRequest;
  const refused = refuseOtherAccount(req, { status } as unknown as VercelResponse, 'ann');
  return { refused, status, json };
}

describe('refuseOtherAccount', () => {
  it.each([[undefined], ['ann'], [['ann', 'ann']]])('lets %j through unanswered', (named) => {
    const { refused, status } = ask(named);
    expect(refused).toBe(false);
    expect(status).not.toHaveBeenCalled();
  });

  it.each([['ben'], [''], [['ann', 'ben']]])('answers 409 to %j', (named) => {
    const { refused, status, json } = ask(named);
    expect(refused).toBe(true);
    expect(status).toHaveBeenCalledWith(409);
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ code: 'ACCOUNT_MISMATCH' }));
  });
});
