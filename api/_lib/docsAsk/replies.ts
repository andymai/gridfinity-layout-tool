import type { VercelResponse } from '@vercel/node';
import { ErrorCode, sendError } from '../shared.js';

export const tooLong = (res: VercelResponse): VercelResponse =>
  sendError(
    res,
    413,
    ErrorCode.SIZE_LIMIT,
    'The conversation is too long. Condense it or start a new chat.'
  );

/** A Deep question without the credits for it: the panel showed another balance, or another price. */
export const noCredits = (res: VercelResponse): VercelResponse =>
  res.status(402).json({ error: 'Not enough credits', code: 'NO_CREDITS' });

/** A Deep question of an asker who is no Supporter, once credits are off sale. */
export const supportersOnly = (res: VercelResponse): VercelResponse =>
  res.status(402).json({
    error: 'Deep comes with an AI Pass',
    code: 'SUPPORTERS_ONLY',
    supporter: null,
  });

export const repeated = (res: VercelResponse): VercelResponse =>
  sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'A turn repeats in the chat');

// JSON.stringify leaves U+2028 and U+2029 raw. A reader that splits lines on
// them loses the event, and its turn then fails its signature.
const SEPARATORS = /[\u2028\u2029]/g;
const escapeSeparator = (char: string): string => (char === '\u2028' ? '\\u2028' : '\\u2029');

export function writeEvent(res: VercelResponse, event: string, data: unknown): void {
  res.write(
    `event: ${event}\ndata: ${JSON.stringify(data).replace(SEPARATORS, escapeSeparator)}\n\n`
  );
}
