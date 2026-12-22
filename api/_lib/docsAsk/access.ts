import type { VercelRequest } from '@vercel/node';
import { readOptionalSession } from '../session.js';
import type { Door } from './tools.js';

export function doorOf(value: unknown): Door {
  return value === 'app' ? 'app' : 'docs';
}

function openToEveryone(door: Door): boolean {
  const flag =
    door === 'app' ? process.env.APP_ASSISTANT_ENABLED : process.env.DOCS_ASSISTANT_ENABLED;
  return flag === 'true' && Boolean(process.env.ANTHROPIC_API_KEY);
}

// The docs hand changes to the app, so they offer them only while the app door is open to everyone.
export const changesOn = (door: Door): boolean => door === 'app' || openToEveryone('app');

export const isStaff = (userId: string): boolean => staffIds().has(userId);

function staffIds(): ReadonlySet<string> {
  const listed = (process.env.APP_ASSISTANT_STAFF ?? '').split(',').map((id) => id.trim());
  return new Set(listed.filter((id) => id !== ''));
}

/** A signed-in account in `APP_ASSISTANT_STAFF`, at either door, whether or not staff mode is on. */
export async function staffAccount(req: VercelRequest): Promise<boolean> {
  if (staffIds().size === 0) return false;
  const session = await readOptionalSession(req);
  return session !== null && isStaff(session.userId);
}

/**
 * `APP_ASSISTANT_ENABLED=staff` opens the app door only to the signed-in
 * accounts in `APP_ASSISTANT_STAFF`. The account comes from the verified
 * session cookie and never from the request, so a forged, expired or unknown
 * session is turned away.
 */
export async function doorAccess(
  door: Door,
  req: VercelRequest
): Promise<'everyone' | 'staff' | 'closed'> {
  if (openToEveryone(door)) return 'everyone';
  if (door !== 'app' || process.env.APP_ASSISTANT_ENABLED !== 'staff') return 'closed';
  if (!process.env.ANTHROPIC_API_KEY) return 'closed';
  const staff = staffIds();
  if (staff.size === 0) return 'closed';
  const session = await readOptionalSession(req);
  return session !== null && staff.has(session.userId) ? 'staff' : 'closed';
}
