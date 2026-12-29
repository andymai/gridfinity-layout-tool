import type { VercelRequest, VercelResponse } from '@vercel/node';
import { ErrorCode, sendError, SYNC_ACCOUNT_HEADER } from '../../_lib/shared.js';

export function refuseOtherAccount(
  req: VercelRequest,
  res: VercelResponse,
  userId: string
): boolean {
  const named = req.headers[SYNC_ACCOUNT_HEADER.toLowerCase()];
  if (named === undefined) return false;
  if ([named].flat().every((account) => account === userId)) return false;
  sendError(res, 409, ErrorCode.ACCOUNT_MISMATCH, 'Another account is signed in now.');
  return true;
}
