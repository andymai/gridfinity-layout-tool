import type { VercelRequest, VercelResponse } from '@vercel/node';
import { ErrorCode, SYNC_ACCOUNT_HEADER, sendError } from '../../_lib/shared.js';

function namesOtherAccount(req: VercelRequest, userId: string): boolean {
  const named = req.headers[SYNC_ACCOUNT_HEADER.toLowerCase()];
  if (named === undefined) return false;
  return (Array.isArray(named) ? named : [named]).some((account) => account !== userId);
}

export function refuseOtherAccount(
  req: VercelRequest,
  res: VercelResponse,
  userId: string
): boolean {
  if (!namesOtherAccount(req, userId)) return false;
  sendError(res, 409, ErrorCode.ACCOUNT_MISMATCH, 'Another account is signed in now.');
  return true;
}
