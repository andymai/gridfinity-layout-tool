import { createHmac } from 'crypto';
import { addressGroup } from './address.js';
import type { Door } from './tools.js';

function derivedKey(purpose: string): string | null {
  const salt = process.env.TOKEN_SALT;
  return salt ? createHmac('sha256', salt).update(purpose).digest('hex') : null;
}

// A key for each door, so a turn signed for one door does not replay in the
// other, where its tools and its context differ.
export const turnKey = (door: Door): string | null =>
  derivedKey(door === 'app' ? 'app-ask turn signature' : 'docs-ask turn signature');
/** Names the account that pays for a turn, in an envelope that the browser holds. */
export function payerTag(userId: string): string | null {
  const key = derivedKey('app-ask payer');
  return key && createHmac('sha256', key).update(userId).digest('hex');
}

/** Names the address of an asker in a daily count. */
export function addressTag(ip: string): string | null {
  const key = derivedKey('app-ask address');
  return key && createHmac('sha256', key).update(addressGroup(ip)).digest('hex');
}

/** Signs the ticket that lets a waiting question trace its photo with a model. */
export const photoTraceKey = (): string | null => derivedKey('app-ask photo trace');

export const pendingKey = (door: Door): string | null =>
  derivedKey(door === 'app' ? 'app-ask pending signature' : 'docs-ask pending signature');
