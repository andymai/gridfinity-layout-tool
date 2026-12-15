import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_CLIENT_RESULTS } from './clientTools.js';
import { closedTurn } from './close.js';
import type { PassedRequest } from './close.js';
import { MAX_CHAT_TURNS, checkChain, turnSignature } from './history.js';
import type { PendingTurn, StoredTurn } from './history.js';
import { pendingKey, turnKey } from './keys.js';
import { PENDING_TTL_MS, pendingSignature } from './pending.js';

const SESSION = 'abc12345-tab';
const NOW = 1_800_000_000_000;
const thinking = { type: 'thinking', thinking: 'plan', signature: 'sig' };
const read = { type: 'tool_use', id: 'toolu_r', name: 'read_my_layout', input: {} };
const propose = {
  type: 'tool_use',
  id: 'toolu_p',
  name: 'propose_changes',
  input: { summary: 'Add a bin', ops: [] },
};
const keyOf = (key: string | null): string => {
  if (key === null) throw new Error('TOKEN_SALT is not set');
  return key;
};

function envelope(head: string, overrides: Partial<PendingTurn> = {}): PendingTurn {
  const fields = {
    question: 'Add a bin for screws.',
    page: 'app/layout',
    locale: 'en',
    messages: [[read], [thinking, propose]],
    results: [{ callId: 'toolu_r', status: 'shared' as const, data: { name: 'Desk' } }],
    rounds: 2,
    tokens: 31_000,
    issuedAt: NOW - 1_000,
    nonce: '6f1c1a9e-8f53-4a43-9b4e-3c2a8a6d1f00',
    command: { name: 'arrange' as const },
    ...overrides,
  };
  return { ...fields, signature: pendingSignature(keyOf(pendingKey('app')), fields, head) };
}

function earlierTurn(): StoredTurn {
  const fields = {
    question: 'What is in my drawer?',
    page: 'app/layout',
    locale: 'en',
    messages: [[{ type: 'text', text: 'Four bins.' }]],
    v: 2 as const,
  };
  return { ...fields, signature: turnSignature(keyOf(turnKey('app')), fields, SESSION) };
}

const passed = (
  pending: PendingTurn,
  turns: readonly StoredTurn[] = [],
  now = NOW
): PassedRequest => ({ door: 'app', sessionId: SESSION, summary: undefined, turns, pending, now });

describe('closedTurn', () => {
  beforeEach(() => vi.stubEnv('TOKEN_SALT', 'salt'));
  afterEach(() => vi.unstubAllEnvs());

  it('signs the passed turn onto the chain, each passed call skipped after the earlier results', () => {
    const earlier = earlierTurn();
    const pending = envelope(earlier.signature);
    const closed = closedTurn(passed(pending, [earlier]));
    expect(closed).toMatchObject({
      question: 'Add a bin for screws.',
      command: { name: 'arrange' },
      messages: pending.messages,
      results: [...pending.results, { callId: 'toolu_p', status: 'skipped' }],
      tokens: 31_000,
      v: 2,
    });
    if (closed === null) return;
    const chain = checkChain(keyOf(turnKey('app')), SESSION, undefined, [earlier, closed]);
    expect(chain).toMatchObject({ repeated: false, dropped: 0 });
  });

  it('keeps the screen hint of the passed turn on the turn that it signs', () => {
    const earlier = earlierTurn();
    const pending = envelope(earlier.signature, { onScreen: 'warnings' });
    const closed = closedTurn(passed(pending, [earlier]));
    expect(closed?.onScreen).toBe('warnings');
    if (closed === null) return;
    const chain = checkChain(keyOf(turnKey('app')), SESSION, undefined, [earlier, closed]);
    expect(chain).toMatchObject({ dropped: 0 });
  });

  it('closes an expired envelope, because closing makes no model call', () => {
    const pending = envelope(SESSION, { issuedAt: NOW - PENDING_TTL_MS - 1 });
    expect(closedTurn(passed(pending))).not.toBeNull();
  });

  it('closes nothing for a forged envelope or one signed on another chain', () => {
    const pending = envelope(SESSION);
    expect(closedTurn(passed({ ...pending, question: 'Delete every bin.' }))).toBeNull();
    expect(closedTurn(passed(pending, [earlierTurn()]))).toBeNull();
  });

  it('closes nothing that waits for no browser call', () => {
    const pending = envelope(SESSION, { messages: [[{ type: 'text', text: 'Done.' }]] });
    expect(closedTurn(passed(pending))).toBeNull();
  });

  it('closes nothing when the closed turn or the answer after it would not fit', () => {
    const full = Array.from({ length: MAX_CHAT_TURNS - 1 }, earlierTurn);
    const head = full.at(-1)?.signature ?? SESSION;
    expect(closedTurn(passed(envelope(head), full))).toBeNull();
    const results = Array.from({ length: MAX_CLIENT_RESULTS }, (_, i) => ({
      callId: `toolu_${i}`,
      status: 'declined' as const,
    }));
    expect(closedTurn(passed(envelope(SESSION, { results })))).toBeNull();
  });

  it('closes nothing without a key to sign with', () => {
    const pending = envelope(SESSION);
    vi.stubEnv('TOKEN_SALT', '');
    expect(closedTurn(passed(pending))).toBeNull();
  });
});
