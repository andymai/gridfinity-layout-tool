import { describe, expect, it } from 'vitest';
import { isNetworkFailure, noteNetworkFailure } from './networkFailure';

describe('isNetworkFailure', () => {
  it('knows a noted error, and no other one of its type', () => {
    const lost = new TypeError('Failed to fetch');
    noteNetworkFailure(lost);

    expect(isNetworkFailure(lost)).toBe(true);
    expect(isNetworkFailure(new TypeError('Failed to fetch'))).toBe(false);
  });

  it('knows an abort, which is a DOMException', () => {
    const timeout = new DOMException('The operation was aborted', 'AbortError');
    noteNetworkFailure(timeout);

    expect(isNetworkFailure(timeout)).toBe(true);
  });

  it('takes a rejection that is no error', () => {
    noteNetworkFailure('lost');
    expect(isNetworkFailure('lost')).toBe(false);
  });
});
