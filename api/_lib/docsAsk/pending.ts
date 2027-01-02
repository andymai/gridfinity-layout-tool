import { createHmac, timingSafeEqual } from 'crypto';
import type { Redis } from 'ioredis';
import { docsAskResumeKey } from '../redisKeys.js';
import type { ClientResult } from './clientTools.js';
import type { AskCommand, OnScreen } from '../agent/index.js';
import type { PaidTurn } from './paid.js';
import type { TurnLevel } from './levels.js';
import { signedPhoto } from './photo.js';
import type { PhotoNote } from './photo.js';

export const PENDING_TTL_MS = 15 * 60 * 1000;
// Longer than the envelope lives, so a nonce cannot be claimed again before it expires.
const NONCE_TTL_SECONDS = Math.ceil(PENDING_TTL_MS / 1000) + 60;

// A level that did not go lower hashes as it did before this field existed.
const loweredOf = ({ lowered }: TurnLevel): unknown[] =>
  lowered === undefined ? [] : [lowered.from, lowered.until ?? null];

/**
 * A turn that waits for the reader's browser: what the model said so far,
 * the browser results that earlier rounds of the turn got, the rounds used,
 * and the running total of the turn's size. The server keeps no state, so
 * the panel holds this signed copy and sends it back with the new results.
 */
export interface PendingFields {
  readonly question: string;
  readonly page: string;
  readonly locale: string;
  readonly messages: readonly unknown[];
  readonly results: readonly ClientResult[];
  readonly rounds: number;
  /** What the last round read and wrote, as the API counted it. */
  readonly tokens: number;
  readonly issuedAt: number;
  readonly nonce: string;
  readonly command?: AskCommand;
  /** The turn's photo, as its hash and size: each resume must send the same image again. */
  readonly photo?: PhotoNote;
  readonly onScreen?: OnScreen;
  /** Signed, so a browser cannot move a question of Quick to Standard. */
  readonly level?: TurnLevel;
  /** The form of the chat that the turn reads (`withWholeDocs`). */
  readonly wholeDocs?: true;
  /** The credits that the question used so far, and whose they were, or the allowance that pays. */
  readonly paid?: PaidTurn;
  /** The trace of the question so far, over each request that it took. */
  readonly trace?: PendingTrace;
}

export const TRACE_LIST_MAX = 64;
export const TRACE_ITEM_MAX = 200;

export interface PendingTrace {
  /** The trace id of the question's first request. */
  readonly id: string;
  /** The server time of the requests so far. */
  readonly seconds: number;
  readonly costUsd: number;
  readonly steps: readonly string[];
  readonly links: readonly string[];
}

const count = (value: number): number => (Number.isFinite(value) && value > 0 ? value : 0);
// Cut to the bounds of the schema, so a resume never refuses a trace that the server wrote.
const bounded = (list: readonly string[]): string[] =>
  list.slice(0, TRACE_LIST_MAX).map((item) => item.slice(0, TRACE_ITEM_MAX));

export interface RequestPart {
  readonly generations: readonly { readonly costUsd: number }[];
  readonly steps: readonly string[];
  readonly links: readonly string[];
}

export function nextTrace(
  earlier: PendingTrace | undefined,
  id: string,
  seconds: number,
  part: RequestPart
): PendingTrace {
  const costUsd = part.generations.reduce((sum, g) => sum + g.costUsd, 0);
  return {
    id: earlier?.id ?? id,
    seconds: count((earlier?.seconds ?? 0) + seconds),
    costUsd: count((earlier?.costUsd ?? 0) + costUsd),
    steps: bounded([...(earlier?.steps ?? []), ...part.steps]),
    links: bounded([...(earlier?.links ?? []), ...part.links]),
  };
}

const signedTrace = (trace: PendingTrace): unknown[] => [
  trace.id,
  trace.seconds,
  trace.costUsd,
  trace.steps,
  trace.links,
];

// The envelope signs the head of the chain that it was asked from, so it goes
// on only after those same turns.
export function pendingSignature(key: string, pending: PendingFields, head: string): string {
  return createHmac('sha256', key)
    .update(
      JSON.stringify([
        'pending',
        head,
        pending.question,
        pending.page,
        pending.locale,
        pending.messages,
        pending.results,
        pending.rounds,
        pending.tokens,
        pending.issuedAt,
        pending.nonce,
        // An envelope without a command hashes as it did before commands existed.
        ...(pending.command === undefined ? [] : [{ command: pending.command }]),
        ...(pending.photo === undefined ? [] : [signedPhoto(pending.photo)]),
        // A list, so the key order of the object that the panel sends back does not matter.
        ...(pending.trace === undefined ? [] : [{ trace: signedTrace(pending.trace) }]),
        ...(pending.onScreen === undefined ? [] : [{ onScreen: pending.onScreen }]),
        ...(pending.level === undefined
          ? []
          : [
              {
                level: [
                  pending.level.on,
                  pending.level.stepUp ?? null,
                  ...loweredOf(pending.level),
                ],
              },
            ]),
        ...(pending.paid === undefined
          ? []
          : [
              {
                paid: [
                  pending.paid.id,
                  pending.paid.credits,
                  pending.paid.by,
                  ...(pending.paid.allowance ? ['allowance'] : []),
                ],
              },
            ]),
        ...(pending.wholeDocs === undefined ? [] : [{ wholeDocs: pending.wholeDocs }]),
      ])
    )
    .digest('hex');
}

export function pendingCheck(
  key: string,
  pending: PendingFields & { readonly signature: string },
  now: number,
  head: string
): 'ok' | 'forged' | 'expired' {
  const expected = Buffer.from(pendingSignature(key, pending, head), 'hex');
  const given = Buffer.from(pending.signature, 'hex');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return 'forged';
  return now - pending.issuedAt > PENDING_TTL_MS || pending.issuedAt > now ? 'expired' : 'ok';
}

const localNonces = new Map<string, number>();

/** Gives a claim back, for a request that did nothing with it. */
export async function releaseNonce(
  redis: Redis | null,
  nonce: string,
  keyOf: (nonce: string) => string = docsAskResumeKey
): Promise<void> {
  const key = keyOf(nonce);
  if (redis) await redis.del(key);
  else localNonces.delete(key);
}

/**
 * Claims a nonce once, so a resume cannot run twice. Without Redis only a
 * development server goes on, with a set in memory; production has no replay
 * protection then, so it refuses.
 */
export async function claimNonce(
  redis: Redis | null,
  nonce: string,
  production: boolean,
  now: number,
  keyOf: (nonce: string) => string = docsAskResumeKey,
  seconds: number = NONCE_TTL_SECONDS
): Promise<'claimed' | 'used' | 'unavailable'> {
  const key = keyOf(nonce);
  if (redis) {
    const set = await redis.set(key, '1', 'EX', seconds, 'NX');
    return set === 'OK' ? 'claimed' : 'used';
  }
  if (production) return 'unavailable';
  for (const [held, until] of localNonces) {
    if (now > until) localNonces.delete(held);
  }
  if (localNonces.has(key)) return 'used';
  localNonces.set(key, now + seconds * 1000);
  return 'claimed';
}
