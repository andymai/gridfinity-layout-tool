import { MAX_ROUNDS } from '../docsAsk/prompt.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PENDING_TTL_MS } from '../docsAsk/pending.js';
import { checkTicket, claimTicket, releaseTicket, issueTicket, ticketSchema } from './ticket.js';

const SHA = 'a'.repeat(64);
const NOW = 1_800_000_000_000;

describe('photo trace ticket', () => {
  beforeEach(() => {
    vi.stubEnv('TOKEN_SALT', 'salt');
  });

  it('holds for the photo and the question that it was issued for', () => {
    const ticket = issueTicket({ sha256: SHA, turn: 'turn-1', paid: false }, NOW);
    expect(ticket && ticketSchema.safeParse(ticket).success).toBe(true);
    if (ticket === null) return;
    expect(checkTicket(ticket, SHA, NOW + 1000)).toBe('ok');
  });

  it('is forged for another photo, and when any field changes', () => {
    const ticket = issueTicket({ sha256: SHA, turn: 'turn-1', paid: false }, NOW);
    if (ticket === null) throw new Error('no ticket');
    expect(checkTicket(ticket, 'b'.repeat(64), NOW)).toBe('forged');
    expect(checkTicket({ ...ticket, turn: 'turn-2' }, SHA, NOW)).toBe('forged');
    expect(checkTicket({ ...ticket, paid: true }, SHA, NOW)).toBe('forged');
    expect(checkTicket({ ...ticket, issuedAt: NOW + 5 }, SHA, NOW + 10)).toBe('forged');
    expect(checkTicket({ ...ticket, signature: 'c'.repeat(64) }, SHA, NOW)).toBe('forged');
    expect(checkTicket({ ...ticket, signature: 'cc' }, SHA, NOW)).toBe('forged');
  });

  it('names the Supporter whose allowance pays, and nobody can change or drop that', () => {
    const by = 'd'.repeat(64);
    const ticket = issueTicket({ sha256: SHA, turn: 'turn-1', paid: true, by }, NOW);
    if (ticket === null) throw new Error('no ticket');
    expect(ticketSchema.safeParse(ticket).success).toBe(true);
    expect(checkTicket(ticket, SHA, NOW)).toBe('ok');
    const { by: _by, ...nobody } = ticket;
    expect(checkTicket(nobody, SHA, NOW)).toBe('forged');
    expect(checkTicket({ ...ticket, by: 'e'.repeat(64) }, SHA, NOW)).toBe('forged');
  });

  it('ends with the turn that waits, and is not good before its time', () => {
    const ticket = issueTicket({ sha256: SHA, turn: 'turn-1', paid: false }, NOW);
    if (ticket === null) throw new Error('no ticket');
    expect(checkTicket(ticket, SHA, NOW + PENDING_TTL_MS)).toBe('ok');
    expect(checkTicket(ticket, SHA, NOW + PENDING_TTL_MS + 1)).toBe('expired');
    expect(checkTicket(ticket, SHA, NOW - 1)).toBe('expired');
  });

  it('is not issued, and never holds, without a key', () => {
    const ticket = issueTicket({ sha256: SHA, turn: 'turn-1', paid: false }, NOW);
    vi.stubEnv('TOKEN_SALT', '');
    expect(issueTicket({ sha256: SHA, turn: 'turn-1', paid: false }, NOW)).toBeNull();
    expect(ticket && checkTicket(ticket, SHA, NOW)).toBe('forged');
  });

  it('is claimed one time for a question, whatever round issued it', async () => {
    const set = vi.fn().mockResolvedValueOnce('OK').mockResolvedValueOnce(null);
    const redis = { set } as never;
    expect(await claimTicket(redis, 'turn-1', true, NOW)).toBe('claimed');
    expect(await claimTicket(redis, 'turn-1', true, NOW)).toBe('used');
    expect(set.mock.calls[0][0]).toBe('photoTrace:ticket:turn-1');
    // Each round of the question issues a ticket that is good for 15 minutes.
    const [, , , seconds] = set.mock.calls[0] as [string, string, string, number, string];
    expect(seconds).toBeGreaterThanOrEqual(MAX_ROUNDS * 15 * 60);
    expect(set.mock.calls[0].slice(4)).toEqual(['NX']);
  });

  it('stays claimed in development for as long as a later round can issue a ticket', async () => {
    expect(await claimTicket(null, 'turn-long', false, NOW)).toBe('claimed');
    const later = NOW + (MAX_ROUNDS - 1) * 15 * 60 * 1000;
    expect(await claimTicket(null, 'turn-long', false, later)).toBe('used');
  });

  it('can be claimed again after its claim is given back', async () => {
    const redis = { set: vi.fn().mockResolvedValue('OK'), del: vi.fn().mockResolvedValue(1) };
    await releaseTicket(redis as never, 'turn-1');
    expect(redis.del).toHaveBeenCalledWith('photoTrace:ticket:turn-1');
    expect(await claimTicket(null, 'turn-back', false, NOW)).toBe('claimed');
    await releaseTicket(null, 'turn-back');
    expect(await claimTicket(null, 'turn-back', false, NOW)).toBe('claimed');
  });

  it('refuses in production without Redis, and counts in memory in development', async () => {
    expect(await claimTicket(null, 'turn-9', true, NOW)).toBe('unavailable');
    expect(await claimTicket(null, 'turn-9', false, NOW)).toBe('claimed');
    expect(await claimTicket(null, 'turn-9', false, NOW)).toBe('used');
  });
});
