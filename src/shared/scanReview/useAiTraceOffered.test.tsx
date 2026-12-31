import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ModelTrace from './modelTrace';
import { useServerTrace } from './serverTraceConsent';
import { useAiTraceOffered } from './useAiTraceOffered';

const mocks = vi.hoisted(() => ({ enabled: true }));
vi.mock('./modelTrace', async (importOriginal) => ({
  ...(await importOriginal<typeof ModelTrace>()),
  modelTraceEnabled: () => Promise.resolve(mocks.enabled),
}));

describe('useAiTraceOffered', () => {
  beforeEach(() => {
    mocks.enabled = true;
    useServerTrace.setState({ door: null, answer: null });
  });

  it('is false until the site says that the AI trace is on', async () => {
    const { result } = renderHook(() => useAiTraceOffered());
    expect(result.current).toBe(false);
    act(() => useServerTrace.setState({ door: true }));
    await waitFor(() => expect(result.current).toBe(true));
  });

  it('is false for a reader who said Never, and where the site has no AI trace', () => {
    useServerTrace.setState({ door: true, answer: 'declined' });
    expect(renderHook(() => useAiTraceOffered()).result.current).toBe(false);
    useServerTrace.setState({ door: false, answer: 'allowed' });
    expect(renderHook(() => useAiTraceOffered()).result.current).toBe(false);
  });
});
