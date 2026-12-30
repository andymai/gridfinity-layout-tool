import type { VercelRequest } from '@vercel/node';
import { staffAccount } from '../docsAsk/access.js';

/**
 * `PHOTO_TRACE_ENABLED=true` opens the AI trace to everyone, and `staff` to
 * the signed-in accounts in `APP_ASSISTANT_STAFF`. A build with no API key,
 * such as a self-hosted one, has no AI trace.
 */
export async function photoTraceAccess(
  req: VercelRequest
): Promise<'everyone' | 'staff' | 'closed'> {
  if (!process.env.ANTHROPIC_API_KEY) return 'closed';
  const flag = process.env.PHOTO_TRACE_ENABLED;
  if (flag === 'true') return 'everyone';
  if (flag !== 'staff') return 'closed';
  return (await staffAccount(req)) ? 'staff' : 'closed';
}
