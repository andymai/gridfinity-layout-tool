import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  KOFI_ASK_EVERY_MS,
  claimKofiAsk,
  claimSupportAsk,
  countAskAiQuestion,
  createSupportAsks,
  kofiAskFree,
  signedInSupporter,
} from './kofiAsk';

const at = (iso: string): Date => new Date(iso);

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('countAskAiQuestion', () => {
  it('counts the questions of one UTC day and starts again on the next', () => {
    expect(countAskAiQuestion(at('2026-12-22T01:00:00Z'))).toBe(1);
    expect(countAskAiQuestion(at('2026-12-22T12:00:00Z'))).toBe(2);
    expect(countAskAiQuestion(at('2026-12-22T23:59:00Z'))).toBe(3);
    expect(countAskAiQuestion(at('2026-12-23T00:00:00Z'))).toBe(1);
  });

  it('starts from zero on a stored value that is not a count', () => {
    localStorage.setItem(
      'gridfinity-ask-ai-questions-v1',
      JSON.stringify({ day: '2026-12-22', count: 'many' })
    );
    expect(countAskAiQuestion(at('2026-12-22T10:00:00Z'))).toBe(1);
    localStorage.setItem('gridfinity-ask-ai-questions-v1', '{not json');
    expect(countAskAiQuestion(at('2026-12-22T10:00:00Z'))).toBe(1);
  });

  it('still counts when storage refuses the write', () => {
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(countAskAiQuestion(at('2026-12-22T10:00:00Z'))).toBe(1);
  });
});

describe('the weekly ask', () => {
  it('gives one ask a week', () => {
    const first = at('2026-12-22T10:00:00Z');
    expect(claimKofiAsk(first)).toBe(true);
    expect(claimKofiAsk(at('2026-12-28T10:00:00Z'))).toBe(false);
    expect(kofiAskFree(new Date(first.getTime() + KOFI_ASK_EVERY_MS - 1))).toBe(false);
    expect(claimKofiAsk(new Date(first.getTime() + KOFI_ASK_EVERY_MS))).toBe(true);
  });

  it('gives no ask when storage refuses the claim, also on a day that is due', () => {
    localStorage.setItem(
      'gridfinity-ask-ai-questions-v1',
      JSON.stringify({ day: '2026-12-22', count: 5 })
    );
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(countAskAiQuestion(at('2026-12-22T10:00:00Z'))).toBe(6);
    expect(claimKofiAsk(at('2026-12-22T10:00:00Z'))).toBe(false);
    expect(claimKofiAsk(at('2026-12-22T10:05:00Z'))).toBe(false);
  });

  it('frees the ask when the clock went back past the last one', () => {
    expect(claimKofiAsk(at('2027-06-01T10:00:00Z'))).toBe(true);
    expect(claimKofiAsk(at('2026-12-22T10:00:00Z'))).toBe(true);
  });
});

describe('signedInSupporter', () => {
  it('is true only for a supporter record', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ supporter: true }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(signedInSupporter()).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledWith('/api/supporters/me', { credentials: 'same-origin' });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ supporter: false })));
    await expect(signedInSupporter()).resolves.toBe(false);
  });

  it('is false on an error status, a bad body and a failed request', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('no', { status: 503 })));
    await expect(signedInSupporter()).resolves.toBe(false);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('not json')));
    await expect(signedInSupporter()).resolves.toBe(false);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    await expect(signedInSupporter()).resolves.toBe(false);
  });
});

describe('claimSupportAsk', () => {
  it('asks a maker who is not a supporter', async () => {
    await expect(claimSupportAsk(at('2026-12-22T10:00:00Z'), async () => false)).resolves.toBe(
      true
    );
  });

  it('asks no supporter, and reads the status only once that week', async () => {
    const supporter = vi.fn(async () => true);
    await expect(claimSupportAsk(at('2026-12-22T10:00:00Z'), supporter)).resolves.toBe(false);
    await expect(claimSupportAsk(at('2026-12-23T10:00:00Z'), supporter)).resolves.toBe(false);
    expect(supporter).toHaveBeenCalledTimes(1);
  });

  it('asks nothing when another ask took the week', async () => {
    claimKofiAsk(at('2026-12-21T10:00:00Z'));
    const supporter = vi.fn(async () => false);
    await expect(claimSupportAsk(at('2026-12-22T10:00:00Z'), supporter)).resolves.toBe(false);
    expect(supporter).not.toHaveBeenCalled();
  });
});

describe('createSupportAsks', () => {
  it('decides each key once and keeps the answer', async () => {
    const claim = vi.fn().mockResolvedValueOnce(true).mockResolvedValue(false);
    const asks = createSupportAsks(claim);
    await expect(asks(3)).resolves.toBe(true);
    await expect(asks(3)).resolves.toBe(true);
    await expect(asks(4)).resolves.toBe(false);
    expect(claim).toHaveBeenCalledTimes(2);
  });

  it('shows nothing when the decision throws', async () => {
    const asks = createSupportAsks(() => Promise.reject(new Error('boom')));
    await expect(asks(1)).resolves.toBe(false);
  });
});
