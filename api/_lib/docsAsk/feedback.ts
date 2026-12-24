import type { VercelRequest, VercelResponse } from '@vercel/node';
import { checkRateLimit, getClientIP } from '../rateLimit.js';
import { ErrorCode, rateLimited, sendError } from '../shared.js';
import { z } from 'zod';
import { FEEDBACK_NOTE_MAX, FEEDBACK_REASONS } from '../agent/index.js';
import { clean, sessionIdField } from './history.js';
import { sendAskFeedback } from './traces.js';

export const feedbackRequestSchema = z
  .object({
    op: z.literal('feedback'),
    sessionId: sessionIdField,
    traceId: z.uuid(),
    value: z.union([z.literal(1), z.literal(-1)]),
    analytics: z.boolean().default(false),
    reason: z.enum(FEEDBACK_REASONS).optional(),
    /** The reader's own words. They go to the trace, and never to a model. */
    note: clean(z.string().trim().max(FEEDBACK_NOTE_MAX)).optional(),
  })
  .refine((body) => body.value === -1 || (body.reason === undefined && body.note === undefined));

export async function handleFeedback(
  req: VercelRequest,
  res: VercelResponse
): Promise<VercelResponse> {
  const limit = await checkRateLimit(getClientIP(req), 'docs.feedback');
  if (!limit.allowed) return rateLimited(res, limit.retryAfterSeconds);
  const body = feedbackRequestSchema.safeParse(req.body);
  if (!body.success) return sendError(res, 400, ErrorCode.VALIDATION_ERROR, 'Invalid feedback');
  const { analytics, sessionId, traceId, value, reason, note } = body.data;
  if (analytics) sendAskFeedback(sessionId, traceId, value, { reason, note });
  return res.status(204).end();
}
