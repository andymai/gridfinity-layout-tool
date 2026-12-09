import { describe, expect, it, vi } from 'vitest';
import type { Redis } from 'ioredis';
import { PENDING_TTL_MS, claimNonce, pendingCheck, pendingSignature } from './pending.js';

const KEY = 'pending-key';
const fields = {
  question: 'What is in my drawer?',
  page: '/layouts/layers',
  locale: 'en',
  messages: [[{ type: 'tool_use', id: 'toolu_b', name: 'read_my_layout', input: {} }]],
  results: [],
  rounds: 1,
  tokens: 42_000,
  issuedAt: 1_000_000,
  nonce: '6f1c1a9e-8f53-4a43-9b4e-3c2a8a6d1f00',
};
const SESSION = 'abc12345-tab';
const signed = { ...fields, signature: pendingSignature(KEY, fields, SESSION) };

describe('the pending envelope', () => {
  it('holds for 15 minutes, and not after an edit or with another key', () => {
    expect(pendingCheck(KEY, signed, fields.issuedAt + PENDING_TTL_MS, SESSION)).toBe('ok');
    expect(pendingCheck(KEY, signed, fields.issuedAt + PENDING_TTL_MS + 1, SESSION)).toBe(
      'expired'
    );
    expect(pendingCheck(KEY, signed, fields.issuedAt - 1, SESSION)).toBe('expired');
    expect(pendingCheck(KEY, { ...signed, rounds: 0 }, fields.issuedAt, SESSION)).toBe('forged');
    // The running total is signed, so a panel cannot lower the size check of a resume.
    expect(pendingCheck(KEY, { ...signed, tokens: 1_000 }, fields.issuedAt, SESSION)).toBe(
      'forged'
    );
    expect(pendingCheck(KEY, { ...signed, question: 'Other?' }, fields.issuedAt, SESSION)).toBe(
      'forged'
    );
    expect(pendingCheck('other-key', signed, fields.issuedAt, SESSION)).toBe('forged');
    expect(pendingCheck(KEY, signed, fields.issuedAt, 'f'.repeat(64))).toBe('forged');
  });

  it('signs the photo of the turn only when there is one, so a resume cannot swap it', () => {
    expect(pendingSignature(KEY, { ...fields, photo: undefined }, SESSION)).toBe(signed.signature);
    const photo = { sha256: 'a'.repeat(64), width: 640, height: 480 };
    const withPhoto = {
      ...fields,
      photo,
      signature: pendingSignature(KEY, { ...fields, photo }, SESSION),
    };
    expect(withPhoto.signature).not.toBe(signed.signature);
    expect(pendingCheck(KEY, withPhoto, fields.issuedAt, SESSION)).toBe('ok');
    const swapped = { ...withPhoto, photo: { ...photo, sha256: 'b'.repeat(64) } };
    expect(pendingCheck(KEY, swapped, fields.issuedAt, SESSION)).toBe('forged');
    expect(pendingCheck(KEY, { ...withPhoto, photo: undefined }, fields.issuedAt, SESSION)).toBe(
      'forged'
    );
  });

  it('claims a nonce once through Redis', async () => {
    const held = new Set<string>();
    const set = vi.fn((key: string) => {
      if (held.has(key)) return Promise.resolve(null);
      held.add(key);
      return Promise.resolve('OK');
    });
    const redis = { set } as unknown as Redis;
    expect(await claimNonce(redis, fields.nonce, true, 0)).toBe('claimed');
    expect(await claimNonce(redis, fields.nonce, true, 0)).toBe('used');
    expect(set).toHaveBeenCalledWith(`docsAsk:resume:${fields.nonce}`, '1', 'EX', 960, 'NX');
  });

  it('refuses in production without Redis, and holds nonces in memory in development', async () => {
    expect(await claimNonce(null, 'n-1', true, 0)).toBe('unavailable');
    expect(await claimNonce(null, 'n-2', false, 0)).toBe('claimed');
    expect(await claimNonce(null, 'n-2', false, 1000)).toBe('used');
    expect(await claimNonce(null, 'n-2', false, 2 * PENDING_TTL_MS)).toBe('claimed');
  });
});
