import type { VercelRequest, VercelResponse } from '@vercel/node';
import { appOrigin } from '../_lib/docsAsk/origin.js';
import {
  accountAccessEnabled,
  authorizationServerMetadata,
  protectedResourceMetadata,
} from '../_lib/oauth/metadata.js';

/**
 * The two OAuth discovery documents. `vercel.json` rewrites the `/.well-known/` paths to
 * this function with `doc` set.
 */
export default function handler(req: VercelRequest, res: VercelResponse): VercelResponse {
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (!accountAccessEnabled()) return res.status(503).json({ error: 'temporarily_unavailable' });
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET, OPTIONS');
    return res.status(405).json({ error: 'invalid_request' });
  }
  const origin = appOrigin();
  res.setHeader('Cache-Control', 'public, max-age=300');
  if (req.query.doc === 'resource') return res.status(200).json(protectedResourceMetadata(origin));
  if (req.query.doc === 'server') return res.status(200).json(authorizationServerMetadata(origin));
  return res.status(404).json({ error: 'not_found' });
}
