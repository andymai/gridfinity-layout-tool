import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireMethod } from './_lib/method.js';

/**
 * The answer for a hashed file that this deployment does not have.
 *
 * `vercel.json` sets the one-year `Cache-Control` by path, so the host sends it with
 * a 404 too, and the browser then never asks for the file again. Only a header from a
 * function replaces that rule.
 */
export default function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  if (!requireMethod(req, res, ['GET', 'HEAD'])) return;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  return res.status(404).send('Not found');
}
