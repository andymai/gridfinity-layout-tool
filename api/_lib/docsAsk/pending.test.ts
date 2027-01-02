import { describe, expect, it, vi } from 'vitest';
import type { Redis } from 'ioredis';
import type { TurnLevel } from './levels.js';
import {
  PENDING_TTL_MS,
  TRACE_ITEM_MAX,
  TRACE_LIST_MAX,
  claimNonce,
  nextTrace,
  pendingCheck,
  pendingSignature,
} from './pending.js';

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

  it('signs the level only when there is one, so a browser cannot move a question to Standard', () => {
    expect(pendingSignature(KEY, { ...fields, level: undefined }, SESSION)).toBe(signed.signature);
    const onQuick = { ...fields, level: { on: 'quick' as const } };
    const leveled = { ...onQuick, signature: pendingSignature(KEY, onQuick, SESSION) };
    const check = (level: TurnLevel | undefined) =>
      pendingCheck(KEY, { ...leveled, level }, fields.issuedAt, SESSION);
    expect(check({ on: 'quick' })).toBe('ok');
    expect(check({ on: 'standard' })).toBe('forged');
    expect(check({ on: 'quick', stepUp: 'asked' })).toBe('forged');
    expect(check(undefined)).toBe('forged');
  });

  it('signs that a Deep question went lower, so a resume cannot add, drop or change it', () => {
    const lowered = { from: 'deep' as const, until: '2027-01-01T08:00:00.000Z' };
    const went = { ...fields, level: { on: 'standard' as const, lowered } };
    const sent = { ...went, signature: pendingSignature(KEY, went, SESSION) };
    const check = (level: TurnLevel) =>
      pendingCheck(KEY, { ...sent, level }, fields.issuedAt, SESSION);
    expect(check({ on: 'standard', lowered })).toBe('ok');
    expect(check({ on: 'standard' })).toBe('forged');
    expect(check({ on: 'standard', lowered: { from: 'deep' } })).toBe('forged');
    expect(
      check({ on: 'standard', lowered: { ...lowered, until: '2027-01-02T08:00:00.000Z' } })
    ).toBe('forged');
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

  it('signs the screen hint of the turn only when there is one, so a resume cannot change it', () => {
    expect(pendingSignature(KEY, { ...fields, onScreen: undefined }, SESSION)).toBe(
      signed.signature
    );
    const hinted = {
      ...fields,
      onScreen: 'failedBuild' as const,
      signature: pendingSignature(KEY, { ...fields, onScreen: 'failedBuild' }, SESSION),
    };
    expect(hinted.signature).not.toBe(signed.signature);
    expect(pendingCheck(KEY, hinted, fields.issuedAt, SESSION)).toBe('ok');
    expect(pendingCheck(KEY, { ...hinted, onScreen: 'warnings' }, fields.issuedAt, SESSION)).toBe(
      'forged'
    );
    expect(pendingCheck(KEY, { ...hinted, onScreen: undefined }, fields.issuedAt, SESSION)).toBe(
      'forged'
    );
  });

  it('signs that the turn reads its docs whole, so a resume cannot rebuild another chat', () => {
    expect(pendingSignature(KEY, { ...fields, wholeDocs: undefined }, SESSION)).toBe(
      signed.signature
    );
    const whole = { ...fields, wholeDocs: true as const };
    const envelope = {
      ...whole,
      signature: pendingSignature(KEY, whole, SESSION),
    };
    expect(pendingCheck(KEY, envelope, fields.issuedAt, SESSION)).toBe('ok');
    expect(pendingCheck(KEY, { ...envelope, wholeDocs: undefined }, fields.issuedAt, SESSION)).toBe(
      'forged'
    );
  });

  it('signs an envelope without a trace as it did before traces existed', () => {
    expect(signed.signature).toBe(
      'd62743995e5bde593a2d147a8931d8ae2d8838ee1f1ed512785cd1ab6c20c62a'
    );
    expect(pendingSignature(KEY, { ...fields, trace: undefined }, SESSION)).toBe(signed.signature);
  });

  it('signs each part of the trace, so an edit to any of them is forged', () => {
    const trace = {
      id: '0b7a4c1e-2d3f-4e5a-8b6c-7d8e9f0a1b2c',
      seconds: 3.5,
      costUsd: 0.012,
      steps: ['Reading your layout'],
      links: ['/layouts/layers'],
    };
    const withTrace = {
      ...fields,
      trace,
      signature: pendingSignature(KEY, { ...fields, trace }, SESSION),
    };
    expect(withTrace.signature).not.toBe(signed.signature);
    expect(pendingCheck(KEY, withTrace, fields.issuedAt, SESSION)).toBe('ok');
    const reordered = {
      links: trace.links,
      steps: trace.steps,
      costUsd: trace.costUsd,
      seconds: trace.seconds,
      id: trace.id,
    };
    expect(pendingCheck(KEY, { ...withTrace, trace: reordered }, fields.issuedAt, SESSION)).toBe(
      'ok'
    );
    const edits = [
      { id: '1b7a4c1e-2d3f-4e5a-8b6c-7d8e9f0a1b2c' },
      { seconds: 1 },
      { costUsd: 0 },
      { steps: [] },
      { links: ['/other'] },
    ];
    for (const edit of edits) {
      const edited = { ...withTrace, trace: { ...trace, ...edit } };
      expect(pendingCheck(KEY, edited, fields.issuedAt, SESSION)).toBe('forged');
    }
    expect(pendingCheck(KEY, { ...withTrace, trace: undefined }, fields.issuedAt, SESSION)).toBe(
      'forged'
    );
  });

  it('adds the part of a request to the trace, keeps the first id, and cuts the lists', () => {
    const first = nextTrace(undefined, 'first', 2, {
      generations: [{ costUsd: 0.25 }, { costUsd: 0.25 }],
      steps: ['a'],
      links: ['/x'],
    });
    expect(first).toEqual({ id: 'first', seconds: 2, costUsd: 0.5, steps: ['a'], links: ['/x'] });
    const long = 'z'.repeat(TRACE_ITEM_MAX + 10);
    const next = nextTrace(first, 'second', 1, {
      generations: [{ costUsd: 0.25 }],
      steps: Array.from({ length: TRACE_LIST_MAX }, () => long),
      links: ['/y'],
    });
    expect(next).toMatchObject({ id: 'first', seconds: 3, costUsd: 0.75, links: ['/x', '/y'] });
    expect(next.steps).toHaveLength(TRACE_LIST_MAX);
    expect(next.steps[0]).toBe('a');
    expect(next.steps[1]).toHaveLength(TRACE_ITEM_MAX);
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
