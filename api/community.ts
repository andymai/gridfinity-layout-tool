import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireMethod } from './_lib/method.js';
import { singleParam } from './_lib/shared.js';
import { communityRequiresDescription } from './_lib/communityValidation.js';
import { communityPrintsEnabled } from './_lib/communityPrintValidation.js';
import { describeEnabled, handleDescribe } from './_lib/communityDescribe.js';
import { handlePublish } from './_lib/communityPublish.js';
import { handleList } from './_lib/communityList.js';

function handleCapabilities(res: VercelResponse): void {
  res.setHeader('Cache-Control', 'public, max-age=60');
  res.status(200).json({
    publishEnabled: process.env.COMMUNITY_PUBLISH_ENABLED === 'true',
    printsEnabled: communityPrintsEnabled(),
    requireDescription: communityRequiresDescription(),
    describeEnabled: describeEnabled(),
  });
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (!requireMethod(req, res, ['GET', 'POST'])) return;
  if (req.method === 'GET') {
    if (singleParam(req.query.capabilities) === '1') {
      handleCapabilities(res);
      return;
    }
    await handleList(req, res);
    return;
  }
  if (singleParam(req.query.describe) === '1') {
    await handleDescribe(req, res);
    return;
  }
  await handlePublish(req, res);
}
