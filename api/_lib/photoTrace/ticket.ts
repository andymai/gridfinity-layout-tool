import { MAX_ROUNDS } from '../docsAsk/prompt.js';
import { createHmac, timingSafeEqual } from 'crypto';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import { photoTraceKey } from '../docsAsk/keys.js';
import { claimNonce, PENDING_TTL_MS, releaseNonce } from '../docsAsk/pending.js';
import { photoTraceTicketKey } from '../redisKeys.js';

/**
 * Lets a question that waits for the reader's browser trace its photo with a
 * model as part of the question: the question is counted or paid already, so
 * the trace takes no second one. The server keeps no chat, so the panel holds
 * the ticket and sends it with the photo.
 */
export const ticketSchema = z
  .object({
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    /** The trace id of the question's first request: the same in each of its rounds. */
    turn: z.string().min(1).max(64),
    /** The paid budget pays for the question, so it pays for its trace too. */
    paid: z.boolean(),
    /** The payer tag of the Supporter whose allowance pays. */
    by: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
    issuedAt: z.number().int().positive(),
    signature: z.string().regex(/^[0-9a-f]{64}$/),
  })
  .strict();

export type TraceTicket = z.infer<typeof ticketSchema>;
type TicketFields = Omit<TraceTicket, 'signature'>;

const signatureOf = (key: string, ticket: TicketFields): string =>
  createHmac('sha256', key)
    .update(
      JSON.stringify([
        'photo trace',
        ticket.sha256,
        ticket.turn,
        ticket.paid,
        ticket.issuedAt,
        ...(ticket.by === undefined ? [] : [ticket.by]),
      ])
    )
    .digest('hex');

/** Null: this server has no key to sign with. */
export function issueTicket(
  fields: Omit<TicketFields, 'issuedAt'>,
  now = Date.now()
): TraceTicket | null {
  const key = photoTraceKey();
  if (key === null) return null;
  const ticket = { ...fields, issuedAt: now };
  return { ...ticket, signature: signatureOf(key, ticket) };
}

/** `sha256` is the hash of the photo that came with the ticket. */
export function checkTicket(
  ticket: TraceTicket,
  sha256: string,
  now: number
): 'ok' | 'forged' | 'expired' {
  const key = photoTraceKey();
  if (key === null || ticket.sha256 !== sha256) return 'forged';
  const expected = Buffer.from(signatureOf(key, ticket), 'hex');
  const given = Buffer.from(ticket.signature, 'hex');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return 'forged';
  return now - ticket.issuedAt > PENDING_TTL_MS || ticket.issuedAt > now ? 'expired' : 'ok';
}

// Each round of a question can issue a ticket, each good for `PENDING_TTL_MS` more.
const CLAIM_SECONDS = Math.ceil((MAX_ROUNDS * PENDING_TTL_MS) / 1000) + 60;

/** By the question and not the ticket: each round of a question issues a ticket, and one trace serves them all. */
export function claimTicket(
  redis: Redis | null,
  turn: string,
  production: boolean,
  now: number
): Promise<'claimed' | 'used' | 'unavailable'> {
  return claimNonce(redis, turn, production, now, photoTraceTicketKey, CLAIM_SECONDS);
}

/** For a claim whose trace made no model call, so the question can trace later. */
export function releaseTicket(redis: Redis | null, turn: string): Promise<void> {
  return releaseNonce(redis, turn, photoTraceTicketKey);
}
