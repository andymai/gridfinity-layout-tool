import type { VercelRequest, VercelResponse } from '@vercel/node';
import { checkRateLimit, getClientIP } from '../rateLimit.js';
import { ErrorCode, rateLimited, sendError } from '../shared.js';
import { feedbackRequestSchema } from './history.js';
import { sendAskFeedback } from './traces.js';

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
